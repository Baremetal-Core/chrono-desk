import { mkdir, mkdtemp, readFile, stat, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { filterSwitchable } from "../src/ha.js";
import { WeatherService, STALE_AFTER_MS } from "../src/weather.js";
import { cpuPercent, memAvailable } from "../src/system.js";

const TOKEN = "super-secret-token-xyz";
let dir: string;
let app: FastifyInstance | undefined;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "chrono-"));
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("config", () => {
  it("serves defaults, validates and persists atomically", async () => {
    app = await buildApp({ dataDir: dir });
    const def = (await app.inject("/api/config")).json();
    expect(def.language).toBe("vi");

    const bad = await app.inject({ method: "PUT", url: "/api/config", payload: { ...def, language: "xx" } });
    expect(bad.statusCode).toBe(400);

    const ok = await app.inject({ method: "PUT", url: "/api/config", payload: { ...def, language: "en", showLunar: false } });
    expect(ok.statusCode).toBe(200);
    const onDisk = JSON.parse(await readFile(path.join(dir, "config.json"), "utf8"));
    expect(onDisk.language).toBe("en");

    await app.close();
    app = await buildApp({ dataDir: dir });
    expect((await app.inject("/api/config")).json().showLunar).toBe(false);
  });
});

describe("weather cache", () => {
  const place = { name: "X", latitude: 1, longitude: 2 };
  const forecast = {
    current: { temperature_2m: 30, relative_humidity_2m: 70, apparent_temperature: 33, weather_code: 1, is_day: 1 },
    hourly: { time: [1000], temperature_2m: [29], precipitation_probability: [10], weather_code: [2], is_day: [1] },
    daily: { time: [2000], weather_code: [3], temperature_2m_max: [34], temperature_2m_min: [26], precipitation_probability_max: [40] },
  };
  const log = { warn: () => {}, info: () => {} };

  it("converts times, marks stale on age and on failed attempt, hides old AQI", async () => {
    let t = 1_000_000_000_000;
    let fail = false;
    const fetchMock = vi.fn(async (url: string | URL) => {
      if (fail) throw new Error("offline");
      return String(url).includes("air-quality")
        ? json({ current: { us_aqi: 55, pm2_5: 12 } })
        : json(forecast);
    });
    vi.stubGlobal("fetch", fetchMock);
    const svc = new WeatherService(dir, () => place, log, () => t);

    const first = await svc.get();
    expect(first?.stale).toBe(false);
    expect(first?.hourly[0]?.time).toBe(1_000_000);
    expect(first?.air?.usAqi).toBe(55);

    t += STALE_AFTER_MS - 1;
    expect(svc.snapshot()?.stale).toBe(false);
    t += 2;
    expect(svc.snapshot()?.stale).toBe(true);
    expect(svc.snapshot()?.air).not.toBeNull();

    fail = true;
    expect(await svc.refresh()).toBe(false);
    expect(svc.snapshot()?.stale).toBe(true);

    t += 3 * 3600_000 + 1;
    expect(svc.snapshot()?.air).toBeNull();
  });

  it("survives restart from disk and returns 503 with no cache and no network", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(forecast)));
    const a = new WeatherService(dir, () => place, log);
    await a.get();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const b = new WeatherService(dir, () => place, log);
    await b.loadCache();
    expect(b.snapshot()?.current.temperature).toBe(30);

    const empty = await mkdtemp(path.join(tmpdir(), "chrono-"));
    try {
      app = await buildApp({ dataDir: empty });
      expect((await app.inject("/api/weather")).statusCode).toBe(503);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});

describe("per-device weather location", () => {
  it("serves another place from its own cache without touching the shared one, and survives failures", async () => {
    let t = 1_000_000_000_000;
    let fail = false;
    const fetchMock = vi.fn(async (url: string | URL) => {
      if (fail) throw new Error("offline");
      return json(String(url).includes("air-quality") ? { current: { us_aqi: 40, pm2_5: 9 } } : { current: { temperature_2m: 20, weather_code: 0, is_day: 1 }, hourly: {}, daily: {} });
    });
    vi.stubGlobal("fetch", fetchMock);
    const svc = new WeatherService(dir, () => ({ name: "Home", latitude: 1, longitude: 2 }), { warn: () => {}, info: () => {} }, () => t);
    const other = { name: "Hà Nội", latitude: 21.03, longitude: 105.85 };

    const a = await svc.getFor(other);
    expect(a?.place.name).toBe("Hà Nội");
    expect(a?.current.temperature).toBe(20);
    expect(svc.snapshot()).toBeNull(); // shared place untouched
    const calls = fetchMock.mock.calls.length;
    await svc.getFor(other);
    expect(fetchMock.mock.calls.length).toBe(calls); // served from cache

    t += 16 * 60_000;
    fail = true;
    const stale = await svc.getFor(other);
    expect(stale?.stale).toBe(true);
    expect(stale?.current.temperature).toBe(20);
    expect(await svc.getFor({ name: "Never", latitude: 5, longitude: 5 })).toBeNull();
  });
});

