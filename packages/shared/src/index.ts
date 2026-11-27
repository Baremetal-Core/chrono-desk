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
});
export type SharedConfig = z.infer<typeof SharedConfigSchema>;
export const defaultSharedConfig = (): SharedConfig => SharedConfigSchema.parse({});

/** GET /api/weather */
export interface WeatherPayload {
  fetchedAt: number; // epoch ms of last successful upstream fetch
  stale: boolean; // true when the upstream refresh is failing
  place: { name: string; latitude: number; longitude: number };
  current: {
    temperature: number;
    apparent: number;
    humidity: number;
    code: number; // WMO
    isDay: boolean;
  };
  hourly: { time: number; temperature: number; code: number; precipProb: number; isDay: boolean }[];
  daily: { time: number; code: number; max: number; min: number; precipProb: number }[];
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

/** GET /api/system */
export interface SystemStatus {
  hostname: string;
  uptimeSec: number;
  load: [number, number, number];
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
