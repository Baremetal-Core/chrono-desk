import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { WebSocketServer, type WebSocket as WsSocket } from "ws";
import { buildApp } from "../src/app.js";
import { AuthStore } from "../src/auth.js";
import { Hub } from "../src/stream.js";

let dir: string;
let app: FastifyInstance | undefined;
const CSRF = { "x-chrono-desk": "1" };

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "chrono-auth-"));
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function pair(a: FastifyInstance, role: "admin" | "control", extra: Record<string, string> = {}) {
  const { code } = await new AuthStore(dir).createCode(role);
  const res = await a.inject({ method: "POST", url: "/api/auth/pair", headers: { ...CSRF, ...extra }, payload: { code, name: `${role} display` } });
  return { res, headers: { ...CSRF, cookie: String(res.headers["set-cookie"]).split(";")[0]! } };
}

describe("pairing and roles", () => {
  it("lets unpaired browsers read but not change anything", async () => {
    app = await buildApp({ dataDir: dir });
    expect((await app.inject("/api/config")).statusCode).toBe(200);
    expect((await app.inject("/api/ha")).statusCode).toBe(200);
    expect((await app.inject("/api/auth/me")).json()).toEqual({ device: null });
    const cfg = (await app.inject("/api/config")).json();
    expect((await app.inject({ method: "PUT", url: "/api/config", headers: CSRF, payload: cfg })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/ha/toggle", headers: CSRF, payload: { entityId: "light.a" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/ha/entities" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/auth/devices" })).statusCode).toBe(401);
  });

  it("refuses state changes without the app header or from another origin", async () => {
    app = await buildApp({ dataDir: dir });
    const { headers } = await pair(app, "admin");
    const cfg = (await app.inject("/api/config")).json();
    const { "x-chrono-desk": _drop, ...noHeader } = headers;
    expect((await app.inject({ method: "PUT", url: "/api/config", headers: noHeader, payload: cfg })).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: "/api/config", headers: { ...headers, host: "falcon.local", origin: "https://evil.example" }, payload: cfg })).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: "/api/config", headers: { ...headers, host: "falcon.local", origin: "https://falcon.local" }, payload: cfg })).statusCode).toBe(200);
  });

  it("applies the CSRF check to percent-encoded paths too", async () => {
    app = await buildApp({ dataDir: dir });
    const { headers } = await pair(app, "admin");
    const { "x-chrono-desk": _drop, ...cookieOnly } = headers;
    const res = await app.inject({ method: "POST", url: "/%61pi/auth/unpair", headers: { ...cookieOnly, origin: "http://evil.example" } });
    expect(res.statusCode).toBe(403);
    expect((await app.inject({ url: "/api/auth/me", headers })).json().device).not.toBeNull();
  });

  it("hides internal addresses from readers that are not admins", async () => {
    app = await buildApp({ dataDir: dir });
    const admin = await pair(app, "admin");
    await app.inject({ method: "PUT", url: "/api/ha/config", headers: admin.headers, payload: { url: "http://10.0.0.5:8123", token: "t", entities: [] } });
    expect((await app.inject("/api/config")).json().ha.url).toBe("");
    const control = await pair(app, "control");
    expect((await app.inject({ url: "/api/config", headers: control.headers })).json().ha.url).toBe("");
    expect((await app.inject({ url: "/api/config", headers: admin.headers })).json().ha.url).toBe("http://10.0.0.5:8123");
  });

  it("keeps codes single-use and the rate limit effective under concurrent attempts", async () => {
    const store = new AuthStore(dir);
    const { code } = await store.createCode("admin");
    const same = await Promise.allSettled([store.pair(code, "a"), store.pair(code, "b"), store.pair(code, "c")]);
    expect(same.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const guesses = await Promise.allSettled(Array.from({ length: 50 }, () => store.pair("00000000", "x")));
    const codes = guesses.map((r) => (r.status === "rejected" ? (r.reason as { status: number }).status : 200));
    expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(10);
    expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(40);
  });

  it("pairs with a single-use code, stores only hashes and sets a hardened cookie", async () => {
    app = await buildApp({ dataDir: dir });
    const { code } = await new AuthStore(dir).createCode("control");
    const res = await app.inject({ method: "POST", url: "/api/auth/pair", headers: { ...CSRF, "x-forwarded-proto": "https" }, payload: { code: `${code.slice(0, 4)} ${code.slice(4)}`, name: "Note 20" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().device).toMatchObject({ name: "Note 20", role: "control" });
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/^cd_device=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Secure");

    const token = cookie.split(";")[0]!.split("=")[1]!;
    const devicesFile = await readFile(path.join(dir, "devices.json"), "utf8");
    expect(devicesFile).not.toContain(token);
    expect(await readFile(path.join(dir, "pairing-codes.json"), "utf8")).not.toContain(code);
    expect((await stat(path.join(dir, "devices.json"))).mode & 0o777).toBe(0o600);

    const again = await app.inject({ method: "POST", url: "/api/auth/pair", headers: CSRF, payload: { code, name: "x" } });
    expect(again.statusCode).toBe(401);
  });

  it("rate limits wrong codes and rejects expired ones", async () => {
    let t = 1_000_000;
    const store = new AuthStore(dir, () => t);
    const { code } = await store.createCode("admin");
    t += 11 * 60_000;
    await expect(store.pair(code, "late")).rejects.toMatchObject({ status: 401 });
    for (let i = 0; i < 9; i++) await expect(store.pair("00000000", "x")).rejects.toMatchObject({ status: 401 });
    const fresh = await store.createCode("admin");
    await expect(store.pair(fresh.code, "x")).rejects.toMatchObject({ status: 429 });
    t += 11 * 60_000;
    const later = await store.createCode("admin");
    await expect(store.pair(later.code, "ok")).resolves.toMatchObject({ device: { role: "admin" } });
  });

  it("separates control from admin, manages devices and protects the last admin", async () => {
    app = await buildApp({ dataDir: dir });
    const admin = await pair(app, "admin");
    const control = await pair(app, "control");
    const cfg = (await app.inject("/api/config")).json();
    expect((await app.inject({ method: "PUT", url: "/api/config", headers: control.headers, payload: cfg })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/auth/codes", headers: control.headers, payload: { role: "admin" } })).statusCode).toBe(403);

    const list = await app.inject({ url: "/api/auth/devices", headers: admin.headers });
    expect(list.json()).toHaveLength(2);
    expect(list.body).not.toContain("tokenHash");

    const code = await app.inject({ method: "POST", url: "/api/auth/codes", headers: admin.headers, payload: { role: "control" } });
    expect(code.json().code).toMatch(/^\d{8}$/);

    const adminId = admin.res.json().device.id;
    const controlId = control.res.json().device.id;
    expect((await app.inject({ method: "PATCH", url: `/api/auth/devices/${adminId}`, headers: admin.headers, payload: { role: "control" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "PATCH", url: `/api/auth/devices/${controlId}`, headers: admin.headers, payload: { name: "Kitchen" } })).json().name).toBe("Kitchen");

    expect((await app.inject({ method: "DELETE", url: `/api/auth/devices/${controlId}`, headers: admin.headers })).statusCode).toBe(200);
    expect((await app.inject({ url: "/api/auth/me", headers: control.headers })).json()).toEqual({ device: null });
    expect((await app.inject({ method: "POST", url: "/api/ha/toggle", headers: control.headers, payload: { entityId: "light.a" } })).statusCode).toBe(401);

    // Credentials survive a restart.
    await app.close();
    app = await buildApp({ dataDir: dir });
    expect((await app.inject({ url: "/api/auth/me", headers: admin.headers })).json().device.id).toBe(adminId);
  });
});

describe("typed Home Assistant actions", () => {
  it("validates actions against the entity's capabilities", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith("/api/states"))
          return json([
            { entity_id: "light.desk", state: "on", attributes: { brightness: 128, supported_color_modes: ["brightness"] } },
            { entity_id: "light.plain", state: "on", attributes: { supported_color_modes: ["onoff"] } },
            { entity_id: "climate.ac", state: "cool", attributes: { current_temperature: 27, temperature: 25, min_temp: 16, max_temp: 30, hvac_modes: ["off", "cool", "dry"] } },
            { entity_id: "sensor.power", state: "320", attributes: { unit_of_measurement: "W", device_class: "power" } },
          ]);
        calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
        return json([]);
      }),
    );
    app = await buildApp({ dataDir: dir });
    const { headers } = await pair(app, "control");
    const { headers: adminH } = await pair(app, "admin");
    await app.inject({ method: "PUT", url: "/api/ha/config", headers: adminH, payload: { url: "http://ha", token: "t", entities: ["light.desk", "light.plain", "climate.ac", "sensor.power"], custom: { "sensor.power": { name: "Power now", icon: "zap" } } } });

    const st = (await app.inject("/api/ha")).json();
    expect(st.entities).toEqual([
      expect.objectContaining({ id: "light.desk", dimmable: true, brightness: 50 }),
      expect.objectContaining({ id: "light.plain", dimmable: false }),
      expect.objectContaining({ id: "climate.ac", currentTemp: 27, targetTemp: 25, hvacModes: ["off", "cool", "dry"] }),
      expect.objectContaining({ id: "sensor.power", name: "Power now", icon: "zap", unit: "W", deviceClass: "power" }),
    ]);

    const act = (payload: Record<string, unknown>) => app!.inject({ method: "POST", url: "/api/ha/action", headers, payload });
    expect((await act({ entityId: "light.desk", action: "brightness", value: 40 })).statusCode).toBe(200);
    expect(calls.at(-1)).toEqual({ url: "http://ha/api/services/light/turn_on", body: { entity_id: "light.desk", brightness_pct: 40 } });
    expect((await act({ entityId: "light.plain", action: "brightness", value: 40 })).statusCode).toBe(400);
    expect((await act({ entityId: "light.desk", action: "brightness", value: 150 })).statusCode).toBe(400);
    expect((await act({ entityId: "climate.ac", action: "set_temperature", value: 24 })).statusCode).toBe(200);
    expect(calls.at(-1)?.body).toEqual({ entity_id: "climate.ac", temperature: 24 });
    expect((await act({ entityId: "climate.ac", action: "set_temperature", value: 40 })).statusCode).toBe(400);
    expect((await act({ entityId: "climate.ac", action: "hvac_mode", value: "dry" })).statusCode).toBe(200);
    expect((await act({ entityId: "climate.ac", action: "hvac_mode", value: "heat" })).statusCode).toBe(400);
    expect((await act({ entityId: "sensor.power", action: "toggle" })).statusCode).toBe(400);
    expect((await act({ entityId: "sensor.power", action: "turn_on" })).statusCode).toBe(400);
    expect((await act({ entityId: "light.desk", action: "rm -rf" })).statusCode).toBe(400);
  });
});

