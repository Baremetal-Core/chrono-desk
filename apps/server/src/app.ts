import { QuoteService } from "./quote.js";
import { agentMacCommand, agentRunCommand, caddyRootCaB64, lanIp, macInstallScript } from "./agentCommand.js";
import { existsSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import type { FastifyRequest, preHandlerHookHandler } from "fastify";
import { z, ZodError } from "zod";
import { HA_MAX_ENTITIES, HaCustomSchema, InfraConfigSchema, PurifierMapSchema, type GeocodeResult, type Health, type PairedDevice, type Role } from "@chrono-desk/shared";
import { AuthStore, PairingError, roleAllows } from "./auth.js";
import { ConfigStore, SecretStore } from "./config.js";
import { HaError, HaService } from "./ha.js";
import { HaLive } from "./ha-live.js";
import { purifierIds } from "./purifier.js";
import { Hub } from "./stream.js";
import { InfraError, InfraService } from "./infra.js";
import { EnergyService } from "./energy.js";
import { EnergyHistory } from "./energyHistory.js";
import { MediaError, MediaService } from "./media.js";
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
  /** Poll monitored machines every 30 s (off in tests, which call refresh). */
  infraPolling?: boolean;
  /** fetch used for the quote of the day (tests stub it). */
  quoteFetch?: typeof fetch;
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

const PurifierActionSchema = z.union([
  z.object({ action: z.enum(["power", "childLock", "buzzer"]), value: z.boolean() }),
  z.object({ action: z.enum(["mode", "brightness"]), value: z.string().max(40) }),
  z.object({ action: z.literal("level"), value: z.number() }),
  z.object({ action: z.literal("resetFilter") }),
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
      const p = config.get().ha.purifier;
      if (changed === "all" || config.get().ha.entities.some((id) => changed.has(id)) || (p && purifierIds(p).some((id) => changed.has(id)))) pushHa();
      if (changed === "all" || config.get().media.haEntities.some((id) => changed.has(id))) pushMedia();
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

  const infra = new InfraService(config, secrets, ha, () => getSystemStatus(opts.dataDir), app.log, () => hub.send("infra", { devices: infra.snapshot() }));
  if (opts.infraPolling) infra.start();
  const energy = new EnergyService(config, ha, live, Date.now, new EnergyHistory(opts.dataDir));
  if (opts.infraPolling) {
    const sampleEnergy = setInterval(() => void energy.sample().catch(() => undefined), 5 * 60_000);
    sampleEnergy.unref();
    app.addHook("onClose", async () => clearInterval(sampleEnergy));
  }
  const media = new MediaService(config, ha, () => pushMedia());
  let mediaTimer: ReturnType<typeof setTimeout> | undefined;
  let lastMedia = "";
  function pushMedia() {
    clearTimeout(mediaTimer);
    mediaTimer = setTimeout(async () => {
      if (!hub.size) return;
      const m = await media.payload();
      const json = JSON.stringify(m);
      if (json !== lastMedia) {
        lastMedia = json;
        hub.send("media", m);
      }
    }, 150);
  }
  // preClose: open event streams would otherwise keep server.close() waiting forever.
  app.addHook("preClose", async () => {
    media.closeStreams();
    clearTimeout(mediaTimer);
    infra.stop();
    live.stop();
    clearInterval(poll);
    clearTimeout(haTimer);
    hub.close();
  });

  app.decorateRequest("device", null);
  app.addHook("onRequest", async (req, reply) => {
    // Browsers use the cookie; the Android companion sends its credential as a bearer token.
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
    req.device = auth.authenticate(bearer ?? readCookie(req, COOKIE));
    // State-changing requests must come from this app: a custom header (forces a CORS preflight that is never
    // granted) and, when the browser sends one, a same-origin Origin. Together with SameSite=Strict this stops CSRF.
    // Every method that can change state, on any path: the raw URL may be percent-encoded ("/%61pi/…") while the
    // router still matches it, so checking the path prefix here would be bypassable.
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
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
  const quotes = new QuoteService(opts.dataDir, opts.quoteFetch);
  await weather.loadCache();

  if (opts.startWeather) {
    weather.start();
    app.addHook("onClose", async () => weather.stop());
  }

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "invalid body", issues: err.issues });
    if (err instanceof HaError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof PairingError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof InfraError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof MediaError) return reply.code(err.status).send({ error: err.message });
    const code = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    if (code === 500) app.log.error({ err: err.message }, "unhandled error");
    return reply.code(code).send({ error: code === 500 ? "internal error" : err.message });
  });

  app.get("/api/health", async (): Promise<Health> => ({ ok: true, version: APP_VERSION, time: Date.now() }));

  // Readers that are not admins get the config without internal addresses (machines, URLs, MACs, HA address).
  const publicConfig = () => {
    const c = config.get();
    return { ...c, ha: { ...c.ha, url: "" }, infra: { showHost: c.infra.showHost, devices: [] } };
  };
  const configFor = (device: PairedDevice | null) => (device && roleAllows(device.role, "admin") ? config.get() : publicConfig());
  app.get("/api/config", async (req) => configFor(req.device));
  app.put("/api/config", { preHandler: need("admin") }, async (req) => {
    const before = config.get().weather;
    // Home Assistant and monitored machines are only changed through their own routes, so a stale client copy
    // cannot wipe them.
    const body = typeof req.body === "object" && req.body !== null ? req.body : {};
    const next = await config.set({ ...body, ha: config.get().ha, infra: config.get().infra });
    energy.invalidate();
    if (before.latitude !== next.weather.latitude || before.longitude !== next.weather.longitude) {
      void weather.onPlaceChanged();
    }
    ha.invalidate();
    hub.send("config", publicConfig());
    pushHa();
    return next;
  });

  // Optional ?lat&lon&name serve a per-device location without changing the shared one.
  app.get("/api/quote", async () => quotes.get(config.get().timezone));
  // Fetch today's quote at startup, so displays get it from the cache instead of waiting on a slow API.
  if (opts.startWeather) void quotes.get(config.get().timezone);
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
    await config.set({ ...config.get(), ha: { ...prev, url: body.url, entities: body.entities, custom: body.custom ?? prev.custom } });
    ha.invalidate();
    const after = ha.conn();
    if (before?.url !== after?.url || before?.token !== after?.token) live.restart();
    hub.send("config", publicConfig());
    pushHa();
    return ha.status();
  });
  app.get("/api/ha/entities", { preHandler: need("admin") }, async () => ha.listEntities());
  app.get("/api/ha/purifiers", { preHandler: need("admin") }, async () => ha.discoverPurifiers());
  app.put("/api/ha/purifier", { preHandler: need("admin") }, async (req) => {
    const body = z.object({ purifier: PurifierMapSchema.nullable() }).parse(req.body);
    await config.set({ ...config.get(), ha: { ...config.get().ha, purifier: body.purifier } });
    ha.invalidate();
    hub.send("config", publicConfig());
    pushHa(0);
    return ha.status();
  });
  app.post("/api/ha/purifier/action", { preHandler: need("control") }, async (req) => {
    const a = PurifierActionSchema.parse(req.body);
    await ha.purifierAction(a);
    pushHa(300);
    return { ok: true };
  });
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
    // Gather everything before taking over the response: a client that disconnects meanwhile must not leave a dead
    // entry in the hub (its "close" event would already have fired).
    const initial = [
      { event: "config", data: publicConfig() },
      { event: "ha", data: await ha.status() },
      { event: "infra", data: { devices: infra.snapshot() } },
      { event: "media", data: await media.payload() },
    ];
    reply.hijack();
    if (reply.raw.destroyed || req.raw.socket.destroyed) return;
    if (!hub.add(reply.raw, initial)) reply.raw.writeHead(503, { "Content-Type": "application/json" }).end('{"error":"too many streams"}');
  });

  // Pairing and device management.
  app.get("/api/auth/me", async (req) => ({ device: req.device }));
  app.post("/api/auth/pair", async (req, reply) => {
    const b = z
      .object({ code: z.string().trim().regex(/^\d{4}\s?\d{4}$/, "8 digits"), name: z.string().trim().min(1).max(40), client: z.enum(["browser", "companion"]).default("browser") })
      .parse(req.body);
    const { device, token } = await auth.pair(b.code, b.name, b.client);
    app.log.info({ device: device.id, role: device.role, client: b.client }, "device paired");
    // Apps keep the credential themselves (bearer token); browsers get an httpOnly cookie and never see it.
    if (b.client === "companion") return { device, token };
    reply.header("Set-Cookie", deviceCookie(req, token, COOKIE_MAX_AGE));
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
  app.post("/api/calendar/sync", { preHandler: need("control") }, async () => {
    await ha.syncCalendars();
    return { ok: true };
  });

  app.get("/api/system", async () => getSystemStatus(opts.dataDir));

  // Monitored machines.
  const tokenFlags = () => Object.fromEntries(config.get().infra.devices.map((d) => [d.id, secrets.pushTokenSet(d.id)]));
  app.get("/api/infra", async () => ({ devices: infra.snapshot() }));
  app.get("/api/infra/:id/history", async (req) => {
    const { id } = req.params as { id: string };
    const { hours } = z.object({ hours: z.coerce.number().min(1).max(24).default(6) }).parse(req.query);
    return infra.historyOf(id, hours);
  });
  app.get("/api/infra/config", { preHandler: need("admin") }, async () => ({ infra: config.get().infra, tokens: tokenFlags() }));
  app.put("/api/infra/config", { preHandler: need("admin") }, async (req) => {
    const body = z.object({ infra: InfraConfigSchema }).parse(req.body);
    const ids = body.infra.devices.map((d) => d.id);
    if (new Set(ids).size !== ids.length || ids.includes("host")) throw new InfraError("device ids must be unique and not 'host'");
    await config.set({ ...config.get(), infra: body.infra });
    await secrets.keepPushTokens(ids);
    hub.send("config", publicConfig());
    void infra.pollAll();
    return { infra: config.get().infra, tokens: tokenFlags() };
  });
  // Push agents: no paired display, just the machine's own token (Authorization: Bearer cda_…).
  app.post("/api/infra/agent/report", { bodyLimit: 64_000 }, async (req, reply) => {
    const token = /^Bearer (cda_\S+)$/.exec(req.headers.authorization ?? "")?.[1];
    const id = token ? secrets.pushDevice(token) : null;
    if (!id) return reply.code(401).send({ error: "unknown agent token" });
    try {
      return infra.receivePush(id, req.body);
    } catch (e) {
      if (e instanceof InfraError) throw e;
      return reply.code(400).send({ error: "malformed report" });
    }
  });
  // Returns the token (shown once) and the full `docker run` command for the machine. `server` defaults to the address
  // this display uses; `ip` maps that name inside the container (default: this server's LAN IP for .local names).
  app.post("/api/infra/:id/agent-token", { preHandler: need("admin") }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const b = z
      .object({ server: z.string().url().regex(/^https?:\/\//).max(200).optional(), ip: z.string().ip({ version: "v4" }).optional() })
      .parse(req.body ?? {});
    const d = config.get().infra.devices.find((x) => x.id === id);
    if (!d) throw new InfraError("no such device", 404);
    const origin = typeof req.headers.origin === "string" && /^https?:\/\//.test(req.headers.origin) ? req.headers.origin : `https://${req.headers.host ?? "localhost"}`;
    const server = b.server ?? origin;
    const token = await secrets.newPushToken(id);
    const caB64 = await caddyRootCaB64();
    return {
      token,
      command: agentRunCommand({ server, token, caB64, ip: b.ip ?? (await lanIp()), mapHost: !!b.ip }),
      macCommand: agentMacCommand({ server, token, caB64 }),
      caFound: !!caB64,
    };
  });
  // The macOS installer (agent and CA embedded; no secrets: the token is passed on the command line).
  app.get("/api/infra/agent/install-macos.sh", async (_req, reply) => {
    reply.header("content-type", "text/x-shellscript; charset=utf-8").header("cache-control", "no-store");
    return macInstallScript(await caddyRootCaB64());
  });
  app.post("/api/infra/refresh", { preHandler: need("control") }, async (req) => {
    const { id } = z.object({ id: z.string().max(32).optional() }).parse(req.body ?? {});
    await infra.refresh(id);
    return { devices: infra.snapshot() };
  });
  app.post("/api/infra/:id/wake", { preHandler: need("control") }, async (req) => {
    await infra.wake((req.params as { id: string }).id);
    return { ok: true };
  });

  // Media: Home Assistant players + Android companions.
  app.get("/api/media", async () => media.payload());
  app.get("/api/media/art/:id", async (req, reply) => {
    const art = await media.art(decodeURIComponent((req.params as { id: string }).id)).catch(() => null);
    if (!art) return reply.code(404).send({ error: "no artwork" });
    return reply.header("Content-Type", art.mime).header("Cache-Control", "private, max-age=86400").send(art.data);
  });
  app.post("/api/media/command", { preHandler: need("control") }, async (req) => {
    const body = z
      .union([
        z.object({ sourceId: z.string().max(200), action: z.enum(["play", "pause", "toggle", "next", "previous"]) }),
        z.object({ sourceId: z.string().max(200), action: z.enum(["seek", "volume"]), value: z.number() }),
      ])
      .parse(req.body);
    await media.command(body);
    if (!live.isConnected) pushMedia();
    return { ok: true };
  });
  app.post("/api/media/companion/state", { preHandler: need("control"), bodyLimit: 1_200_000 }, async (req) => {
    media.report(req.device!.id, req.device!.name, req.body);
    return { ok: true };
  });
  app.get("/api/media/companion/commands", { preHandler: need("control") }, async (req, reply) => {
    reply.hijack();
    media.attach(req.device!.id, reply.raw);
  });

  // Energy (Home Assistant sensors + statistics).
  app.get("/api/energy", async () => energy.get());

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
