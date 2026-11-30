import { existsSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import type { FastifyRequest, preHandlerHookHandler } from "fastify";
import { z, ZodError } from "zod";
import { HA_MAX_ENTITIES, HaCustomSchema, type GeocodeResult, type Health, type PairedDevice, type Role } from "@chrono-desk/shared";
import { AuthStore, PairingError, roleAllows } from "./auth.js";
import { ConfigStore, SecretStore } from "./config.js";
import { HaError, HaService } from "./ha.js";
import { HaLive } from "./ha-live.js";
import { Hub } from "./stream.js";
import { APP_VERSION, getSystemStatus } from "./system.js";
import { WeatherService } from "./weather.js";

export interface AppOptions {
  dataDir: string;
  webDist?: string;
  logger?: boolean;
  haToken?: string;
  /** Start the background weather refresh loop (off in tests). */
  startWeather?: boolean;
  /** Keep a Home Assistant WebSocket subscription (off in tests unless they test it). */
  haLive?: boolean;
  /** Retry floor for the HA WebSocket (tests shorten it). */
  haRetryMs?: number;
}

declare module "fastify" {
  interface FastifyRequest {
    device: PairedDevice | null;
  }
}

export const COOKIE = "cd_device";
const COOKIE_MAX_AGE = 400 * 86_400; // the longest browsers keep a cookie

function readCookie(req: FastifyRequest, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

function deviceCookie(req: FastifyRequest, value: string, maxAge: number): string {
  const secure = req.protocol === "https" || req.headers["x-forwarded-proto"] === "https";
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

/** 401 without a paired device, 403 when its role is not enough. */
const need =
  (role: Role): preHandlerHookHandler =>
  (req, reply, done) => {
    if (!req.device) return void reply.code(401).send({ error: "this display is not paired" });
    if (!roleAllows(req.device.role, role)) return void reply.code(403).send({ error: `requires the ${role} role` });
    done();
  };

const ActionSchema = z.union([
  z.object({ entityId: z.string(), action: z.enum(["toggle", "turn_on", "turn_off"]) }),
  z.object({ entityId: z.string(), action: z.literal("brightness"), value: z.number().int() }),
  z.object({ entityId: z.string(), action: z.literal("set_temperature"), value: z.number() }),
  z.object({ entityId: z.string(), action: z.literal("hvac_mode"), value: z.string().max(40) }),
]);

const HaConfigSchema = z.object({
  url: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "url must start with http:// or https://"),
  token: z.string().trim().optional(),
  entities: z.array(z.string().regex(/^[a-z_]+\.[A-Za-z0-9_]+$/)).max(HA_MAX_ENTITIES),
  custom: z.record(HaCustomSchema).optional(),
});

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger
      ? { redact: { paths: ["req.headers.authorization", "req.headers.cookie"], censor: "[redacted]" } }
      : false,
  });

  const config = new ConfigStore(opts.dataDir);
  const secrets = new SecretStore(opts.dataDir, opts.haToken);
  const auth = new AuthStore(opts.dataDir);
  await Promise.all([config.load(), secrets.load(), auth.load()]);
  const ha = new HaService(config, secrets);
  const hub = new Hub();

  // Push Home Assistant states to displays: on WebSocket changes to configured entities, or by REST polling while
  // displays are connected and the WebSocket is down. Identical snapshots are not re-sent.
  let lastHa = "";
  let haTimer: ReturnType<typeof setTimeout> | undefined;
  const pushHa = (delay = 150) => {
    clearTimeout(haTimer);
    haTimer = setTimeout(async () => {
      if (!hub.size) return;
      const st = await ha.status();
      const json = JSON.stringify(st);
      if (json === lastHa) return;
      lastHa = json;
      hub.send("ha", st);
    }, delay);
  };
  const live = new HaLive(
    () => ha.conn(),
    (changed) => {
      if (changed === "all" || config.get().ha.entities.some((id) => changed.has(id))) pushHa();
    },
    app.log,
    undefined,
    opts.haRetryMs,
  );
  ha.live = live;
  const poll = setInterval(() => {
    if (hub.size && !live.isConnected && ha.conn()) pushHa(0);
  }, 3000);
  poll.unref();
  if (opts.haLive) live.start();
  // preClose: open event streams would otherwise keep server.close() waiting forever.
  app.addHook("preClose", async () => {
    live.stop();
    clearInterval(poll);
    clearTimeout(haTimer);
    hub.close();
  });

  app.decorateRequest("device", null);
  app.addHook("onRequest", async (req, reply) => {
    req.device = auth.authenticate(readCookie(req, COOKIE));
    // State-changing requests must come from this app: a custom header (forces a CORS preflight that is never
    // granted) and, when the browser sends one, a same-origin Origin. Together with SameSite=Strict this stops CSRF.
    if (req.method !== "GET" && req.method !== "HEAD" && req.url.startsWith("/api/")) {
      if (req.headers["x-chrono-desk"] !== "1") return reply.code(403).send({ error: "missing X-Chrono-Desk header" });
      const origin = req.headers.origin;
      if (origin) {
        let host = "";
        try {
          host = new URL(origin).host;
        } catch {
          /* invalid origin */
        }
        if (host !== req.headers.host) return reply.code(403).send({ error: "cross-origin request refused" });
      }
    }
  });
  const weather = new WeatherService(opts.dataDir, () => config.get().weather, app.log);
  await weather.loadCache();

  if (opts.startWeather) {
    weather.start();
    app.addHook("onClose", async () => weather.stop());
  }

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "invalid body", issues: err.issues });
    if (err instanceof HaError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof PairingError) return reply.code(err.status).send({ error: err.message });
    const code = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    if (code === 500) app.log.error({ err: err.message }, "unhandled error");
    return reply.code(code).send({ error: code === 500 ? "internal error" : err.message });
  });

  app.get("/api/health", async (): Promise<Health> => ({ ok: true, version: APP_VERSION, time: Date.now() }));

  app.get("/api/config", async () => config.get());
  app.put("/api/config", { preHandler: need("admin") }, async (req) => {
    const before = config.get().weather;
    // Home Assistant settings are only changed through /api/ha/config, so a stale client copy cannot wipe them.
    const body = typeof req.body === "object" && req.body !== null ? req.body : {};
    const next = await config.set({ ...body, ha: config.get().ha });
    if (before.latitude !== next.weather.latitude || before.longitude !== next.weather.longitude) {
      void weather.onPlaceChanged();
    }
    ha.invalidate();
    hub.send("config", next);
    pushHa();
    return next;
  });

  // Optional ?lat&lon&name serve a per-device location without changing the shared one.
  app.get("/api/weather", async (req, reply) => {
    const q = z
      .object({
        lat: z.coerce.number().min(-90).max(90).optional(),
        lon: z.coerce.number().min(-180).max(180).optional(),
        name: z.string().max(100).optional(),
      })
      .parse(req.query);
    const payload =
      q.lat !== undefined && q.lon !== undefined
        ? await weather.getFor({ name: q.name ?? "", latitude: q.lat, longitude: q.lon })
        : await weather.get();
    if (!payload) return reply.code(503).send({ error: "weather data unavailable" });
    return payload;
  });

  app.get("/api/geocode", async (req, reply) => {
    const { q, country } = z
      .object({ q: z.string().trim().min(1).max(100), country: z.string().length(2).optional() })
      .parse(req.query);
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.searchParams.set("name", q);
    url.searchParams.set("count", "5");
    url.searchParams.set("language", "en");
    if (country) url.searchParams.set("countryCode", country.toUpperCase());
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = (await res.json()) as { results?: any[] };
      const out: GeocodeResult[] = (j.results ?? []).map((r) => ({
        name: r.name,
        admin: r.admin1 ?? "",
        country: r.country ?? "",
        latitude: r.latitude,
        longitude: r.longitude,
        population: typeof r.population === "number" ? r.population : null,
      }));
      return out;
    } catch (err) {
      app.log.warn({ err: String(err) }, "geocode failed");
      return reply.code(502).send({ error: "geocoding service unavailable" });
    }
  });

  app.get("/api/ha", async () => ha.status());
  app.put("/api/ha/config", { preHandler: need("admin") }, async (req) => {
    const body = HaConfigSchema.parse(req.body);
    const before = ha.conn();
    if (body.token !== undefined) await secrets.setHaToken(body.token);
    const prev = config.get().ha;
    await config.set({ ...config.get(), ha: { url: body.url, entities: body.entities, custom: body.custom ?? prev.custom } });
    ha.invalidate();
    const after = ha.conn();
    if (before?.url !== after?.url || before?.token !== after?.token) live.restart();
    hub.send("config", config.get());
    pushHa();
    return ha.status();
  });
  app.get("/api/ha/entities", { preHandler: need("admin") }, async () => ha.listEntities());
  app.post("/api/ha/toggle", { preHandler: need("control") }, async (req) => {
    const { entityId } = z.object({ entityId: z.string() }).parse(req.body);
    await ha.toggle(entityId);
    if (!live.isConnected) pushHa(300);
    return { ok: true };
  });
  app.post("/api/ha/action", { preHandler: need("control") }, async (req) => {
    await ha.action(ActionSchema.parse(req.body));
    if (!live.isConnected) pushHa(300);
    return { ok: true };
  });

  // Live updates for displays (read-only, like the rest of the GET API).
  app.get("/api/stream", async (req, reply) => {
    reply.hijack();
    const initial = [
      { event: "config", data: config.get() },
      { event: "ha", data: await ha.status() },
    ];
    if (!hub.add(reply.raw, initial)) reply.raw.writeHead(503, { "Content-Type": "application/json" }).end('{"error":"too many streams"}');
  });

  // Pairing and device management.
  app.get("/api/auth/me", async (req) => ({ device: req.device }));
  app.post("/api/auth/pair", async (req, reply) => {
    const b = z.object({ code: z.string().trim().regex(/^\d{4}\s?\d{4}$/, "8 digits"), name: z.string().trim().min(1).max(40) }).parse(req.body);
    const { device, token } = await auth.pair(b.code, b.name);
    reply.header("Set-Cookie", deviceCookie(req, token, COOKIE_MAX_AGE));
    app.log.info({ device: device.id, role: device.role }, "display paired");
    return { device };
  });
  app.post("/api/auth/unpair", { preHandler: need("control") }, async (req, reply) => {
    await auth.revoke(req.device!.id, req.device);
    reply.header("Set-Cookie", deviceCookie(req, "", 0));
    return { ok: true };
  });
  app.get("/api/auth/devices", { preHandler: need("admin") }, async () => auth.list());
  app.patch("/api/auth/devices/:id", { preHandler: need("admin") }, async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ name: z.string().max(40).optional(), role: z.enum(["control", "admin"]).optional() }).parse(req.body);
    return auth.update(id, body);
  });
  app.delete("/api/auth/devices/:id", { preHandler: need("admin") }, async (req) => {
    const { id } = req.params as { id: string };
    await auth.revoke(id, req.device);
    return { ok: true };
  });
  app.post("/api/auth/codes", { preHandler: need("admin") }, async (req) => {
    const { role } = z.object({ role: z.enum(["control", "admin"]) }).parse(req.body);
    return auth.createCode(role);
  });

  // Dates are calendar days; the range is widened by a day on each side so every time zone is covered, and
  // displays bucket events into days in their own zone.
  app.get("/api/calendar/events", async (req) => {
    const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    const { from, to } = z.object({ from: day, to: day }).parse(req.query);
    const start = Date.parse(`${from}T00:00:00Z`) - 86_400_000;
    const end = Date.parse(`${to}T00:00:00Z`) + 2 * 86_400_000;
    if (!(end > start) || end - start > 70 * 86_400_000) throw new HaError("range must be at most 62 days", 400);
    return ha.calendarEvents(new Date(start).toISOString(), new Date(end).toISOString());
  });
  app.get("/api/calendar/list", { preHandler: need("admin") }, async () => ha.listCalendars());

  app.get("/api/system", async () => getSystemStatus(opts.dataDir));

  const webDist = opts.webDist ? path.resolve(opts.webDist) : undefined;
  if (webDist && existsSync(path.join(webDist, "index.html"))) {
    await app.register(fastifyStatic, {
      root: webDist,
      cacheControl: false,
      setHeaders(res, filePath) {
        const base = path.basename(filePath);
        const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
        res.setHeader(
          "Cache-Control",
          base === "index.html" || base === "sw.js" || base === "manifest.webmanifest"
            ? "no-cache"
            : hashed
              ? "public, max-age=31536000, immutable"
              : "public, max-age=3600",
        );
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.method !== "GET") return reply.code(404).send({ error: "not found" });
      return reply.header("Cache-Control", "no-cache").type("text/html").sendFile("index.html");
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "not found" }));
  }

  return app;
}