/** Minimal Home Assistant WebSocket API. */
function fakeHaWs(token: string) {
  const wss = new WebSocketServer({ port: 0 });
  const sockets = new Set<WsSocket>();
  let states = [{ entity_id: "light.desk", state: "off", attributes: { friendly_name: "Desk" } }];
  wss.on("connection", (ws) => {
    sockets.add(ws);
    ws.on("close", () => sockets.delete(ws));
    ws.send(JSON.stringify({ type: "auth_required" }));
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type === "auth") ws.send(JSON.stringify(m.access_token === token ? { type: "auth_ok" } : { type: "auth_invalid" }));
      else if (m.type === "get_states") ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result: states }));
      else if (m.type === "subscribe_events") ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result: null }));
      else if (m.type === "ping") ws.send(JSON.stringify({ id: m.id, type: "pong" }));
    });
  });
  return {
    url: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`,
    connections: () => sockets.size,
    change(state: string) {
      states = [{ ...states[0]!, state }];
      for (const ws of sockets) ws.send(JSON.stringify({ type: "event", event: { event_type: "state_changed", data: { entity_id: "light.desk", new_state: states[0] } } }));
    },
    dropAll: () => sockets.forEach((ws) => ws.terminate()),
    close: () => new Promise<void>((r) => wss.close(() => r())),
  };
}

/** Reads SSE events from the running server. */
async function openStream(base: string) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/stream`, { signal: ctrl.signal });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const next = async (event: string, pred: (d: any) => boolean = () => true, timeoutMs = 4000): Promise<any> => {
    const until = Date.now() + timeoutMs;
    for (;;) {
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = /^event: (.+)$/m.exec(chunk)?.[1];
        const data = /^data: (.+)$/m.exec(chunk)?.[1];
        if (ev === event && data && pred(JSON.parse(data))) return JSON.parse(data);
      }
      if (Date.now() > until) throw new Error(`no ${event} event`);
      const r = await Promise.race([reader.read(), new Promise<null>((ok) => setTimeout(() => ok(null), until - Date.now()))]);
      if (!r || r.done) continue;
      buf += dec.decode(r.value, { stream: true });
    }
  };
  return { res, next, close: () => ctrl.abort() };
}

