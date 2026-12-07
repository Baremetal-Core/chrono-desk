import { z } from "zod";

export const HA_MAX_ENTITIES = 12;
/** Icons a Home Assistant tile can use (names of Lucide icons the web app maps). */
export const HA_ICONS = ["auto", "lightbulb", "lamp", "fan", "air-vent", "snowflake", "tv", "speaker", "plug", "power", "sparkles", "thermometer", "droplets", "wind", "zap", "gauge", "user", "door", "shield"] as const;
export type HaIcon = (typeof HA_ICONS)[number];
const ent = z.string().max(120).default("");
/** Entities of one air purifier device, mapped by role (e.g. Xiaomi Home exposes each as its own entity). */
export const PurifierMapSchema = z.object({
  name: z.string().trim().max(60).default("Air purifier"),
  power: ent,
  mode: ent,
  level: ent,
  pm25: ent,
  filterLife: ent,
  filterDays: ent,
  brightness: ent,
  childLock: ent,
  buzzer: ent,
  fault: ent,
  resetFilter: ent,
});
export type PurifierMap = z.infer<typeof PurifierMapSchema>;
export const PURIFIER_ROLES = ["power", "mode", "level", "pm25", "filterLife", "filterDays", "brightness", "childLock", "buzzer", "fault", "resetFilter"] as const;
export type PurifierRole = (typeof PURIFIER_ROLES)[number];

/** Live purifier state (null = not reported / no such entity). */
export interface HaPurifier {
  name: string;
  available: boolean;
  power: boolean | null;
  mode: string | null;
  modes: string[];
  level: number | null;
  levelMin: number;
  levelMax: number;
  pm25: number | null;
  filterLife: number | null;
  filterDays: number | null;
  brightness: string | null;
  brightnessOptions: string[];
  childLock: boolean | null;
  buzzer: boolean | null;
  fault: string | null;
  canResetFilter: boolean;
}
/** A device that looks like an air purifier, with its entities mapped (GET /api/ha/purifiers). */
export interface PurifierCandidate {
  map: PurifierMap;
  pm25: number | null;
}
/** POST /api/ha/purifier/action */
export type PurifierAction =
  | { action: "power" | "childLock" | "buzzer"; value: boolean }
  | { action: "mode" | "brightness"; value: string }
  | { action: "level"; value: number }
  | { action: "resetFilter" };

export const HaCustomSchema = z.object({
  name: z.string().trim().max(40).optional(),
  icon: z.enum(HA_ICONS).optional(),
});

export const APP_IDS = ["clock", "weather", "calendar", "home", "media", "infra", "energy", "system", "settings"] as const;
export type AppIdShared = (typeof APP_IDS)[number];

const httpUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === "" || /^https?:\/\/[^\s]+$/.test(v), "must be an http(s) URL");
const MAC_RE = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i;

/** A monitored machine. Secrets (agent tokens) live in secrets.json, keyed by device id. */
export const InfraDeviceSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,32}$/),
  name: z.string().trim().min(1).max(40),
  /** Short description shown under the name, e.g. "Raspberry Pi 5", "Storage server". */
  note: z.string().trim().max(40).default(""),
  kind: z.enum(["pi", "board", "server", "workstation"]).default("server"),
  /** Hostname or IP used for the TCP reachability check. */
  host: z.string().trim().max(253).default(""),
  tcpPort: z.number().int().min(1).max(65535).nullable().default(22),
  /** Optional HTTP health URL (any response < 500 counts as up). */
  healthUrl: httpUrl.default(""),
  metrics: z
    .object({
      /** push: the agent (Docker) connects to Chrono Desk and reports; nothing has to reach the machine. The removed
       * pull-mode agent ("agent") migrates to push: the machine only needs a token and the container. */
      provider: z.preprocess((v) => (v === "agent" ? "push" : v), z.enum(["none", "push", "prometheus", "ha"]).default("none")),
      /** node_exporter URL. */
      url: httpUrl.default(""),
      /** Home Assistant sensors (provider "ha"). */
      cpuEntity: z.string().max(80).default(""),
      memEntity: z.string().max(80).default(""),
      tempEntity: z.string().max(80).default(""),
    })
    .default({}),
  /** HA switch/binary_sensor that confirms power (off = powered off, not just unreachable). */
  powerEntity: z.string().max(80).default(""),
  wol: z
    .object({
      mac: z.string().trim().refine((v) => v === "" || MAC_RE.test(v), "MAC like aa:bb:cc:dd:ee:ff").default(""),
      broadcast: z.string().trim().max(45).default("255.255.255.255"),
      port: z.number().int().min(1).max(65535).default(9),
    })
    .default({}),
  managementUrl: httpUrl.default(""),
});
export type InfraDeviceConfig = z.infer<typeof InfraDeviceSchema>;

