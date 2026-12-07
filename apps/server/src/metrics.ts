import type { ByteUse, DeviceStatus } from "@chrono-desk/shared";

/**
 * One reading from a metrics provider. Counters (CPU times, network bytes) are turned into rates by comparing two
 * samples; everything else is an instant value. Anything a provider does not report stays null.
 */
export interface Sample {
  at: number;
  cpu: number | null; // % if the provider computes it itself
  cpuTimes: { idle: number; total: number } | null;
  mem: number | null;
  swap: number | null;
  disk: number | null;
  tempC: number | null;
  load: number | null;
  uptimeSec: number | null;
  rxBytes: number | null;
  txBytes: number | null;
  /** Absolute use in bytes, when the provider reports it. */
  bytes: { mem: ByteUse | null; swap: ByteUse | null; disk: ByteUse | null };
  battery: { pct: number; charging: boolean; onAc: boolean } | null;
  os: "linux" | "macos" | null;
}

export const emptySample = (at: number): Sample => ({
  at,
  cpu: null,
  cpuTimes: null,
  mem: null,
  swap: null,
  disk: null,
  tempC: null,
  load: null,
  uptimeSec: null,
  rxBytes: null,
  txBytes: null,
  bytes: { mem: null, swap: null, disk: null },
  battery: null,
  os: null,
});

/** A used/total pair, or null unless both are sane byte counts. */
export const byteUse = (used: unknown, total: unknown): ByteUse | null =>
  typeof used === "number" && typeof total === "number" && Number.isFinite(used) && Number.isFinite(total) && total > 0 && used >= 0 ? { used: Math.min(used, total), total } : null;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const pct = (v: unknown): number | null => {
  const n = num(v);
  return n == null ? null : Math.min(100, Math.max(0, n));
};
const ratio = (used: number | null, total: number | null) => (used != null && total ? Math.min(100, Math.max(0, (used / total) * 100)) : null);

/** A report from agent/chrono-agent.py (POST /api/infra/agent/report). */
export function parseAgent(j: any, at: number): Sample {
  if (!j || typeof j !== "object") throw new Error("agent: unexpected response");
  return {
    ...emptySample(at),
    cpu: pct(j.cpu),
    mem: pct(j.mem),
    swap: pct(j.swap),
    disk: pct(j.disk),
    tempC: num(j.tempC),
    load: num(j.load),
    uptimeSec: num(j.uptimeSec),
    rxBytes: num(j.rxBytes),
    txBytes: num(j.txBytes),
    bytes: { mem: byteUse(j.memUsed, j.memTotal), swap: byteUse(j.swapUsed, j.swapTotal), disk: byteUse(j.diskUsed, j.diskTotal) },
    battery:
      j.battery && typeof j.battery === "object" && num(j.battery.pct) != null
        ? { pct: Math.min(100, Math.max(0, Math.round(j.battery.pct))), charging: j.battery.charging === true, onAc: j.battery.onAc === true }
        : null,
    os: j.os === "macos" || j.os === "linux" ? j.os : null,
  };
}

/** Prometheus text exposition from node_exporter: the handful of series Chrono Desk shows. */
export function parsePrometheus(text: string, at: number): Sample {
  let idle = 0;
  let total = 0;
  let cpuSeen = false;
  let rx = 0;
  let tx = 0;
  let netSeen = false;
  let temp: number | null = null;
  const g: Record<string, number> = {};
  let fsSize: number | null = null;
  let fsAvail: number | null = null;
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{([^}]*)\})?\s+(\S+)/.exec(line);
    if (!m) continue;
    const [, name, , labels = "", raw] = m;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    const label = (k: string) => new RegExp(`(?:^|,)${k}="([^"]*)"`).exec(labels)?.[1];
    switch (name) {
      case "node_cpu_seconds_total":
        cpuSeen = true;
        total += v;
        if (label("mode") === "idle" || label("mode") === "iowait") idle += v;
        break;
      case "node_network_receive_bytes_total":
      case "node_network_transmit_bytes_total": {
        const dev = label("device") ?? "";
        if (dev === "lo" || dev.startsWith("veth") || dev.startsWith("docker") || dev.startsWith("br-")) break;
        netSeen = true;
        if (name.includes("receive")) rx += v;
        else tx += v;
        break;
      }
      case "node_hwmon_temp_celsius":
      case "node_thermal_zone_temp":
        temp = Math.max(temp ?? -Infinity, v);
        break;
      case "node_filesystem_size_bytes":
        if (label("mountpoint") === "/") fsSize = v;
        break;
      case "node_filesystem_avail_bytes":
        if (label("mountpoint") === "/") fsAvail = v;
        break;
      default:
        g[name!] = v;
    }
  }
  const memTotal = g.node_memory_MemTotal_bytes ?? null;
  const memAvail = g.node_memory_MemAvailable_bytes ?? null;
  const swapTotal = g.node_memory_SwapTotal_bytes ?? null;
  const swapFree = g.node_memory_SwapFree_bytes ?? null;
  return {
    ...emptySample(at),
    cpuTimes: cpuSeen ? { idle, total } : null,
    mem: memTotal != null && memAvail != null ? ratio(memTotal - memAvail, memTotal) : null,
    swap: swapTotal && swapFree != null ? ratio(swapTotal - swapFree, swapTotal) : null,
    disk: fsSize != null && fsAvail != null ? ratio(fsSize - fsAvail, fsSize) : null,
    tempC: temp,
    load: g.node_load1 ?? null,
    uptimeSec: g.node_time_seconds != null && g.node_boot_time_seconds != null ? g.node_time_seconds - g.node_boot_time_seconds : null,
    rxBytes: netSeen ? rx : null,
    txBytes: netSeen ? tx : null,
    bytes: {
      mem: memTotal != null && memAvail != null ? byteUse(memTotal - memAvail, memTotal) : null,
      swap: swapTotal && swapFree != null ? byteUse(swapTotal - swapFree, swapTotal) : null,
      disk: fsSize != null && fsAvail != null ? byteUse(fsSize - fsAvail, fsSize) : null,
    },
  };
}