describe("real-time Home Assistant", () => {
  it("streams WebSocket state changes to displays and reconnects after a drop", { timeout: 20_000 }, async () => {
    const ha = fakeHaWs("ws-token");
    try {
      // Retry floor above the 150 ms broadcast debounce, so the short "polling" phase is observable.
      app = await buildApp({ dataDir: dir, haLive: true, haRetryMs: 400 });
      const { headers } = await pair(app, "admin");
      await app.inject({ method: "PUT", url: "/api/ha/config", headers, payload: { url: ha.url, token: "ws-token", entities: ["light.desk"] } });
      await app.listen({ port: 0, host: "127.0.0.1" });
      const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

      const stream = await openStream(base);
      expect(stream.res.headers.get("content-type")).toContain("text/event-stream");
      await stream.next("config");
      const live = await stream.next("ha", (d) => d.mode === "live");
      expect(live.entities[0]).toMatchObject({ id: "light.desk", state: "off", name: "Desk" });

      ha.change("on");
      expect((await stream.next("ha", (d) => d.entities[0].state === "on")).mode).toBe("live");
      ha.dropAll();
      await stream.next("ha", (d) => d.mode === "polling");
      await stream.next("ha", (d) => d.mode === "live"); // reconnected with backoff
      ha.change("off");
      await stream.next("ha", (d) => d.entities[0].state === "off");
      stream.close();
    } finally {
      await app?.close();
      app = undefined;
      await ha.close();
    }
  });

  it("never keeps event streams whose client is gone", () => {
    const res = (destroyed = false) => {
      const r = { destroyed, writableEnded: false, chunks: 0, writeHead: () => r, write: () => (r.chunks++, true), on: () => r, end: () => undefined };
      return r;
    };
    const hub = new Hub();
    const gone = res(true);
    expect(hub.add(gone as never)).toBe(true);
    expect(hub.size).toBe(0);
    const live = res();
    const dying = res();
    hub.add(live as never);
    hub.add(dying as never);
    expect(hub.size).toBe(2);
    dying.destroyed = true;
    hub.send("x", 1);
    expect(hub.size).toBe(1);
    hub.close();
  });

  it("does not hammer Home Assistant when the token is refused", async () => {
    const ha = fakeHaWs("right");
    try {
      app = await buildApp({ dataDir: dir, haLive: true, haRetryMs: 20 });
      const { headers } = await pair(app, "admin");
      await app.inject({ method: "PUT", url: "/api/ha/config", headers, payload: { url: ha.url, token: "wrong", entities: ["light.desk"] } });
      await new Promise((r) => setTimeout(r, 400));
      expect(ha.connections()).toBe(0); // backed off to the maximum instead of retrying every 20 ms
    } finally {
      await app?.close();
      app = undefined;
      await ha.close();
    }
  });
});