export const InfraConfigSchema = z.object({
  /** Show the Chrono Desk host itself (metrics from this server). */
  showHost: z.boolean().default(true),
  devices: z.array(InfraDeviceSchema).max(12).default([]),
});

const TierSchema = z.object({ upTo: z.number().positive().nullable(), price: z.number().min(0) });
export const EnergyConfigSchema = z.object({
  /** Show the Energy app and dashboard energy tiles (off by default; the data comes from Home Assistant sensors). */
  enabled: z.boolean().default(false),
  /** Instantaneous power sensor (W or kW). */
  powerEntity: z.string().max(80).default(""),
  /** Energy sensor (kWh/Wh), ideally state_class total_increasing, for today / month / history. */
  energyEntity: z.string().max(80).default(""),
  /** Sensors that already report today's / this month's consumption (e.g. Hunonic meters); they take precedence. */
  todayEntity: z.string().max(80).default(""),
  monthEntity: z.string().max(80).default(""),
  lastMonthEntity: z.string().max(80).default(""),
  /** Air conditioner consumption sensors (kWh today / this month). */
  acTodayEntity: z.string().max(80).default(""),
  acMonthEntity: z.string().max(80).default(""),
  currency: z.string().regex(/^[A-Z]{3}$/).default("VND"),
  /** flat: one price per kWh; tiered: monthly blocks (e.g. EVN residential). Prices exclude VAT. */
  tariff: z.enum(["none", "flat", "tiered"]).default("none"),
  flatPrice: z.number().min(0).default(0),
  tiers: z.array(TierSchema).max(10).default([]),
  vatPercent: z.number().min(0).max(100).default(0),
});
export type EnergyConfig = z.infer<typeof EnergyConfigSchema>;

/** Shared (server-side) configuration. Never contains secrets. */
export const SharedConfigSchema = z.object({
  language: z.enum(["vi", "en"]).default("vi"),
  timezone: z.string().default("Asia/Ho_Chi_Minh"),
  weather: z
    .object({
      name: z.string().default("Hồ Chí Minh"),
      latitude: z.number().min(-90).max(90).default(10.8231),
      longitude: z.number().min(-180).max(180).default(106.6297),
    })
    .default({}),
  ha: z
    .object({
      url: z.string().default(""),
      entities: z.array(z.string()).max(HA_MAX_ENTITIES).default([]),
      /** Per-entity display overrides chosen in Chrono Desk (Home Assistant itself is not changed). */
      custom: z.record(HaCustomSchema).default({}),
      /** Air purifier assembled from one Home Assistant device's entities (does not count against `entities`). */
      purifier: PurifierMapSchema.nullable().default(null),
    })
    .default({}),
  // Apps added in later versions are appended to orders saved by older ones.
  appOrder: z
    .array(z.enum(APP_IDS))
    .default([...APP_IDS])
    .transform((o) => [...new Set(o), ...APP_IDS.filter((id) => !o.includes(id))]),
  infra: InfraConfigSchema.default({}),
  energy: EnergyConfigSchema.default({}),
  /** Default dashboard layout for all displays (a display may use its own). */
  dashboard: z.lazy(() => DashboardLayoutSchema).default({}),
  media: z
    .object({
      /** Home Assistant media_player entities used as sources (Spotify, Cast, TVs…). */
      haEntities: z.array(z.string().regex(/^media_player\.[a-z0-9_]+$/)).max(8).default([]),
      /** Accept now-playing from paired Android companions. */
      companion: z.boolean().default(true),
    })
    .default({}),
  showLunar: z.boolean().default(true),
  showHolidays: z.boolean().default(true),
  /** Home Assistant calendar entities shown as upcoming events (optional; needs Home Assistant). */
  calendar: z
    .object({
      entities: z.array(z.string().regex(/^calendar\.[a-z0-9_]+$/)).max(10).default([]),
    })
    .default({}),
});
export type SharedConfig = z.infer<typeof SharedConfigSchema>;
export const defaultSharedConfig = (): SharedConfig => SharedConfigSchema.parse({});

