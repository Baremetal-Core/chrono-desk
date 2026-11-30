import { z } from "zod";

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
      entities: z.array(z.string()).max(6).default([]),
    })
    .default({}),
  appOrder: z
    .array(z.enum(["clock", "weather", "calendar", "home", "system", "settings"]))
    .default(["clock", "weather", "calendar", "home", "system", "settings"]),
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
export const WIDGET_TYPES = ["clock", "weather", "now-playing", "infrastructure", "home-assistant"] as const;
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

/** GET /api/ha */
export interface HaEntity {
  id: string;
  name: string;
  domain: string;
  state: string; // "on" | "off" | "unavailable" | ... raw HA state
}
export interface HaStatus {
  configured: boolean;
  tokenSet: boolean; // the token itself is never exposed
  error: string | null;
  entities: HaEntity[];
}
/** PUT /api/ha/config — omit token to keep the existing one */
export interface HaConfigBody {
  url: string;
  token?: string;
  entities: string[];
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
  nodeVersion: string;
  appVersion: string;
}

/** GET /api/health */
export interface Health {
  ok: true;
  version: string;
  time: number;
}
