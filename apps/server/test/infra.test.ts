import { createSocket } from "node:dgram";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttp } from "node:http";
import { createServer as createTcp } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import type { FastifyInstance } from "fastify";
import { agentMacCommand, agentRunCommand, macInstallScript } from "../src/agentCommand.js";
import { buildApp } from "../src/app.js";
import { AuthStore } from "../src/auth.js";
import { EnergyService, dailyFromStatistics, energyCost, kwhOf, lastMonthToDate, localMidnight } from "../src/energy.js";
import { deriveStatus, magicPacket, parseAgent, parseNetDev, parsePrometheus, rates } from "../src/metrics.js";

let dir: string;
let app: FastifyInstance | undefined;
const closers: (() => Promise<void> | void)[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "chrono-infra-"));
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const c of closers.splice(0)) await c();
  await rm(dir, { recursive: true, force: true });
});

async function pair(a: FastifyInstance, role: "admin" | "control") {
  const { code } = await new AuthStore(dir).createCode(role);
  const res = await a.inject({ method: "POST", url: "/api/auth/pair", headers: { "x-chrono-desk": "1" }, payload: { code, name: role } });
  return { "x-chrono-desk": "1", cookie: String(res.headers["set-cookie"]).split(";")[0]! };
}

describe("metrics providers", () => {
  it("parses node_exporter text and turns counters into rates", () => {
    const text = (idle: number, user: number, rx: number) =>
      [
        "# HELP node_cpu_seconds_total x",
        `node_cpu_seconds_total{cpu="0",mode="idle"} ${idle}`,
        `node_cpu_seconds_total{cpu="0",mode="user"} ${user}`,
        'node_memory_MemTotal_bytes 8e+09',
        'node_memory_MemAvailable_bytes 6e+09',
        'node_memory_SwapTotal_bytes 0',
        'node_filesystem_size_bytes{device="/dev/sda1",fstype="ext4",mountpoint="/"} 1000',
        'node_filesystem_avail_bytes{device="/dev/sda1",fstype="ext4",mountpoint="/"} 250',
        'node_filesystem_size_bytes{mountpoint="/boot"} 10',
        'node_hwmon_temp_celsius{chip="a",sensor="temp1"} 41.5',
        'node_hwmon_temp_celsius{chip="a",sensor="temp2"} 47',
        "node_load1 0.42",
        "node_boot_time_seconds 1000",
        "node_time_seconds 4600",
        `node_network_receive_bytes_total{device="eth0"} ${rx}`,
        'node_network_receive_bytes_total{device="lo"} 999999',
        'node_network_transmit_bytes_total{device="eth0"} 100',
      ].join("\n");
    const a = parsePrometheus(text(100, 100, 1000), 0);
    expect(a).toMatchObject({ mem: 25, swap: null, disk: 75, tempC: 47, load: 0.42, uptimeSec: 3600, rxBytes: 1000 });
    const b = parsePrometheus(text(130, 170, 31_000), 10_000);
    expect(rates(a, b)).toEqual({ cpu: 70, rxBps: 3000, txBps: 0 });
    expect(rates(undefined, b)).toEqual({ cpu: null, rxBps: null, txBps: null });
    // A counter reset (reboot) is not a negative rate.
    expect(rates(b, parsePrometheus(text(1, 1, 10), 20_000)).rxBps).toBeNull();
  });

  it("parses the agent and keeps missing values null", () => {
    const s = parseAgent({ cpu: 12.5, mem: 140, swap: null }, 5);
    expect(s).toMatchObject({ cpu: 12.5, mem: 100, swap: null, disk: null, tempC: null });
    // Byte counts (agent 4+): sane pairs only; older agents simply have none.
    const b = parseAgent({ mem: 40, memUsed: 3.2e9, memTotal: 8e9, swapUsed: 0, swapTotal: 0, diskUsed: 70e9, diskTotal: 64e9 }, 5).bytes;
    expect(b).toEqual({ mem: { used: 3.2e9, total: 8e9 }, swap: null, disk: { used: 64e9, total: 64e9 } });
    expect(s.bytes).toEqual({ mem: null, swap: null, disk: null });
    // Agent 5 on a laptop: battery and OS; nonsense is dropped.
    expect(parseAgent({ battery: { pct: 87.4, charging: true, onAc: true }, os: "macos" }, 5)).toMatchObject({ battery: { pct: 87, charging: true, onAc: true }, os: "macos" });
    expect(parseAgent({ battery: { pct: "full" }, os: "windows" }, 5)).toMatchObject({ battery: null, os: null });
    expect(() => parseAgent("nope", 5)).toThrow();
  });

  it("sums real interfaces from /proc/net/dev", () => {
    const dev = [
      "Inter-|   Receive                                                |  Transmit",
      " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
      "    lo: 9999 1 0 0 0 0 0 0 9999 1 0 0 0 0 0 0",
      "  eth0: 1000 10 0 0 0 0 0 0 500 5 0 0 0 0 0 0",
      " wlan0: 24 1 0 0 0 0 0 0 6 1 0 0 0 0 0 0",
      "docker0: 77 1 0 0 0 0 0 0 77 1 0 0 0 0 0 0",
    ].join("\n");
    expect(parseNetDev(dev)).toEqual({ rx: 1024, tx: 506 });
    expect(parseNetDev("header\nheader\n")).toBeNull();
  });

  it("builds Wake-on-LAN magic packets", () => {
    const p = magicPacket("AA:bb:cc:dd:ee:01");
    expect(p).toHaveLength(102);
    expect([...p.subarray(0, 6)]).toEqual([255, 255, 255, 255, 255, 255]);
    expect(p.subarray(96).toString("hex")).toBe("aabbccddee01");
    expect(() => magicPacket("zz:bb:cc:dd:ee:01")).toThrow();
  });

  it("never calls a device off without confirmation", () => {
    const m = { cpu: 10, tempC: 40 };
    expect(deriveStatus({ tcp: true, http: null, metrics: true, power: null }, m)).toBe("online");
    expect(deriveStatus({ tcp: false, http: null, metrics: null, power: null }, m)).toBe("unreachable");
    expect(deriveStatus({ tcp: false, http: null, metrics: null, power: false }, m)).toBe("offline");
    expect(deriveStatus({ tcp: true, http: false, metrics: null, power: null }, m)).toBe("degraded");
    expect(deriveStatus({ tcp: true, http: null, metrics: true, power: null }, { ...m, tempC: 85 })).toBe("degraded");
    expect(deriveStatus({ tcp: null, http: null, metrics: null, power: null }, m)).toBe("unknown");
  });
});