/** Dashboard widget types; each maps to an entry in the web widget registry. */
export const WIDGET_TYPES = ["clock", "weather", "now-playing", "infrastructure", "home-assistant", "energy"] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

export const DashboardWidgetSchema = z.object({
  id: z.string().min(1),
  type: z.enum(WIDGET_TYPES),
  width: z.number().int().min(1).max(12),
  options: z.record(z.unknown()).default({}),
});
export type DashboardWidget = z.infer<typeof DashboardWidgetSchema>;

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidget[] = [
  { id: "primary-clock", type: "clock", width: 7, options: {} },
  { id: "local-weather", type: "weather", width: 5, options: {} },
  { id: "media", type: "now-playing", width: 5, options: {} },
  { id: "servers", type: "infrastructure", width: 7, options: {} },
  { id: "smart-home", type: "home-assistant", width: 12, options: {} },
];

export const DashboardLayoutSchema = z.object({
  columns: z.literal(12).default(12),
  theme: z.enum(["midnight"]).default("midnight"),
  widgets: z.array(DashboardWidgetSchema).default(DEFAULT_DASHBOARD_WIDGETS),
});
export type DashboardLayout = z.infer<typeof DashboardLayoutSchema>;

/** GET /api/weather */
export interface WeatherPayload {
  fetchedAt: number; // epoch ms of last successful upstream fetch
  stale: boolean; // true when the upstream refresh is failing
  place: { name: string; latitude: number; longitude: number };
  // Fields marked optional were added later: payloads cached by older versions lack them. null = not reported.
  current: {
    temperature: number;
    apparent: number;
    humidity: number;
    code: number; // WMO
    isDay: boolean;
    windSpeed?: number | null; // km/h
    windDirection?: number | null; // degrees, direction the wind comes from
    windGusts?: number | null; // km/h
    uvIndex?: number | null;
  };
  hourly: { time: number; temperature: number; code: number; precipProb: number; isDay: boolean }[];
  daily: {
    time: number;
    code: number;
    max: number;
    min: number;
    precipProb: number;
    sunrise?: number | null; // epoch ms
    sunset?: number | null;
    uvMax?: number | null;
    windMax?: number | null; // km/h
  }[];
  air: { usAqi: number | null; pm25: number | null; fetchedAt: number } | null;
}

/** GET /api/geocode?q= */
export interface GeocodeResult {
  name: string;
  admin: string;
  country: string;
  latitude: number;
  longitude: number;
  population: number | null;
}

