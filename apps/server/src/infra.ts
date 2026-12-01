import { createSocket } from "node:dgram";
import { Socket } from "node:net";
import type { InfraDeviceConfig, InfraDeviceState, InfraHistory, SystemStatus } from "@chrono-desk/shared";
import type { ConfigStore, SecretStore } from "./config.js";
import type { HaService } from "./ha.js";
import { readFile } from "node:fs/promises";
import { deriveStatus, emptySample, magicPacket, parseAgent, parseNetDev, parsePrometheus, rates, type CheckResult, type Sample } from "./metrics.js";

const POLL_MS = 30_000;
const CHECK_TIMEOUT_MS = 3500;
const HISTORY_MS = 24 * 3600_000;
const MAX_BODY = 512 * 1024;
const WAKE_WINDOW_MS = 3 * 60_000;
/** A push agent that has not reported for this long counts as unreachable (it reports every ~15 s). */
export const PUSH_SILENT_MS = 90_000;
export const HOST_ID = "host";

type Logger = { warn: (o: unknown, m?: string) => void; info: (o: unknown, m?: string) => void };

export class InfraError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** TCP connect check. Resolves to an error text, or null when the port accepted the connection. */
export function tcpCheck(host: string, port: number, timeoutMs = CHECK_TIMEOUT_MS): Promise<string | null> {
  return new Promise((resolve) => {
    const s = new Socket();
    const done = (err: string | null) => {
      s.destroy();
      resolve(err);
    };
    s.setTimeout(timeoutMs, () => done(`tcp ${port}: timeout`));
    s.once("error", (e: NodeJS.ErrnoException) => done(`tcp ${port}: ${e.code === "ECONNREFUSED" ? "refused" : (e.code ?? "error")}`));
    s.connect(port, host, () => done(null));
  });
}

/** GET with timeout, no redirects (no surprise targets) and a body size cap. */
async function getText(url: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  const res = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
  const reader = res.body?.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new Error("response too large");
    }
    chunks.push(value);
  }
  return { status: res.status, body: Buffer.concat(chunks).toString("utf8") };
}

const errText = (e: unknown) => (e instanceof Error ? (e.name === "TimeoutError" ? "timeout" : e.message) : String(e));
const haNum = (v: string | undefined) => {
  const n = Number(v);
  return v != null && v.trim() !== "" && Number.isFinite(n) ? n : null;
};

interface Point {
  t: number;
  cpu: number | null;
  mem: number | null;
  tempC: number | null;
  rx: number | null;
  tx: number | null;
}

/**
 * Polls every monitored machine every 30 s from the server: TCP/HTTP reachability, metrics (this host, the
 * Chrono Desk agent, node_exporter or Home Assistant sensors) and an optional Home Assistant power entity that
 * confirms "powered off". Keeps 24 h of samples in memory.
 */
export class InfraService {
  private readonly state = new Map<string, InfraDeviceState>();
  private readonly prev = new Map<string, Sample>();
  private readonly history = new Map<string, Point[]>();
  private readonly waking = new Map<string, number>();
  /** Push agents: last report and restarts waiting to be picked up with the next report. */
  private readonly pushed = new Map<string, { at: number; sample: Sample }>();
  private readonly pendingRestarts = new Map<string, Set<string>>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | null = null;