describe("home assistant", () => {
  it("filters switchable domains", () => {
    const out = filterSwitchable([
      { entity_id: "light.a", state: "on" },
      { entity_id: "sensor.t", state: "20" },
      { entity_id: "binary_sensor.d", state: "off" },
      { entity_id: "climate.ac", state: "off", attributes: { friendly_name: "AC" } },
      { entity_id: "automation.x", state: "on" },
    ]);
    expect(out.map((e) => e.id).sort()).toEqual(["climate.ac", "light.a"]);
    expect(out.find((e) => e.id === "climate.ac")?.name).toBe("AC");
  });

  it("never leaks the token, handles failures, and validates toggles", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    let status = 200;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        if (status !== 200) return json({}, status);
        if (String(url).endsWith("/api/states")) return json([{ entity_id: "light.lamp", state: "on", attributes: { friendly_name: "Lamp" } }]);
        return json([]);
      }),
    );
    app = await buildApp({ dataDir: dir });
    const put = await app.inject({
      method: "PUT",
      url: "/api/ha/config",
      payload: { url: "http://ha.local:8123/", token: TOKEN, entities: ["light.lamp"] },
    });
    expect(put.statusCode).toBe(200);
    expect(put.body).not.toContain(TOKEN);

    const secretsFile = path.join(dir, "secrets.json");
    expect((await stat(secretsFile)).mode & 0o777).toBe(0o600);
    expect(await readFile(path.join(dir, "config.json"), "utf8")).not.toContain(TOKEN);

    const haRes = await app.inject("/api/ha");
    expect(haRes.body).not.toContain(TOKEN);
    expect(haRes.json()).toMatchObject({ configured: true, tokenSet: true, error: null });
    expect(haRes.json().entities[0]).toMatchObject({ id: "light.lamp", state: "on", name: "Lamp" });
    expect((await app.inject("/api/config")).body).not.toContain(TOKEN);
    expect((calls[0]?.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);

    expect((await app.inject({ method: "POST", url: "/api/ha/toggle", payload: { entityId: "light.other" } })).statusCode).toBe(400);
    const ok = await app.inject({ method: "POST", url: "/api/ha/toggle", payload: { entityId: "light.lamp" } });
    expect(ok.statusCode).toBe(200);
    expect(calls.at(-1)?.url).toBe("http://ha.local:8123/api/services/light/toggle");

    status = 401;
    await new Promise((r) => setTimeout(r, 2100)); // let the 2 s states cache expire
    const bad = await app.inject("/api/ha");
    expect(bad.statusCode).toBe(200);
    expect(bad.json().error).toBe("HTTP 401: the access token was refused");
    expect(bad.json().entities[0].state).toBe("unavailable");
    expect(bad.body).not.toContain(TOKEN);
  });

  it("returns 409 for a concurrent toggle", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        if (String(url).includes("/api/services/")) await gate;
        return json([]);
      }),
    );
    app = await buildApp({ dataDir: dir, haToken: TOKEN });
    await app.inject({ method: "PUT", url: "/api/ha/config", payload: { url: "http://ha", entities: ["switch.a"] } });
    const first = app.inject({ method: "POST", url: "/api/ha/toggle", payload: { entityId: "switch.a" } });
    await new Promise((r) => setTimeout(r, 20));
    const second = await app.inject({ method: "POST", url: "/api/ha/toggle", payload: { entityId: "switch.a" } });
    expect(second.statusCode).toBe(409);
    release();
    expect((await first).statusCode).toBe(200);
  });
});

describe("static hosting", () => {
  it("serves SPA fallback with cache headers, JSON 404 for /api", async () => {
    const web = path.join(dir, "web");
    await mkdir(path.join(web, "assets"), { recursive: true });
    await writeFile(path.join(web, "index.html"), "<html>app</html>");
    await writeFile(path.join(web, "assets", "a-123.js"), "1");
    app = await buildApp({ dataDir: dir, webDist: web });
    const asset = await app.inject("/assets/a-123.js");
    expect(asset.headers["cache-control"]).toContain("immutable");
    const spa = await app.inject("/some/route");
    expect(spa.body).toContain("app");
    expect(spa.headers["cache-control"]).toBe("no-cache");
    expect((await app.inject("/api/zzz")).statusCode).toBe(404);
  });
});

describe("PUT /api/config", () => {
  it("never changes Home Assistant settings (a stale client copy must not wipe them)", async () => {
    app = await buildApp({ dataDir: dir });
    await app.inject({ method: "PUT", url: "/api/ha/config", payload: { url: "http://ha:8123", token: "t", entities: ["light.a"] } });
    const stale = (await app.inject("/api/config")).json();
    const res = await app.inject({ method: "PUT", url: "/api/config", payload: { ...stale, ha: { url: "", entities: [] }, showLunar: false } });
    expect(res.json().ha).toEqual({ url: "http://ha:8123", entities: ["light.a"] });
    expect(res.json().showLunar).toBe(false);
  });
});

describe("system metrics", () => {
  it("computes CPU utilisation from sample deltas, unknown without elapsed time", () => {
    expect(cpuPercent({ idle: 100, total: 200 }, { idle: 175, total: 300 })).toBeCloseTo(25);
    expect(cpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 200 })).toBeNull();
  });

  it("reads MemAvailable from /proc/meminfo", () => {
    expect(memAvailable("MemTotal:  8000 kB\nMemFree:  100 kB\nMemAvailable:  6000 kB\n")).toBe(6000 * 1024);
    expect(memAvailable("MemTotal: 8000 kB\n")).toBeNull();
  });
});
