import type { CalendarEvent, CalendarInfo, CalendarPayload, HaAction, HaEntity, HaIcon, HaStatus, PurifierAction, PurifierCandidate } from "@chrono-desk/shared";
import type { ConfigStore, SecretStore } from "./config.js";
import type { HaLive, HaState } from "./ha-live.js";
import { PurifierError, mapPurifier, purifierIds, purifierService, purifierState } from "./purifier.js";

export const SWITCHABLE_DOMAINS = [
  "switch",
  "light",
  "fan",
  "input_boolean",
  "scene",
  "script",
  "climate",
  "media_player",
] as const;
/** Read-only domains that can also be shown (sensors, presence…). */
export const SENSOR_DOMAINS = ["sensor", "binary_sensor", "person", "device_tracker"] as const;
const SELECTABLE = new Set<string>([...SWITCHABLE_DOMAINS, ...SENSOR_DOMAINS]);
const ON_OFF = new Set(["switch", "light", "fan", "input_boolean", "climate", "media_player"]);

const STATES_TTL_MS = 1000;
const TIMEOUT_MS = 4000;


export class HaError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export const domainOf = (id: string) => id.split(".")[0] ?? "";

export function describeHttp(status: number): string {
  if (status === 401 || status === 403) return `HTTP ${status}: the access token was refused`;
  if (status === 404) return "HTTP 404: Home Assistant API not found (check the URL)";
  return `HTTP ${status}`;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Typed view of a state: only the attributes Chrono Desk uses, per domain. */
export function toEntity(s: HaState, custom?: { name?: string; icon?: HaIcon }): HaEntity {
  const a = s.attributes ?? {};
  const domain = domainOf(s.entity_id);
  const e: HaEntity = {
    id: s.entity_id,
    name: custom?.name || a.friendly_name || s.entity_id,
    domain,
    state: s.state,
    icon: custom?.icon && custom.icon !== "auto" ? custom.icon : null,
    lastChanged: (s.last_changed && Date.parse(s.last_changed)) || null,
  };
  if (domain === "sensor" || domain === "binary_sensor") {
    e.unit = str(a.unit_of_measurement);
    e.deviceClass = str(a.device_class);
  } else if (domain === "light") {
    const modes = a.supported_color_modes;
    e.dimmable = Array.isArray(modes) ? modes.some((m) => m !== "onoff") : typeof a.brightness === "number";
    const b = num(a.brightness);
    e.brightness = b == null ? null : Math.round((b / 255) * 100);
  } else if (domain === "climate") {
    e.currentTemp = num(a.current_temperature);
    e.targetTemp = num(a.temperature);
    e.minTemp = num(a.min_temp);
    e.maxTemp = num(a.max_temp);
    e.tempStep = num(a.target_temp_step);
    e.hvacModes = Array.isArray(a.hvac_modes) ? a.hvac_modes.filter((m): m is string => typeof m === "string") : [];
  }
  return e;
}

/** Entities that can be put on the dashboard: controllable ones plus sensors and presence. */
export function filterSelectable(states: HaState[]): HaEntity[] {
  return states
    .filter((s) => SELECTABLE.has(domainOf(s.entity_id)))
    .map((s) => toEntity(s))
    .sort((a, b) => a.name.localeCompare(b.name));
}

interface HaCalendarTime {
  date?: string;
  dateTime?: string;
}
interface HaCalendarEvent {
  summary?: string;
  start?: HaCalendarTime;
  end?: HaCalendarTime;
  location?: string | null;
  uid?: string | null;
  recurrence_id?: string | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Converts a Home Assistant calendar event; null when it has no usable start. */
export function normalizeEvent(e: HaCalendarEvent, calendarId: string, calendarName: string): CalendarEvent | null {
  const allDay = !!e.start?.date && !e.start?.dateTime;
  const start = allDay ? e.start!.date! : e.start?.dateTime;
  if (!start || (allDay ? !DAY_RE.test(start) : Number.isNaN(Date.parse(start)))) return null;
  let end = allDay ? e.end?.date : e.end?.dateTime;
  if (!end || (allDay ? !DAY_RE.test(end) : Number.isNaN(Date.parse(end)))) end = start;
  const key = e.uid ? `${e.uid}${e.recurrence_id ? `@${e.recurrence_id}` : ""}` : `${start}|${e.summary ?? ""}`;
  return {
    id: `${calendarId}:${key}`,
    calendarId,
    calendarName,
    title: e.summary?.trim() || "—",
    allDay,
    start,
    end,
    location: e.location?.trim() || null,
  };
}

const CALENDAR_TTL_MS = 2 * 60_000;
const MAX_CALENDAR_RANGES = 8;

export class HaService {
  private readonly calendarCache = new Map<string, { at: number; payload: CalendarPayload }>();
  private cache: { at: number; states: HaState[] } | null = null;
  private pending: Promise<HaState[]> | null = null;
  private readonly switching = new Set<string>();

  constructor(
    private readonly config: ConfigStore,
    private readonly secrets: SecretStore,
    private readonly now: () => number = Date.now,
  ) {}

  /** Real-time state source; when it is subscribed, REST is only used for commands. */
  live: HaLive | null = null;

  conn() {
    const url = this.config.get().ha.url.replace(/\/+$/, "");
    const token = this.secrets.getHaToken();
    return url && token ? { url, token } : null;
  }

  invalidate(): void {
    this.cache = null;
    this.calendarCache.clear();
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const c = this.conn();
    if (!c) throw new HaError("Home Assistant is not configured", 400);
    let res: Response;
    try {
      res = await fetch(`${c.url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${c.token}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new HaError(timeout ? "Home Assistant did not respond (timeout)" : "Home Assistant is unreachable");
    }
    if (!res.ok) throw new HaError(describeHttp(res.status));
    return res.json().catch(() => null);
  }

  private async states(): Promise<HaState[]> {
    const live = this.live?.snapshot();
    if (live) return live;
    if (this.cache && this.now() - this.cache.at < STATES_TTL_MS) return this.cache.states;
    this.pending ??= (this.request("GET", "/api/states") as Promise<HaState[]>)
      .then((states) => {
        if (!Array.isArray(states)) throw new HaError("unexpected response from Home Assistant");
        this.cache = { at: this.now(), states };
        return states;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  async status(): Promise<HaStatus> {
    const ha = this.config.get().ha;
    const tokenSet = this.secrets.hasHaToken();
    const configured = ha.url.length > 0 && tokenSet;
    if (!configured) return { configured, tokenSet, error: null, entities: [] };
    const mode = this.live?.isConnected ? "live" : "polling";
    const missing = (id: string): HaEntity => ({ id, name: ha.custom[id]?.name || id, domain: domainOf(id), state: "unavailable", icon: null });
    try {
      const byId = new Map((await this.states()).map((s) => [s.entity_id, s]));
      const entities = ha.entities.map((id) => {
        const s = byId.get(id);
        return s ? toEntity(s, ha.custom[id]) : missing(id);
      });
      const purifier = ha.purifier ? purifierState(ha.purifier, byId) : null;
      return { configured, tokenSet, error: null, mode, entities, purifier };
    } catch (err) {
      return { configured, tokenSet, error: err instanceof Error ? err.message : "unknown error", mode, entities: ha.entities.map(missing) };
    }
  }

  /** Current states of some entities (live or REST); entities HA does not know are absent. */
  async statesFor(ids: string[]): Promise<Map<string, HaState>> {
    const want = new Set(ids.filter(Boolean));
    if (!want.size || !this.conn()) return new Map();
    return new Map((await this.states()).filter((s) => want.has(s.entity_id)).map((s) => [s.entity_id, s]));
  }

  async listEntities(): Promise<HaEntity[]> {
    return filterSelectable(await this.states());
  }

  /** Devices that look like air purifiers (via Home Assistant's device registry, which needs the WebSocket). */
  async discoverPurifiers(): Promise<PurifierCandidate[]> {
    if (!this.live?.isConnected) throw new HaError("Home Assistant is not connected live yet; try again in a moment", 503);
    const [entities, devices] = await Promise.all([
      this.live.call<{ entity_id: string; device_id: string | null }[]>({ type: "config/entity_registry/list" }),
      this.live.call<{ id: string; name: string | null; name_by_user: string | null }[]>({ type: "config/device_registry/list" }),
    ]);
    const states = new Map((await this.states()).map((st) => [st.entity_id, st]));
    const byDevice = new Map<string, HaState[]>();
    for (const e of entities ?? []) {
      const st = states.get(e.entity_id);
      if (!e.device_id || !st) continue;
      byDevice.set(e.device_id, [...(byDevice.get(e.device_id) ?? []), st]);
    }
    const out: PurifierCandidate[] = [];
    for (const d of devices ?? []) {
      const ents = byDevice.get(d.id);
      const map = ents && mapPurifier(ents, (d.name_by_user || d.name || "Air purifier").slice(0, 60));
      if (map) out.push({ map, pm25: purifierState(map, states).pm25 });
    }
    return out;
  }

  async purifierAction(a: PurifierAction): Promise<void> {
    const m = this.config.get().ha.purifier;
    if (!m) throw new HaError("no air purifier is set up", 400);
    const cur = purifierState(m, await this.statesFor(purifierIds(m)));
    try {
      const { domain, service, data } = purifierService(m, a, cur);
      await this.call(domain, service, data);
    } catch (e) {
      if (e instanceof PurifierError) throw new HaError(e.message, 400);
      throw e;
    }
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    const list = (await this.request("GET", "/api/calendars")) as { entity_id?: string; name?: string }[] | null;
    if (!Array.isArray(list)) throw new HaError("unexpected response from Home Assistant");
    return list
      .filter((c) => typeof c.entity_id === "string")
      .map((c) => ({ id: c.entity_id!, name: c.name || c.entity_id! }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Events of the selected calendars between two instants. A failing calendar does not hide the others: its
   * error is reported alongside whatever loaded. Cached briefly per range.
   */
  async calendarEvents(startIso: string, endIso: string): Promise<CalendarPayload> {
    const ids = this.config.get().calendar.entities;
    if (!this.conn() || !ids.length) return { configured: false, error: null, fetchedAt: this.now(), events: [] };
    const key = `${ids.join(",")}|${startIso}|${endIso}`;
    const hit = this.calendarCache.get(key);
    if (hit && this.now() - hit.at < CALENDAR_TTL_MS) return hit.payload;

    let names = new Map<string, string>();
    try {
      names = new Map((await this.listCalendars()).map((c) => [c.id, c.name]));
    } catch {
      /* names are cosmetic; fall back to entity ids */
    }
    const q = `?start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`;
    const results = await Promise.allSettled(ids.map((id) => this.request("GET", `/api/calendars/${encodeURIComponent(id)}${q}`)));
    const events: CalendarEvent[] = [];
    const errors: string[] = [];
    results.forEach((r, i) => {
      const id = ids[i]!;
      if (r.status === "rejected") return errors.push(`${id}: ${r.reason instanceof Error ? r.reason.message : "failed"}`);
      if (!Array.isArray(r.value)) return errors.push(`${id}: unexpected response`);
      for (const raw of r.value as HaCalendarEvent[]) {
        const e = normalizeEvent(raw, id, names.get(id) ?? id);
        if (e) events.push(e);
      }
    });
    events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || Number(b.allDay) - Number(a.allDay));
    const payload: CalendarPayload = { configured: true, error: errors.length ? errors.join("; ") : null, fetchedAt: this.now(), events };
    // Do not cache total failures, so recovery shows up on the next poll.
    if (errors.length < ids.length) {
      this.calendarCache.set(key, { at: this.now(), payload });
      while (this.calendarCache.size > MAX_CALENDAR_RANGES) this.calendarCache.delete(this.calendarCache.keys().next().value as string);
    }
    return payload;
  }

  private lastCalendarSync = 0;
  /**
   * Manual sync: asks Home Assistant to refresh the selected calendars from their source (Google, CalDAV…) and
   * drops the cached events, so the next read is fresh. At most every 15 s; a calendar that cannot be refreshed
   * on demand just gets re-read.
   */
  async syncCalendars(): Promise<void> {
    const ids = this.config.get().calendar.entities;
    if (!this.conn() || !ids.length) throw new HaError("no calendars selected", 400);
    if (this.now() - this.lastCalendarSync < 15_000) return;
    this.lastCalendarSync = this.now();
    await this.request("POST", "/api/services/homeassistant/update_entity", { entity_id: ids }).catch(() => undefined);
    this.calendarCache.clear();
  }

  private async call(domain: string, service: string, data: Record<string, unknown>) {
    await this.request("POST", `/api/services/${domain}/${service}`, data);
    this.invalidate();
  }

  /** A service call for other server modules (media); callers validate what they send. */
  service(domain: string, service: string, data: Record<string, unknown>): Promise<void> {
    return this.call(domain, service, data);
  }

  /**
   * An image Home Assistant points to (entity_picture). Relative paths are fetched from HA with the token;
   * absolute URLs (e.g. a music service's CDN) are fetched without it, so the token never leaves for other hosts.
   */
  async image(src: string, maxBytes: number): Promise<{ mime: string; data: Buffer } | null> {
    const c = this.conn();
    const absolute = /^https?:\/\//i.test(src);
    if (!absolute && !c) return null;
    const url = absolute ? src : `${c!.url}${src.startsWith("/") ? "" : "/"}${src}`;
    const res = await fetch(url, {
      headers: !absolute ? { Authorization: `Bearer ${c!.token}` } : {},
      redirect: absolute ? "follow" : "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const mime = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png|webp|gif)/.test(mime)) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return data.length <= maxBytes ? { mime: mime.split(";")[0]!, data } : null;
  }

  /**
   * Runs one of the explicitly supported actions on a configured entity, validated against its current
   * capabilities. Success means Home Assistant accepted the command; the confirmed state arrives as a state change.
   */
  async action(a: HaAction): Promise<void> {
    if (!this.config.get().ha.entities.includes(a.entityId)) throw new HaError("entity is not in the configured list", 400);
    const domain = domainOf(a.entityId);
    if (a.action === "toggle") return this.toggle(a.entityId);
    const s = (await this.states()).find((x) => x.entity_id === a.entityId);
    if (!s) throw new HaError("entity is unavailable", 409);
    const e = toEntity(s);
    const id = { entity_id: a.entityId };
    switch (a.action) {
      case "turn_on":
      case "turn_off":
        if (!ON_OFF.has(domain)) throw new HaError(`${domain} cannot be turned on or off`, 400);
        return this.call(domain, a.action, id);
      case "brightness":
        if (domain !== "light" || !e.dimmable) throw new HaError("this light cannot be dimmed", 400);
        if (!Number.isInteger(a.value) || a.value < 1 || a.value > 100) throw new HaError("brightness must be 1–100", 400);
        return this.call("light", "turn_on", { ...id, brightness_pct: a.value });
      case "set_temperature": {
        if (domain !== "climate") throw new HaError("not a climate device", 400);
        const lo = e.minTemp ?? 5;
        const hi = e.maxTemp ?? 35;
        if (!Number.isFinite(a.value) || a.value < lo || a.value > hi) throw new HaError(`temperature must be ${lo}–${hi}`, 400);
        return this.call("climate", "set_temperature", { ...id, temperature: a.value });
      }
      case "hvac_mode":
        if (domain !== "climate" || !e.hvacModes?.includes(a.value)) throw new HaError("unsupported mode", 400);
        return this.call("climate", "set_hvac_mode", { ...id, hvac_mode: a.value });
    }
  }

  async toggle(entityId: string): Promise<void> {
    if (!this.config.get().ha.entities.includes(entityId)) throw new HaError("entity is not in the configured list", 400);
    if (!(SWITCHABLE_DOMAINS as readonly string[]).includes(domainOf(entityId))) throw new HaError("this entity is read-only", 400);
    if (this.switching.has(entityId)) throw new HaError("a switch on this entity is already in progress", 409);
    this.switching.add(entityId);
    try {
      const domain = domainOf(entityId);
      let service = "toggle";
      if (domain === "scene" || domain === "script") service = "turn_on";
      else if (domain === "climate" || domain === "media_player") {
        const current = (await this.states()).find((s) => s.entity_id === entityId)?.state;
        service = current && current !== "off" ? "turn_off" : "turn_on";
      }
      await this.call(domain, service, { entity_id: entityId });
    } finally {
      this.switching.delete(entityId);
    }
  }
}