describe("energy", () => {
  const base = { flatPrice: 0, tiers: [], vatPercent: 0 };
  it("compares with last month up to the same day and time", () => {
    const tz = "Asia/Ho_Chi_Minh";
    const nov = (day: string) => (day.startsWith("2026-11-") ? 10 : undefined); // 10 kWh every November day
    // 2 Dec 06:00 local: 1 Nov in full + a quarter of 2 Nov.
    expect(lastMonthToDate(nov, Date.parse("2026-12-02T06:00:00+07:00"), tz)).toEqual({ kwh: 12.5, estimated: false });
    // 31 Mar: February is shorter, so all of it.
    const feb = (day: string) => (day.startsWith("2026-02-") ? 2 : undefined);
    expect(lastMonthToDate(feb, Date.parse("2026-03-31T12:00:00+07:00"), tz)).toEqual({ kwh: 56, estimated: false });
    // History starting on 8 Nov: the missing days share what the month total leaves (300 − 23 × 10 = 70 → 10/day).
    const from8 = (day: string) => (day >= "2026-11-08" && day <= "2026-11-30" ? 10 : undefined);
    expect(lastMonthToDate(from8, Date.parse("2026-12-02T06:00:00+07:00"), tz, 300)).toEqual({ kwh: 12.5, estimated: true });
    // Without the month total a missing day means no comparison rather than a wrong one.
    expect(lastMonthToDate(from8, Date.parse("2026-12-02T06:00:00+07:00"), tz)).toBeNull();
  });
  it("estimates flat and tiered costs, including VAT and usage beyond the last block", () => {
    expect(energyCost(10, { ...base, tariff: "none" })).toBeNull();
    expect(energyCost(10, { ...base, tariff: "flat", flatPrice: 3000, vatPercent: 8 })).toBeCloseTo(32_400);
    const tiered = { ...base, tariff: "tiered" as const, tiers: [{ upTo: 50, price: 1000 }, { upTo: 100, price: 2000 }, { upTo: null, price: 3000 }] };
    expect(energyCost(30, tiered)).toBe(30_000);
    expect(energyCost(120, tiered)).toBe(50 * 1000 + 50 * 2000 + 20 * 3000);
    expect(energyCost(120, { ...tiered, tiers: tiered.tiers.slice(0, 2) })).toBe(50 * 1000 + 70 * 2000);
  });

  it("groups statistics into local days", () => {
    const tz = "Asia/Ho_Chi_Minh";
    const d1 = Date.parse("2026-11-29T00:00:00+07:00");
    expect(localMidnight(d1 + 5 * 3600_000, tz)).toBe(d1);
    const rows = [
      { start: d1, change: 5.5 },
      { start: new Date(d1 + 86_400_000).toISOString(), change: 7 },
      { start: d1 + 86_400_000 + 3600_000, change: 1 },
      { start: d1, change: null },
      { start: d1, change: -3 },
    ];
    expect(dailyFromStatistics(rows, tz)).toEqual([
      { day: "2026-11-29", kwh: 5.5 },
      { day: "2026-11-30", kwh: 8 },
    ]);
  });
});

