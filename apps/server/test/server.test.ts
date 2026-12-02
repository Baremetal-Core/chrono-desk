import { mkdir, mkdtemp, readFile, stat, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { filterSelectable, normalizeEvent } from "../src/ha.js";
import { AuthStore } from "../src/auth.js";
import { WeatherService, STALE_AFTER_MS, parseForecast } from "../src/weather.js";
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

/** Headers of a freshly paired display (admin unless stated), for authenticated, CSRF-safe requests. */
let H: Record<string, string> = {};
async function pairAs(a: FastifyInstance, role: "admin" | "control" = "admin", name = "test"): Promise<Record<string, string>> {
  const { code } = await new AuthStore(dir).createCode(role);
  const res = await a.inject({ method: "POST", url: "/api/auth/pair", headers: { "x-chrono-desk": "1" }, payload: { code, name } });
  if (res.statusCode !== 200) throw new Error(`pairing failed: ${res.body}`);
  return { cookie: String(res.headers["set-cookie"]).split(";")[0]!, "x-chrono-desk": "1" };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("config", () => {
  it("serves defaults, validates and persists atomically", async () => {
    app = await buildApp({ dataDir: dir });
    H = await pairAs(app);
    const def = (await app.inject("/api/config")).json();
    expect(def.language).toBe("vi");

    const bad = await app.inject({ headers: H, method: "PUT", url: "/api/config", payload: { ...def, language: "xx" } });
    expect(bad.statusCode).toBe(400);

    const ok = await app.inject({ headers: H, method: "PUT", url: "/api/config", payload: { ...def, language: "en", showLunar: false } });
    expect(ok.statusCode).toBe(200);
    const onDisk = JSON.parse(await readFile(path.join(dir, "config.json"), "utf8"));
    expect(onDisk.language).toBe("en");

    await app.close();
    app = await buildApp({ dataDir: dir });
    H = await pairAs(app);
    expect((await app.inject("/api/config")).json().showLunar).toBe(false);
  });
});

describe("config compatibility", () => {
  it("loads a config saved by an older version and adds what is new", async () => {
    await writeFile(path.join(dir, "config.json"), JSON.stringify({ language: "en", appOrder: ["settings", "clock", "weather", "calendar", "home", "system"], ha: { url: "http://ha:8123", entities: ["light.a"] } }));
    app = await buildApp({ dataDir: dir });
    H = await pairAs(app);
    const c = (await app.inject({ url: "/api/config", headers: H })).json();
    expect(c.language).toBe("en");
    expect(c.ha).toEqual({ url: "http://ha:8123", entities: ["light.a"], custom: {}, purifier: null });
    expect(c.appOrder).toEqual(["settings", "clock", "weather", "calendar", "home", "system", "media", "infra", "energy"]);
    expect(c.dashboard.widgets.map((w: { type: string }) => w.type)).toEqual(["clock", "weather", "now-playing", "infrastructure", "home-assistant"]);
    expect(c.infra).toEqual({ showHost: true, devices: [] });
    expect(c.calendar).toEqual({ entities: [] });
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
    const out = filterSelectable([
      { entity_id: "light.a", state: "on" },
      { entity_id: "sensor.t", state: "20" },
      { entity_id: "binary_sensor.d", state: "off" },
      { entity_id: "climate.ac", state: "off", attributes: { friendly_name: "AC" } },
      { entity_id: "automation.x", state: "on" },
    ]);
    expect(out.map((e) => e.id).sort()).toEqual(["binary_sensor.d", "climate.ac", "light.a", "sensor.t"]);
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
    H = await pairAs(app);
    const put = await app.inject({
      headers: H,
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

    expect((await app.inject({ headers: H, method: "POST", url: "/api/ha/toggle", payload: { entityId: "light.other" } })).statusCode).toBe(400);
    const ok = await app.inject({ headers: H, method: "POST", url: "/api/ha/toggle", payload: { entityId: "light.lamp" } });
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
    H = await pairAs(app);
    await app.inject({ headers: H, method: "PUT", url: "/api/ha/config", payload: { url: "http://ha", entities: ["switch.a"] } });
    const first = app.inject({ headers: H, method: "POST", url: "/api/ha/toggle", payload: { entityId: "switch.a" } });
    await new Promise((r) => setTimeout(r, 20));
    const second = await app.inject({ headers: H, method: "POST", url: "/api/ha/toggle", payload: { entityId: "switch.a" } });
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
    H = await pairAs(app);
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
    H = await pairAs(app);
    await app.inject({ headers: H, method: "PUT", url: "/api/ha/config", payload: { url: "http://ha:8123", token: "t", entities: ["light.a"] } });
    const stale = (await app.inject("/api/config")).json();
    const res = await app.inject({ headers: H, method: "PUT", url: "/api/config", payload: { ...stale, ha: { url: "", entities: [] }, showLunar: false } });
    expect(res.json().ha).toEqual({ url: "http://ha:8123", entities: ["light.a"], custom: {}, purifier: null });
    expect(res.json().showLunar).toBe(false);
  });
});

describe("forecast parsing", () => {
  const place = { name: "X", latitude: 1, longitude: 2 };
  it("reads wind, UV and sun times, and reports missing ones as null", () => {
    const p = parseForecast(
      {
        current: { temperature_2m: 30, apparent_temperature: 33, relative_humidity_2m: 60, weather_code: 2, is_day: 1, wind_speed_10m: 9, wind_direction_10m: 120, uv_index: 4.5 },
        daily: { time: [100], weather_code: [2], temperature_2m_max: [31], temperature_2m_min: [24], precipitation_probability_max: [20], sunrise: [120], sunset: [160], uv_index_max: [null] },
      },
      place,
      1,
    );
    expect(p.current).toMatchObject({ windSpeed: 9, windDirection: 120, windGusts: null, uvIndex: 4.5 });
    expect(p.daily[0]).toMatchObject({ sunrise: 120_000, sunset: 160_000, uvMax: null, windMax: null });
  });
});

describe("calendar", () => {
  it("normalizes all-day and timed events and drops events without a start", () => {
    expect(normalizeEvent({ summary: " Trip ", start: { date: "2026-12-01" }, end: { date: "2026-12-03" }, uid: "u1" }, "calendar.home", "Home")).toEqual({
      id: "calendar.home:u1",
      calendarId: "calendar.home",
      calendarName: "Home",
      title: "Trip",
      allDay: true,
      start: "2026-12-01",
      end: "2026-12-03",
      location: null,
    });
    const timed = normalizeEvent({ summary: "Call", start: { dateTime: "2026-12-01T09:00:00+07:00" }, uid: "u2", recurrence_id: "r1" }, "calendar.w", "Work")!;
    expect(timed).toMatchObject({ allDay: false, end: "2026-12-01T09:00:00+07:00", id: "calendar.w:u2@r1" });
    expect(normalizeEvent({ summary: "x", start: {} }, "calendar.a", "A")).toBeNull();
    expect(normalizeEvent({ summary: "x", start: { dateTime: "nope" } }, "calendar.a", "A")).toBeNull();
  });

  it("returns events from working calendars and reports the failing one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.endsWith("/api/calendars")) return json([{ entity_id: "calendar.home", name: "Home" }]);
        if (u.includes("/api/calendars/calendar.home?")) {
          expect(u).toContain("start=2026-11-29T00%3A00%3A00.000Z");
          return json([{ summary: "Dentist", start: { dateTime: "2026-12-02T09:00:00+07:00" }, end: { dateTime: "2026-12-02T10:00:00+07:00" }, uid: "d" }]);
        }
        if (u.includes("/api/calendars/calendar.broken?")) return json({}, 500);
        return json([]);
      }),
    );
    app = await buildApp({ dataDir: dir });
    H = await pairAs(app);
    const q = "/api/calendar/events?from=2026-11-30&to=2026-12-06";
    expect((await app.inject(q)).json()).toMatchObject({ configured: false, events: [] });

    await app.inject({ headers: H, method: "PUT", url: "/api/ha/config", payload: { url: "http://ha:8123", token: TOKEN, entities: [] } });
    const cfg = (await app.inject("/api/config")).json();
    const saved = await app.inject({ headers: H, method: "PUT", url: "/api/config", payload: { ...cfg, calendar: { entities: ["calendar.home", "calendar.broken"] } } });
    expect(saved.json().calendar.entities).toEqual(["calendar.home", "calendar.broken"]);

    const res = (await app.inject(q)).json();
    expect(res.configured).toBe(true);
    expect(res.events.map((e: { title: string; calendarName: string }) => [e.title, e.calendarName])).toEqual([["Dentist", "Home"]]);
    expect(res.error).toContain("calendar.broken");
    expect(JSON.stringify(res)).not.toContain(TOKEN);

    expect((await app.inject("/api/calendar/events?from=2026-01-01&to=2026-06-01")).statusCode).toBe(400);
    expect((await app.inject("/api/calendar/events?from=tomorrow&to=2026-06-01")).statusCode).toBe(400);
    expect((await app.inject({ headers: H, method: "PUT", url: "/api/config", payload: { ...cfg, calendar: { entities: ["light.x"] } } })).statusCode).toBe(400);
  });

  it("syncs on demand: Home Assistant refreshes the calendars and the cache is dropped", async () => {
    let title = "Dentist";
    const posted: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith("/api/services/homeassistant/update_entity")) return posted.push(JSON.parse(String(init?.body))), json([]);
        if (u.endsWith("/api/calendars")) return json([{ entity_id: "calendar.home", name: "Home" }]);
        if (u.includes("/api/calendars/calendar.home?")) return json([{ summary: title, start: { dateTime: "2026-12-02T09:00:00+07:00" }, end: { dateTime: "2026-12-02T10:00:00+07:00" }, uid: "d" }]);
        return json([]);
      }),
    );
    app = await buildApp({ dataDir: dir });
    H = await pairAs(app);
    await app.inject({ headers: H, method: "PUT", url: "/api/ha/config", payload: { url: "http://ha:8123", token: TOKEN, entities: [] } });
    const cfg = (await app.inject("/api/config")).json();
    await app.inject({ headers: H, method: "PUT", url: "/api/config", payload: { ...cfg, calendar: { entities: ["calendar.home"] } } });
    const q = "/api/calendar/events?from=2026-11-30&to=2026-12-06";
    expect((await app.inject(q)).json().events[0].title).toBe("Dentist");
    title = "Dentist (moved)";
    expect((await app.inject(q)).json().events[0].title).toBe("Dentist"); // cached

    expect((await app.inject({ method: "POST", url: "/api/calendar/sync", headers: { "x-chrono-desk": "1" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/calendar/sync", headers: H })).statusCode).toBe(200);
    expect(posted).toEqual([{ entity_id: ["calendar.home"] }]);
    expect((await app.inject(q)).json().events[0].title).toBe("Dentist (moved)");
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
