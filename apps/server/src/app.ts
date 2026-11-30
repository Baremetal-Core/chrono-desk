import { existsSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { z, ZodError } from "zod";
import type { GeocodeResult, Health } from "@chrono-desk/shared";
import { ConfigStore, SecretStore } from "./config.js";
import { HaError, HaService } from "./ha.js";
import { APP_VERSION, getSystemStatus } from "./system.js";
import { WeatherService } from "./weather.js";

export interface AppOptions {
  dataDir: string;
  webDist?: string;
  logger?: boolean;
  haToken?: string;
  /** Start the background weather refresh loop (off in tests). */
  startWeather?: boolean;
}

const HaConfigSchema = z.object({
  url: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "url must start with http:// or https://"),
  token: z.string().trim().optional(),
  entities: z.array(z.string().regex(/^[a-z_]+\.[A-Za-z0-9_]+$/)).max(6),
});

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger
      ? { redact: { paths: ["req.headers.authorization", "req.headers.cookie"], censor: "[redacted]" } }
      : false,
  });

  const config = new ConfigStore(opts.dataDir);
  const secrets = new SecretStore(opts.dataDir, opts.haToken);
  await Promise.all([config.load(), secrets.load()]);
  const ha = new HaService(config, secrets);
  const weather = new WeatherService(opts.dataDir, () => config.get().weather, app.log);
  await weather.loadCache();

  if (opts.startWeather) {
    weather.start();
    app.addHook("onClose", async () => weather.stop());
  }

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "invalid body", issues: err.issues });
    if (err instanceof HaError) return reply.code(err.status).send({ error: err.message });
    const code = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    if (code === 500) app.log.error({ err: err.message }, "unhandled error");
    return reply.code(code).send({ error: code === 500 ? "internal error" : err.message });
  });

  app.get("/api/health", async (): Promise<Health> => ({ ok: true, version: APP_VERSION, time: Date.now() }));

  app.get("/api/config", async () => config.get());
  app.put("/api/config", async (req) => {
    const before = config.get().weather;
    // Home Assistant settings are only changed through /api/ha/config, so a stale client copy cannot wipe them.
    const body = typeof req.body === "object" && req.body !== null ? req.body : {};
    const next = await config.set({ ...body, ha: config.get().ha });
    if (before.latitude !== next.weather.latitude || before.longitude !== next.weather.longitude) {
      void weather.onPlaceChanged();
    }
    ha.invalidate();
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
  app.put("/api/ha/config", async (req) => {
    const body = HaConfigSchema.parse(req.body);
    if (body.token !== undefined) await secrets.setHaToken(body.token);
    await config.set({ ...config.get(), ha: { url: body.url, entities: body.entities } });
    ha.invalidate();
    return ha.status();
  });
  app.get("/api/ha/entities", async () => ha.listEntities());
  app.post("/api/ha/toggle", async (req) => {
    const { entityId } = z.object({ entityId: z.string() }).parse(req.body);
    await ha.toggle(entityId);
    return { ok: true };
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
  app.get("/api/calendar/list", async () => ha.listCalendars());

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