describe("energy from today / this month sensors", () => {
  it("reads both directly, converts units and estimates today's cost as the month's increment", async () => {
    expect(kwhOf({ state: "1500", attributes: { unit_of_measurement: "Wh" } })).toBe(1.5);
    expect(kwhOf({ state: "unavailable" })).toBeNull();
    const energy = { enabled: true, powerEntity: "", energyEntity: "", todayEntity: "sensor.today", monthEntity: "sensor.month", lastMonthEntity: "sensor.last", acTodayEntity: "sensor.ac_today", acMonthEntity: "sensor.ac_month", currency: "VND", tariff: "tiered" as const, flatPrice: 0, tiers: [{ upTo: 50, price: 1000 }, { upTo: null, price: 2000 }], vatPercent: 0 };
    const config = { get: () => ({ timezone: "Asia/Ho_Chi_Minh", energy }) };
    const states = new Map([
      ["sensor.today", { state: "4", attributes: { unit_of_measurement: "kWh" } }],
      ["sensor.month", { state: "52", attributes: { unit_of_measurement: "kWh" } }],
      ["sensor.last", { state: "60", attributes: { unit_of_measurement: "kWh" } }],
      ["sensor.ac_today", { state: "1500", attributes: { unit_of_measurement: "Wh" } }],
      ["sensor.ac_month", { state: "unavailable" }],
    ]);
    const ha = { statesFor: async () => states };
    const live = { call: async () => { throw new Error("no statistics"); } };
    const svc = new EnergyService(config as never, ha as never, live as never, () => Date.parse("2026-11-30T12:00:00+07:00"));
    const out = await svc.get();
    expect(out).toMatchObject({ configured: true, todayKwh: 4, monthKwh: 52, lastMonthKwh: 60, acTodayKwh: 1.5, acMonthKwh: null, daily: [] });
    expect(out.error).toBe("AC month sensor unavailable");
    expect(out.lastMonthCost).toBe(50 * 1000 + 10 * 2000);
    expect(out.monthCost).toBe(50 * 1000 + 2 * 2000);
    expect(out.todayCost).toBe(out.monthCost! - (48 * 1000)); // 48 kWh before today
  });
});

describe("energy history from Home Assistant statistics", () => {
  it("backfills daily house/AC figures and derives today's total from the month sensor", async () => {
    const tz = "Asia/Ho_Chi_Minh";
    const now = Date.parse("2026-12-01T12:00:00+07:00");
    const d = (iso: string) => Date.parse(iso);
    const energy = { enabled: true, powerEntity: "", energyEntity: "", todayEntity: "", monthEntity: "sensor.month", lastMonthEntity: "", acTodayEntity: "sensor.ac_today", acMonthEntity: "", currency: "VND", tariff: "none" as const, flatPrice: 0, tiers: [], vatPercent: 0 };
    const config = { get: () => ({ timezone: tz, energy }) };
    const states = new Map([
      ["sensor.month", { state: "2.7", attributes: { unit_of_measurement: "kWh" } }],
      ["sensor.ac_today", { state: "1.6", attributes: { unit_of_measurement: "kWh" } }],
    ]);
    const stats: Record<string, { day: unknown[]; hour: unknown[] }> = {
      "sensor.month": { day: [{ start: d("2026-11-29T00:00:00+07:00"), change: 6 }, { start: d("2026-11-30T00:00:00+07:00"), change: 7.5 }], hour: [{ start: d("2026-12-01T08:00:00+07:00"), change: 2.7 }] },
      "sensor.ac_today": { day: [{ start: d("2026-11-30T00:00:00+07:00"), change: 3 }], hour: [{ start: d("2026-12-01T09:00:00+07:00"), change: 1.6 }] },
    };
    const live = { call: async (m: { statistic_ids: string[]; period: "day" | "hour" }) => ({ [m.statistic_ids[0]!]: stats[m.statistic_ids[0]!]![m.period] }) };
    const svc = new EnergyService(config as never, { statesFor: async () => states } as never, live as never, () => now);
    const out = await svc.get();
    expect(out.todayKwh).toBe(2.7);
    expect(out.monthly?.at(-1)).toEqual({ key: "2026-12", totalKwh: 2.7, acKwh: null }); // month sensor wins
    expect(out.history).toEqual([
      { day: "2026-11-29", totalKwh: 6, acKwh: null },
      { day: "2026-11-30", totalKwh: 7.5, acKwh: 3 },
      { day: "2026-12-01", totalKwh: 2.7, acKwh: 1.6 },
    ]);
  });
});