  constructor(
    private readonly config: ConfigStore,
    private readonly secrets: SecretStore,
    private readonly ha: HaService,
    private readonly host: () => Promise<SystemStatus>,
    private readonly log: Logger,
    private readonly onChange: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    void this.pollAll();
    this.timer = setInterval(() => void this.pollAll(), POLL_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private devices(): InfraDeviceConfig[] {
    return this.config.get().infra.devices;
  }

  /** Current states in configured order (host first when shown). */
  snapshot(): InfraDeviceState[] {
    const ids = [...(this.config.get().infra.showHost ? [HOST_ID] : []), ...this.devices().map((d) => d.id)];
    return ids.map((id) => this.state.get(id)).filter((s): s is InfraDeviceState => !!s);
  }

  historyOf(id: string, hours: number): InfraHistory {
    const since = this.now() - Math.min(24, Math.max(1, hours)) * 3600_000;
    const pts = (this.history.get(id) ?? []).filter((p) => p.t >= since);
    const step = Math.max(1, Math.ceil(pts.length / 240));
    const out: Point[] = [];
    for (let i = 0; i < pts.length; i += step) {
      const slice = pts.slice(i, i + step);
      const avg = (k: keyof Omit<Point, "t">) => {
        const v = slice.map((p) => p[k]).filter((x): x is number => x != null);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      };
      out.push({ t: slice[slice.length - 1]!.t, cpu: avg("cpu"), mem: avg("mem"), tempC: avg("tempC"), rx: avg("rx"), tx: avg("tx") });
    }
    return { id, points: out };
  }

  /** Re-check one device (or all) now. */
  async refresh(id?: string): Promise<void> {
    if (!id) return this.pollAll();
    if (id === HOST_ID) return this.pollHost();
    const d = this.devices().find((x) => x.id === id);
    if (!d) throw new InfraError("no such device", 404);
    await this.poll(d);
    this.onChange();
  }

  pollAll(): Promise<void> {
    this.running ??= (async () => {
      const ids = new Set(this.devices().map((d) => d.id));
      for (const k of [...this.state.keys()]) if (k !== HOST_ID && !ids.has(k)) this.forget(k);
      await Promise.all([this.config.get().infra.showHost ? this.pollHost() : Promise.resolve(), ...this.devices().map((d) => this.poll(d))]);
      this.onChange();
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private forget(id: string) {
    this.pushed.delete(id);
    this.pendingRestarts.delete(id);
    this.state.delete(id);
    this.prev.delete(id);
    this.history.delete(id);
    this.waking.delete(id);
  }

  private async pollHost() {
    const t = this.now();
    try {
      const s = await this.host();
      const net = await readFile("/proc/net/dev", "utf8").then(parseNetDev, () => null);
      const sample: Sample = {
        ...emptySample(t),
        cpu: s.cpuPercent,
        mem: s.memTotal ? (s.memUsed / s.memTotal) * 100 : null,
        disk: s.diskTotal && s.diskUsed != null ? (s.diskUsed / s.diskTotal) * 100 : null,
        tempC: s.cpuTempC,
        load: s.load[0],
        uptimeSec: s.uptimeSec,
        rxBytes: net?.rx ?? null,
        txBytes: net?.tx ?? null,
      };
      this.record({ id: HOST_ID, name: s.hostname, note: "Chrono Desk", kind: "pi" }, sample, { tcp: null, http: null, metrics: true, power: null }, null, null);
    } catch (err) {
      this.log.warn({ err: errText(err) }, "host metrics failed");
    }
  }

  private async poll(d: InfraDeviceConfig): Promise<void> {
    const t = this.now();
    const reasons: string[] = [];
    const c: CheckResult = { tcp: null, http: null, metrics: null, power: null };
    let sample = emptySample(t);

    const tasks: Promise<void>[] = [];
    if (d.host && d.tcpPort) {
      tasks.push(
        tcpCheck(d.host, d.tcpPort).then((e) => {
          c.tcp = !e;
          if (e) reasons.push(e);
        }),
      );
    }
    if (d.healthUrl) {
      tasks.push(
        getText(d.healthUrl)
          .then((r) => {
            c.http = r.status < 500;
            if (!c.http) reasons.push(`http: HTTP ${r.status}`);
          })
          .catch((e) => {
            c.http = false;
            reasons.push(`http: ${errText(e)}`);
          }),
      );
    }
    const m = d.metrics;
    if (m.provider === "push") {
      const p = this.pushed.get(d.id);
      if (p && t - p.at < PUSH_SILENT_MS) {
        sample = { ...p.sample, at: t };
        c.metrics = true;
      } else {
        c.metrics = false;
        reasons.push(p ? `agent silent for ${Math.round((t - p.at) / 60_000)} min` : "agent has not connected yet");
      }
    }
    if ((m.provider === "agent" || m.provider === "prometheus") && m.url) {
      tasks.push(
        (async () => {
          try {
            const token = this.secrets.getAgentToken(d.id);
            const r = await getText(m.url, token ? { Authorization: `Bearer ${token}` } : {});
            if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
            sample = m.provider === "agent" ? parseAgent(JSON.parse(r.body), t) : parsePrometheus(r.body, t);
            c.metrics = true;
          } catch (e) {
            c.metrics = false;
            reasons.push(`${m.provider}: ${errText(e)}`);
          }
        })(),
      );
    }
    const haIds = [m.provider === "ha" ? m.cpuEntity : "", m.provider === "ha" ? m.memEntity : "", m.provider === "ha" ? m.tempEntity : "", d.powerEntity].filter(Boolean);
    if (haIds.length) {
      tasks.push(
        this.ha
          .statesFor(haIds)
          .then((st) => {
            if (m.provider === "ha") {
              const val = (id: string) => (id ? haNum(st.get(id)?.state) : null);
              sample = { ...sample, cpu: val(m.cpuEntity), mem: val(m.memEntity), tempC: val(m.tempEntity) };
              c.metrics = [sample.cpu, sample.mem, sample.tempC].some((v) => v != null);
              if (!c.metrics) reasons.push("ha: sensors unavailable");
            }
            const p = d.powerEntity ? st.get(d.powerEntity)?.state : undefined;
            c.power = p === "on" ? true : p === "off" ? false : null;
          })
          .catch((e) => {
            if (m.provider === "ha") {
              c.metrics = false;
              reasons.push(`ha: ${errText(e)}`);
            }
          }),
      );
    }
    await Promise.all(tasks);

    const wakeAt = this.waking.get(d.id);
    const waking = wakeAt && t - wakeAt < WAKE_WINDOW_MS ? wakeAt + WAKE_WINDOW_MS : null;
    // A confirmed power-off explains the failing checks; say so instead of listing them.
    const why = c.power === false && !c.tcp && !c.http && !c.metrics ? `${d.powerEntity} is off` : reasons.length ? reasons.join("; ") : null;
    this.record(d, sample, c, why, waking);
  }

  private record(d: Pick<InfraDeviceConfig, "id" | "name" | "kind"> & Partial<InfraDeviceConfig>, sample: Sample, c: CheckResult, reason: string | null, wakingUntil: number | null) {
    const t = sample.at;
    const r = rates(this.prev.get(d.id), sample);
    if (c.metrics) this.prev.set(d.id, sample);
    const status = deriveStatus(c, { cpu: r.cpu, tempC: sample.tempC, services: sample.services });
    const up = status === "online" || status === "degraded";
    if (up) this.waking.delete(d.id);
    const before = this.state.get(d.id);
    this.state.set(d.id, {
      id: d.id,
      name: d.name,
      note: d.note || null,
      kind: d.kind,
      status,
      reason: status === "online" ? null : (reason ?? degradedReason(r.cpu, sample)),
      cpu: r.cpu,
      mem: sample.mem,
      swap: sample.swap,
      disk: sample.disk,
      tempC: sample.tempC,
      load: sample.load,
      uptimeSec: sample.uptimeSec,
      netRxBps: r.rxBps,
      netTxBps: r.txBps,
      services: sample.services,
      lastSeen: up ? t : (before?.lastSeen ?? null),
      checkedAt: t,
      wakingUntil: up ? null : wakingUntil,
      actions: {
        wake: !!d.wol?.mac,
        restart: d.metrics?.provider === "agent" || d.metrics?.provider === "push" ? (d.services ?? []) : [],
        managementUrl: d.managementUrl || null,
      },
    });
    const h = this.history.get(d.id) ?? [];
    h.push({ t, cpu: r.cpu, mem: sample.mem, tempC: sample.tempC, rx: r.rxBps, tx: r.txBps });
    while (h.length && h[0]!.t < t - HISTORY_MS) h.shift();
    this.history.set(d.id, h);
  }

  /** Sends Wake-on-LAN magic packets (UDP broadcast, port 9 by default) from this server, on the device's LAN. */
  async wake(id: string): Promise<void> {
    const d = this.devices().find((x) => x.id === id);
    if (!d?.wol.mac) throw new InfraError("Wake-on-LAN is not set up for this device", 400);
    const packet = magicPacket(d.wol.mac);
    const sock = createSocket("udp4");
    try {
      await new Promise<void>((ok, fail) => sock.bind(0, () => ok()).once("error", fail));
      sock.setBroadcast(true);
      for (let i = 0; i < 3; i++) {
        await new Promise<void>((ok, fail) => sock.send(packet, d.wol.port, d.wol.broadcast || "255.255.255.255", (e) => (e ? fail(e) : ok())));
      }
    } finally {
      sock.close();
    }
    this.waking.set(id, this.now());
    this.log.info({ device: id }, "wake-on-lan sent");
    const s = this.state.get(id);
    if (s && s.status !== "online" && s.status !== "degraded") s.wakingUntil = this.now() + WAKE_WINDOW_MS;
    this.onChange();
  }

  /**
   * A report from a push agent (authenticated by its token). Returns what the agent should do now: restarts queued
   * since its last report (only services in our allow-list; the agent checks its own list too).
   */
  receivePush(id: string, body: unknown): { restart: string[]; intervalSec: number } {
    const d = this.devices().find((x) => x.id === id);
    if (!d || d.metrics.provider !== "push") throw new InfraError("this machine is not set up for a push agent", 409);
    const t = this.now();
    const sample = parseAgent(body, t); // throws on malformed reports
    const first = !this.pushed.has(id);
    this.pushed.set(id, { at: t, sample });
    // Record right away so the dashboard sees the machine come online without waiting for the next poll round.
    this.record(d, sample, { tcp: null, http: null, metrics: true, power: null }, null, null);
    this.onChange();
    if (first) this.log.info({ device: id }, "push agent connected");
    const restart = [...(this.pendingRestarts.get(id) ?? [])].filter((x) => d.services.includes(x));
    this.pendingRestarts.delete(id);
    return { restart, intervalSec: 15 };
  }

  /** Asks the device's agent to restart one service from both allow-lists (ours and the agent's own). */
  async restart(id: string, service: string): Promise<void> {
    const d = this.devices().find((x) => x.id === id);
    if (!d) throw new InfraError("no such device", 404);
    if (!d.services.includes(service)) throw new InfraError("service is not in the allowed list", 403);
    if (d.metrics.provider === "push") {
      // Nothing can reach the machine: the request rides on the agent's next report (within ~15 s).
      this.pendingRestarts.set(id, new Set([...(this.pendingRestarts.get(id) ?? []), service]));
      this.log.info({ device: id, service }, "service restart queued for the push agent");
      return;
    }
    if (d.metrics.provider !== "agent" || !d.metrics.url) throw new InfraError("restarting needs the Chrono Desk agent", 400);
    const token = this.secrets.getAgentToken(id);
    if (!token) throw new InfraError("no agent token set for this device", 400);
    const url = new URL("restart", m(d.metrics.url));
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ service }),
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new InfraError(`agent unreachable: ${errText(e)}`, 502);
    }
    if (!res.ok) throw new InfraError(`agent refused: HTTP ${res.status}`, 502);
    this.log.info({ device: id, service }, "service restart requested");
  }
}

/** Why a reachable device is degraded when no check failed: services down, heat or CPU saturation. */
function degradedReason(cpu: number | null, s: Sample): string | null {
  const down = s.services.filter((x) => !x.ok).map((x) => x.name);
  const parts = [down.length ? `down: ${down.join(", ")}` : "", (s.tempC ?? 0) >= 80 ? `${Math.round(s.tempC!)}°C` : "", (cpu ?? 0) >= 95 ? `CPU ${Math.round(cpu!)}%` : ""];
  return parts.filter(Boolean).join(" · ") || null;
}

/** Base URL of an agent metrics URL ("http://x:9100/metrics" -> "http://x:9100/"). */
const m = (metricsUrl: string) => new URL(".", metricsUrl).toString();