/** Bytes received/sent on real interfaces from /proc/net/dev (loopback and container bridges excluded). */
export function parseNetDev(text: string): { rx: number; tx: number } | null {
  let rx = 0;
  let tx = 0;
  let seen = false;
  for (const line of text.split("\n").slice(2)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    if (name === "lo" || name.startsWith("veth") || name.startsWith("docker") || name.startsWith("br-")) continue;
    const cols = line.slice(i + 1).trim().split(/\s+/).map(Number);
    if (cols.length < 9 || !Number.isFinite(cols[0]) || !Number.isFinite(cols[8])) continue;
    rx += cols[0]!;
    tx += cols[8]!;
    seen = true;
  }
  return seen ? { rx, tx } : null;
}

/** CPU % and network bytes/s between two samples (null without a usable previous one or after a counter reset). */
export function rates(prev: Sample | undefined, cur: Sample): { cpu: number | null; rxBps: number | null; txBps: number | null } {
  const dt = prev ? (cur.at - prev.at) / 1000 : 0;
  const rate = (a: number | null | undefined, b: number | null) => (dt > 0 && a != null && b != null && b >= a ? (b - a) / dt : null);
  let cpu = cur.cpu;
  if (cpu == null && prev?.cpuTimes && cur.cpuTimes) {
    const total = cur.cpuTimes.total - prev.cpuTimes.total;
    const idle = cur.cpuTimes.idle - prev.cpuTimes.idle;
    cpu = total > 0 && idle >= 0 ? Math.min(100, Math.max(0, (1 - idle / total) * 100)) : null;
  }
  return { cpu, rxBps: rate(prev?.rxBytes, cur.rxBytes), txBps: rate(prev?.txBytes, cur.txBytes) };
}

/** Wake-on-LAN magic packet: 6 × 0xFF followed by the MAC 16 times. */
export function magicPacket(mac: string): Buffer {
  const hex = mac.replace(/[:-]/g, "");
  if (!/^[0-9a-fA-F]{12}$/.test(hex)) throw new Error("invalid MAC address");
  const m = Buffer.from(hex, "hex");
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => m)]);
}

export interface CheckResult {
  /** null = this check is not configured. */
  tcp: boolean | null;
  http: boolean | null;
  metrics: boolean | null;
  /** From the power entity: true on, false confirmed off, null unknown/not configured. */
  power: boolean | null;
}

/**
 * Device status from its checks. "offline" (powered off) needs a positive confirmation from a power entity;
 * failing checks alone only mean "unreachable". A reachable device with problems is "degraded".
 */
export function deriveStatus(c: CheckResult, m: { cpu: number | null; tempC: number | null }): DeviceStatus {
  const configured = [c.tcp, c.http, c.metrics].some((x) => x !== null);
  const up = c.tcp === true || c.http === true || c.metrics === true;
  if (up) {
    const partial = c.tcp === false || c.http === false || c.metrics === false;
    const hot = (m.tempC ?? 0) >= 80 || (m.cpu ?? 0) >= 95;
    return partial || hot ? "degraded" : "online";
  }
  if (c.power === false) return "offline";
  if (!configured) return c.power === true ? "online" : "unknown";
  return "unreachable";
}