/** GET /api/ha. Optional fields are only present for domains that have them; null = not reported. */
export interface HaEntity {
  id: string;
  name: string;
  domain: string;
  state: string; // "on" | "off" | "unavailable" | ... raw HA state
  icon?: HaIcon | null; // Chrono Desk override
  unit?: string | null; // sensors: "°C", "W", "kWh", "µg/m³"…
  deviceClass?: string | null; // sensors: "power", "energy", "pm25", "temperature"…
  /** Lights: brightness 0–100 while on; `dimmable` when brightness can be set. */
  brightness?: number | null;
  dimmable?: boolean;
  /** Climate. */
  currentTemp?: number | null;
  targetTemp?: number | null;
  minTemp?: number | null;
  maxTemp?: number | null;
  tempStep?: number | null;
  hvacModes?: string[];
  lastChanged?: number | null; // epoch ms
}
export interface HaStatus {
  configured: boolean;
  tokenSet: boolean; // the token itself is never exposed
  error: string | null;
  /** "live" while the WebSocket subscription is up; "polling" when falling back to REST. */
  mode?: "live" | "polling";
  entities: HaEntity[];
  purifier?: HaPurifier | null;
}
/** PUT /api/ha/config — omit token to keep the existing one */
export interface HaConfigBody {
  url: string;
  token?: string;
  entities: string[];
  custom?: Record<string, z.infer<typeof HaCustomSchema>>;
}
/** POST /api/ha/action */
export type HaAction =
  | { entityId: string; action: "toggle" | "turn_on" | "turn_off" }
  | { entityId: string; action: "brightness"; value: number }
  | { entityId: string; action: "set_temperature"; value: number }
  | { entityId: string; action: "hvac_mode"; value: string };

/** Paired display permissions: control = use devices; admin = also settings, pairing and revoking. */
export type Role = "control" | "admin";
export interface PairedDevice {
  id: string;
  name: string;
  role: Role;
  createdAt: number;
  lastSeen: number;
}
/** GET /api/auth/me */
export interface AuthMe {
  device: PairedDevice | null;
}
/** POST /api/auth/codes (admin) */
export interface PairingCode {
  code: string;
  role: Role;
  expiresAt: number;
}

/** One event. `start`/`end` are "YYYY-MM-DD" for all-day events (end exclusive), ISO date-times otherwise. */
export interface CalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  location: string | null;
}
/** GET /api/calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD */
export interface CalendarPayload {
  /** False when Home Assistant or the calendar selection is not set up. */
  configured: boolean;
  /** Set when some or all calendars failed; `events` then holds whatever loaded. */
  error: string | null;
  fetchedAt: number;
  events: CalendarEvent[];
}
/** GET /api/calendar/list */
export interface CalendarInfo {
  id: string;
  name: string;
}

/** GET /api/system */
export interface SystemStatus {
  hostname: string;
  uptimeSec: number;
  load: [number, number, number];
  /** CPU utilisation 0–100 since the previous request; null when unknown. */
  cpuPercent: number | null;
  cpuTempC: number | null;
  memTotal: number;
  memUsed: number;
  diskTotal: number | null;
  diskUsed: number | null;
  /** Swap in bytes (0 total: no swap); null when unknown. */
  swapTotal?: number | null;
  swapUsed?: number | null;
  nodeVersion: string;
  appVersion: string;
}

export type DeviceStatus = "online" | "degraded" | "sleeping" | "offline" | "unreachable" | "unknown";
/** Used and total bytes. */
export interface ByteUse {
  used: number;
  total: number;
}

/** Live view of a monitored machine. Metrics are null when the provider does not report them (never 0). */
export interface InfraDeviceState {
  id: string;
  name: string;
  note: string | null;
  kind: InfraDeviceConfig["kind"];
  status: DeviceStatus;
  /** Why the status is what it is, e.g. "tcp 22 refused", "agent silent for 3 min". */
  reason: string | null;
  cpu: number | null;
  mem: number | null;
  swap: number | null;
  disk: number | null;
  tempC: number | null;
  load: number | null;
  uptimeSec: number | null;
  netRxBps: number | null;
  netTxBps: number | null;
  /** Absolute memory, swap and disk use, when the provider reports bytes (older agents send only percentages). */
  bytes?: { mem: ByteUse | null; swap: ByteUse | null; disk: ByteUse | null };
  /** Laptop battery (agent 5+), null without one. */
  battery?: { pct: number; charging: boolean; onAc: boolean } | null;
  /** Operating system the agent reports from. */
  os?: "linux" | "macos" | null;
  /** Last time any check succeeded / metrics were read. */
  lastSeen: number | null;
  checkedAt: number | null;
  /** A Wake-on-LAN packet was sent; the UI shows "waking" until this time or until the device is up. */
  wakingUntil: number | null;
  actions: { wake: boolean; managementUrl: string | null };
}
/** GET /api/infra */
export interface InfraPayload {
  devices: InfraDeviceState[];
}
/** GET /api/infra/:id/history?hours= — samples every 30 s, downsampled to ≤ 240 points. */
export interface InfraHistory {
  id: string;
  points: { t: number; cpu: number | null; mem: number | null; tempC: number | null; rx: number | null; tx: number | null }[];
}