describe("infrastructure service", () => {
  it("checks devices through TCP and agent reports, keeps history, and guards actions by role", async () => {
    const tcp = createTcp((s) => s.end()).listen(0, "127.0.0.1");
    await new Promise((r) => tcp.once("listening", r));
    closers.push(() => new Promise<void>((r) => tcp.close(() => r())));
    const tcpPort = (tcp.address() as AddressInfo).port;

    const udp = createSocket("udp4");
    const packets: Buffer[] = [];
    udp.on("message", (m) => packets.push(m));
    await new Promise<void>((r) => udp.bind(0, "127.0.0.1", () => r()));
    closers.push(() => {
      udp.close();
    });

    app = await buildApp({ dataDir: dir });
    const admin = await pair(app, "admin");
    const control = await pair(app, "control");
    const infra = {
      showHost: false,
      devices: [
        { id: "nas", name: "NAS", kind: "server", host: "127.0.0.1", tcpPort, metrics: { provider: "push" }, managementUrl: "http://nas.lan:5000" },
        { id: "ryzen", name: "Ryzen", kind: "workstation", host: "127.0.0.1", tcpPort: 1, wol: { mac: "aa:bb:cc:dd:ee:ff", broadcast: "127.0.0.1", port: (udp.address() as AddressInfo).port } },
      ],
    };
    expect((await app.inject({ method: "PUT", url: "/api/infra/config", headers: control, payload: { infra } })).statusCode).toBe(403);
    const put = await app.inject({ method: "PUT", url: "/api/infra/config", headers: admin, payload: { infra } });
    expect(put.statusCode).toBe(200);
    expect(put.json().tokens).toEqual({ nas: false, ryzen: false });
    const { token } = (await app.inject({ method: "POST", url: "/api/infra/nas/agent-token", headers: admin })).json();
    expect((await app.inject({ url: "/api/infra/config", headers: admin })).json().tokens).toEqual({ nas: true, ryzen: false });
    expect((await app.inject("/api/config")).body).not.toContain(token);
    const reported = await app.inject({ method: "POST", url: "/api/infra/agent/report", headers: { "x-chrono-desk": "1", authorization: `Bearer ${token}` }, payload: { cpu: 33, mem: 50, tempC: 45 } });
    expect(reported.statusCode).toBe(200);

    // A stale shared-config save does not drop the devices.
    const cfg = (await app.inject("/api/config")).json();
    await app.inject({ method: "PUT", url: "/api/config", headers: admin, payload: { ...cfg, infra: { showHost: true, devices: [] } } });
    expect((await app.inject({ url: "/api/config", headers: admin })).json().infra.devices).toHaveLength(2);
    // Readers that are not admins do not see machine addresses.
    expect((await app.inject("/api/config")).json().infra.devices).toEqual([]);

    const refreshed = await app.inject({ method: "POST", url: "/api/infra/refresh", headers: control, payload: {} });
    const [nas, ryzen] = refreshed.json().devices;
    expect(nas).toMatchObject({ id: "nas", status: "online", cpu: 33, mem: 50, tempC: 45, actions: { wake: false, managementUrl: "http://nas.lan:5000" } });
    expect(ryzen).toMatchObject({ id: "ryzen", status: "unreachable", cpu: null, lastSeen: null, actions: { wake: true } });
    expect(ryzen.reason).toContain("tcp 1");
    // Saving the config polls once, the refresh polls again.
    expect((await app.inject("/api/infra/nas/history?hours=1")).json().points.length).toBeGreaterThanOrEqual(1);

    // Unpaired: read-only.
    expect((await app.inject({ method: "POST", url: "/api/infra/ryzen/wake", headers: { "x-chrono-desk": "1" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/infra/ryzen/wake", headers: control })).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(packets).toHaveLength(3);
    expect(packets[0]!.subarray(6, 12).toString("hex")).toBe("aabbccddeeff");
    expect((await app.inject("/api/infra")).json().devices[1].wakingUntil).toBeGreaterThan(Date.now());
    expect((await app.inject({ method: "POST", url: "/api/infra/nas/wake", headers: control })).statusCode).toBe(400);

    expect((await app.inject({ method: "PUT", url: "/api/infra/config", headers: admin, payload: { infra: { devices: [{ id: "host", name: "x" }] } } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/api/infra/config", headers: admin, payload: { infra: { devices: [{ id: "a", name: "x", healthUrl: "file:///etc/passwd" }] } } })).statusCode).toBe(400);
  });

  it("reads power and daily energy from Home Assistant and estimates cost", { timeout: 15_000 }, async () => {
    const tz = "Asia/Ho_Chi_Minh";
    const now = Date.now();
    const dayMs = (n: number) => {
      const d = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now - n * 86_400_000) + "T00:00:00+07:00");
      return d.getTime();
    };
    const seen: any[] = [];
    const wss = new WebSocketServer({ port: 0 });
    closers.push(() => new Promise<void>((r) => wss.close(() => r())));
    wss.on("connection", (ws) => {
      ws.send(JSON.stringify({ type: "auth_required" }));
      ws.on("message", (raw) => {
        const m = JSON.parse(String(raw));
        const reply = (result: unknown) => ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
        if (m.type === "auth") return ws.send(JSON.stringify({ type: "auth_ok" }));
        if (m.type === "get_states") return reply([{ entity_id: "sensor.power", state: "1.25", attributes: { unit_of_measurement: "kW" } }]);
        if (m.type === "subscribe_events") return reply(null);
        if (m.type === "recorder/statistics_during_period") {
          seen.push(m);
          const rows = m.period === "day" ? [{ start: dayMs(2), change: 10 }, { start: dayMs(1), change: 12 }, { start: dayMs(0), change: 2 }] : [{ start: dayMs(0), change: 1.5 }, { start: dayMs(0) + 3600_000, change: 1 }];
          return reply({ "sensor.energy": rows });
        }
      });
    });
    app = await buildApp({ dataDir: dir, haLive: true, haRetryMs: 50 });
    const admin = await pair(app, "admin");
    await app.inject({ method: "PUT", url: "/api/ha/config", headers: admin, payload: { url: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`, token: "t", entities: [] } });
    const cfg = (await app.inject("/api/config")).json();
    await app.inject({ method: "PUT", url: "/api/config", headers: admin, payload: { ...cfg, energy: { powerEntity: "sensor.power", energyEntity: "sensor.energy", currency: "VND", tariff: "flat", flatPrice: 3000, vatPercent: 0 } } });
    let e: any;
    for (let i = 0; i < 40; i++) {
      e = (await app.inject("/api/energy")).json();
      if (e.daily.length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(seen.map((m) => [m.period, m.statistic_ids, m.types, m.units])).toContainEqual(["day", ["sensor.energy"], ["change"], { energy: "kWh" }]);
    expect(e).toMatchObject({ configured: true, powerW: 1250, todayKwh: 2.5 });
    expect(e.daily.at(-1)).toEqual({ day: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now), kwh: 2.5 });
    expect(e.monthCost).toBeCloseTo(e.monthKwh * 3000);
    expect(e.todayCost).toBeCloseTo(2.5 * 3000);
  });

  it("reports energy as not configured without sensors", async () => {
    app = await buildApp({ dataDir: dir });
    expect((await app.inject("/api/energy")).json()).toMatchObject({ configured: false, powerW: null, monthCost: null });
  });
});

describe("push agents", () => {
  it("accept reports only with the machine's own token", async () => {
    app = await buildApp({ dataDir: dir });
    const admin = await pair(app, "admin");
    const infra = { showHost: false, devices: [{ id: "nas", name: "NAS", kind: "server", host: "", tcpPort: null, metrics: { provider: "push" } }] };
    expect((await app.inject({ method: "PUT", url: "/api/infra/config", headers: admin, payload: { infra } })).statusCode).toBe(200);
    const control = await pair(app, "control");
    expect((await app.inject({ method: "POST", url: "/api/infra/nas/agent-token", headers: control })).statusCode).toBe(403);
    const created = (await app.inject({ method: "POST", url: "/api/infra/nas/agent-token", headers: admin, payload: { server: "https://falcon.local", ip: "192.168.1.74" } })).json();
    const token: string = created.token;
    expect(token).toMatch(/^cda_/);
    expect(created.command).toContain(`-e CHRONO_AGENT_TOKEN=${token} `);
    expect(created.command).toContain("--add-host falcon.local:192.168.1.74");

    const report = (tok: string, body: unknown = { cpu: 21, mem: 40, disk: 55, tempC: 44 }) =>
      app!.inject({ method: "POST", url: "/api/infra/agent/report", headers: { "x-chrono-desk": "1", authorization: `Bearer ${tok}` }, payload: body as object });
    expect((await report("cda_wrong")).statusCode).toBe(401);
    // The token is stored only as a hash.
    expect(await readFile(path.join(dir, "secrets.json"), "utf8")).not.toContain(token);

    const first = await report(token);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ intervalSec: 15 });
    const dev = (await app.inject("/api/infra")).json().devices[0];
    expect(dev).toMatchObject({ id: "nas", status: "online", cpu: 21, mem: 40, tempC: 44 });


    // A new token replaces the old one.
    const { token: t2 } = (await app.inject({ method: "POST", url: "/api/infra/nas/agent-token", headers: admin })).json();
    expect((await report(token)).statusCode).toBe(401);
    expect((await report(t2)).statusCode).toBe(200);
  });

  it("migrates machines of the removed pull-mode agent to push", async () => {
    await writeFile(
      path.join(dir, "config.json"),
      JSON.stringify({ infra: { devices: [{ id: "pi", name: "Pi", metrics: { provider: "agent", url: "http://10.0.0.5:9101/metrics" }, services: ["smbd"] }] } }),
    );
    app = await buildApp({ dataDir: dir });
    const admin = await pair(app, "admin");
    const [pi] = (await app.inject({ url: "/api/infra/config", headers: admin })).json().infra.devices;
    expect(pi.metrics.provider).toBe("push");
    expect(pi).not.toHaveProperty("services");
  });
});

describe("agent docker command", () => {
  const base = { token: "cda_x", caB64: "Q0E=", ip: "192.168.1.74" };
  it("maps .local names to the LAN IP and embeds the CA only for https", () => {
    const local = agentRunCommand({ ...base, server: "https://falcon.local/" });
    expect(local).toContain("--add-host falcon.local:192.168.1.74 \\");
    expect(local).toContain("-e CHRONO_AGENT_SERVER=https://falcon.local \\");
    expect(local).toContain("-e CHRONO_AGENT_CA_B64=Q0E=");
    expect(local.trim().endsWith("ghcr.io/baremetal-core/chrono-agent:latest")).toBe(true);
    expect(agentRunCommand({ ...base, server: "http://falcon.local" })).not.toContain("CA_B64");
  });
  it("leaves other names and IPs to DNS unless an IP is given explicitly", () => {
    expect(agentRunCommand({ ...base, server: "https://falcon.tail1234.ts.net" })).not.toContain("--add-host");
    expect(agentRunCommand({ ...base, server: "https://192.168.1.74" })).not.toContain("--add-host");
    expect(agentRunCommand({ ...base, server: "https://chrono.lan", mapHost: true })).toContain("--add-host chrono.lan:192.168.1.74");
  });
});

describe("macOS agent install", () => {
  it("serves the installer with the agent and CA embedded, and prints a one-line command", () => {
    const script = macInstallScript("Q0E=");
    expect(script).toContain('EMBEDDED_CA_B64="Q0E="');
    expect(script).not.toContain("__CHRONO_AGENT_B64__");
    const agent = Buffer.from(/EMBEDDED_AGENT_B64="([^"]+)"/.exec(script)![1]!, "base64").toString();
    expect(agent).toContain("def mac_metrics()");
    const cmd = agentMacCommand({ server: "https://falcon.local/", token: "cda_x", caB64: "Q0E=" });
    expect(cmd).toBe("curl -fsSL --cacert <(echo 'Q0E=' | base64 -D) https://falcon.local/api/infra/agent/install-macos.sh | bash -s -- --server https://falcon.local --token cda_x");
    expect(agentMacCommand({ server: "http://10.0.0.2:8080", token: "cda_x", caB64: "Q0E=" })).not.toContain("--cacert");
  });
});