/** GET /api/energy. Measured values come from sensors; cost is always an estimate. */
export interface EnergyPayload {
  configured: boolean;
  error: string | null;
  powerW: number | null;
  todayKwh: number | null;
  monthKwh: number | null;
  /** Daily consumption for the last 31 days (oldest first), from Home Assistant statistics. */
  daily: { day: string; kwh: number }[];
  currency: string;
  /** Estimated cost; null when no tariff is set. */
  todayCost: number | null;
  monthCost: number | null;
  /** Optional sensors (older servers omit them). */
  lastMonthKwh?: number | null;
  lastMonthCost?: number | null;
  /** Last month up to the same day and time of day (for a fair "vs last month"); null when days are missing. */
  lastMonthToDateKwh?: number | null;
  /** Some of last month's days were missing and filled from its total (exact in sum, approximate per day). */
  lastMonthToDateEstimated?: boolean;
  acTodayKwh?: number | null;
  acMonthKwh?: number | null;
  /** Daily house and AC consumption sampled by the server from the sensors above (oldest first). */
  history?: { day: string; totalKwh: number | null; acKwh: number | null }[];
  /** The same split per hour (last 48, key "YYYY-MM-DDTHH") and per month (last 12, key "YYYY-MM"). */
  hourly?: { key: string; totalKwh: number | null; acKwh: number | null }[];
  monthly?: { key: string; totalKwh: number | null; acKwh: number | null }[];
  fetchedAt: number;
}

export interface MediaCapabilities {
  play: boolean;
  pause: boolean;
  next: boolean;
  previous: boolean;
  seek: boolean;
  volume: boolean;
}
/** One media source as reported by its provider. Times are epoch ms; null = not reported. */
export interface MediaState {
  /** Stable id, e.g. "ha:media_player.spotify" or "android:<device>:<package>". */
  id: string;
  provider: "home-assistant" | "android";
  /** App or device name ("Spotify", "YouTube Music", "Living room TV"). */
  source: string;
  status: "playing" | "paused" | "idle" | "off";
  title: string | null;
  artist: string | null;
  album: string | null;
  /** Server-proxied artwork URL (same origin), changes when the track changes. */
  artUrl: string | null;
  durationSec: number | null;
  /** Position at `positionAt`; displays extrapolate while playing. */
  positionSec: number | null;
  positionAt: number | null;
  volume: number | null; // 0..1
  capabilities: MediaCapabilities;
  updatedAt: number;
}
/** GET /api/media (also pushed as SSE "media"). */
export interface MediaPayload {
  /** The source to show: playing beats paused, then the most recent change. */
  active: MediaState | null;
  sources: MediaState[];
}
/** POST /api/media/command */
export type MediaCommand =
  | { sourceId: string; action: "play" | "pause" | "toggle" | "next" | "previous" }
  | { sourceId: string; action: "seek"; value: number }
  | { sourceId: string; action: "volume"; value: number };

/** GET /api/health */
export interface Health {
  ok: true;
  version: string;
  time: number;
}

/** GET /api/quote — English quote of the day (null until one could be fetched). `today` false = an older cached one. */
export interface QuotePayload {
  en: { text: string; author: string; today: boolean } | null;
  credit: { name: string; url: string };
}
