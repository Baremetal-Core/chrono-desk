import path from "node:path";
import type { WeatherPayload } from "@chrono-desk/shared";
import { readJson, writeAtomic } from "./config.js";

const MIN = 60_000;
export const REFRESH_MS = 15 * MIN;
export const STALE_AFTER_MS = 30 * MIN;
export const AIR_MAX_AGE_MS = 3 * 60 * MIN;
export const BACKOFF_START_MS = MIN;

export type Place = WeatherPayload["place"];
type Air = NonNullable<WeatherPayload["air"]>;
type Logger = { warn: (o: unknown, m?: string) => void; info: (o: unknown, m?: string) => void };

interface CacheFile {
  payload: Omit<WeatherPayload, "stale">;
}

const nums = (v: unknown): number[] => (Array.isArray(v) ? (v as number[]) : []);
/** A reported number, or null when missing (never a made-up 0). */
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const at = (v: unknown, i: number) => (Array.isArray(v) ? num(v[i]) : null);
const ms = (v: number | null) => (v == null ? null : v * 1000);

export function buildForecastUrl(p: Place): string {
  return (
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${p.latitude}&longitude=${p.longitude}` +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,is_day," +
    "wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index" +
    "&hourly=temperature_2m,precipitation_probability,weather_code,is_day" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max," +
    "sunrise,sunset,uv_index_max,wind_speed_10m_max" +
    "&timezone=auto&timeformat=unixtime&forecast_days=7&forecast_hours=24"
  );
}

export function buildAirUrl(p: Place): string {
  return (
    "https://air-quality-api.open-meteo.com/v1/air-quality" +
    `?latitude=${p.latitude}&longitude=${p.longitude}&current=us_aqi,pm2_5&timezone=auto`
  );
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

export function parseForecast(j: any, place: Place, fetchedAt: number): Omit<WeatherPayload, "stale" | "air"> {
  const c = j?.current;
  if (!c || typeof c.temperature_2m !== "number") throw new Error("unexpected forecast response");
  const h = j.hourly ?? {};
  const d = j.daily ?? {};
  const ht = nums(h.time);
  const dt = nums(d.time);
  return {
    fetchedAt,
    place,
    current: {
      temperature: c.temperature_2m,
      apparent: c.apparent_temperature ?? c.temperature_2m,
      humidity: c.relative_humidity_2m ?? 0,
      code: c.weather_code ?? 0,
      isDay: c.is_day === 1,
      windSpeed: num(c.wind_speed_10m),
      windDirection: num(c.wind_direction_10m),
      windGusts: num(c.wind_gusts_10m),
      uvIndex: num(c.uv_index),
    },
    hourly: ht.map((t, i) => ({
      time: t * 1000,
      temperature: nums(h.temperature_2m)[i] ?? 0,
      code: nums(h.weather_code)[i] ?? 0,
      precipProb: nums(h.precipitation_probability)[i] ?? 0,
      isDay: nums(h.is_day)[i] === 1,
    })),
    daily: dt.map((t, i) => ({
      time: t * 1000,
      code: nums(d.weather_code)[i] ?? 0,
      max: nums(d.temperature_2m_max)[i] ?? 0,
      min: nums(d.temperature_2m_min)[i] ?? 0,
      precipProb: nums(d.precipitation_probability_max)[i] ?? 0,
      sunrise: ms(at(d.sunrise, i)),
      sunset: ms(at(d.sunset, i)),
      uvMax: at(d.uv_index_max, i),
      windMax: at(d.wind_speed_10m_max, i),
    })),
  };
}

/** One full fetch (forecast + air quality) for a place. Air quality failures fall back to `prevAir`. */
async function fetchPlace(place: Place, now: () => number, log: Logger, prevAir: Air | null): Promise<Omit<WeatherPayload, "stale">> {
  const fetchedAt = now();
  const base = parseForecast(await getJson(buildForecastUrl(place)), place, fetchedAt);
  let air: Air | null = null;
  try {
    const a = (await getJson(buildAirUrl(place)))?.current;
    if (a && (typeof a.us_aqi === "number" || typeof a.pm2_5 === "number")) {
      air = { usAqi: a.us_aqi ?? null, pm25: a.pm2_5 ?? null, fetchedAt: now() };
    }
  } catch (err) {
    log.warn({ err: String(err) }, "air quality fetch failed");
    air = prevAir;
  }
  return { ...base, air };
}

const MAX_EXTRA_PLACES = 8;
const samePlace = (a: Place, b: Place) => a.latitude === b.latitude && a.longitude === b.longitude;

export class WeatherService {
  private cache: Omit<WeatherPayload, "stale"> | null = null;
  private lastAttemptFailed = false;
  private backoff = BACKOFF_START_MS;
  private timer: NodeJS.Timeout | null = null;
  private inflight: Promise<boolean> | null = null;
  private stopped = true;
  /** Other places requested by individual displays (per-device override): small in-memory cache. */
  private readonly extras = new Map<string, { data: Omit<WeatherPayload, "stale">; failed: boolean; inflight: Promise<void> | null }>();

  constructor(
    private readonly dataDir: string,
    private readonly getPlace: () => Place,
    private readonly log: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  private get file() {
    return path.join(this.dataDir, "weather-cache.json");
  }

  async loadCache(): Promise<void> {
    const raw = (await readJson(this.file)) as CacheFile | undefined;
    if (raw?.payload?.current && raw.payload.place) this.cache = raw.payload;
  }

  /** Cached payload for the configured place, or null when none usable. */
  snapshot(): WeatherPayload | null {
    const place = this.getPlace();
    if (!this.cache || !samePlace(this.cache.place, place)) return null;
    const stale = this.lastAttemptFailed || this.now() - this.cache.fetchedAt > STALE_AFTER_MS;
    let air = this.cache.air;
    if (air && this.now() - air.fetchedAt > AIR_MAX_AGE_MS) air = null;
    return { ...this.cache, place, stale, air };
  }

  /** Returns a payload, trying one fetch if nothing usable is cached. */
  async get(): Promise<WeatherPayload | null> {
    const snap = this.snapshot();
    if (snap) return snap;
    await this.refresh();
    return this.snapshot();
  }

  /** Weather for any place; the configured place uses the main cache, others a short-lived one. */
  async getFor(place: Place): Promise<WeatherPayload | null> {
    if (samePlace(place, this.getPlace())) return this.get();
    const key = `${place.latitude.toFixed(3)},${place.longitude.toFixed(3)}`;
    let e = this.extras.get(key);
    const fresh = () => !!e && this.now() - e.data.fetchedAt < REFRESH_MS;
    if (!fresh()) {
      const prev = e;
      const entry = prev ?? { data: null as never, failed: false, inflight: null as Promise<void> | null };
      entry.inflight ??= fetchPlace(place, this.now, this.log, prev?.data.air ?? null)
        .then((data) => {
          entry.data = data;
          entry.failed = false;
          this.extras.delete(key);
          this.extras.set(key, entry); // most recently used last
          while (this.extras.size > MAX_EXTRA_PLACES) this.extras.delete(this.extras.keys().next().value as string);
        })
        .catch((err) => {
          entry.failed = true;
          this.log.warn({ err: String(err) }, "weather fetch failed (extra place)");
        })
        .finally(() => {
          entry.inflight = null;
        });
      await entry.inflight;
      e = this.extras.get(key);
    }
    if (!e?.data) return null;
    let air = e.data.air;
    if (air && this.now() - air.fetchedAt > AIR_MAX_AGE_MS) air = null;
    const stale = e.failed || this.now() - e.data.fetchedAt > STALE_AFTER_MS;
    return { ...e.data, place, stale, air };
  }

  refresh(): Promise<boolean> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doRefresh(): Promise<boolean> {
    const place = { ...this.getPlace() };
    try {
      const prevAir = this.cache && samePlace(this.cache.place, place) ? this.cache.air : null;
      const fresh = await fetchPlace(place, this.now, this.log, prevAir);
      if (!samePlace(place, this.getPlace())) return this.doRefresh(); // location changed mid-flight
      this.cache = fresh;
      this.lastAttemptFailed = false;
      this.backoff = BACKOFF_START_MS;
      await writeAtomic(this.file, JSON.stringify({ payload: this.cache })).catch((err) =>
        this.log.warn({ err: String(err) }, "weather cache write failed"),
      );
      return true;
    } catch (err) {
      this.lastAttemptFailed = true;
      this.log.warn({ err: String(err) }, "weather fetch failed");
      return false;
    }
  }

  private schedule(): void {
    if (this.stopped) return;
    const delay = this.lastAttemptFailed ? this.backoff : REFRESH_MS;
    if (this.lastAttemptFailed) this.backoff = Math.min(this.backoff * 2, REFRESH_MS);
    this.timer = setTimeout(() => void this.tick(), delay);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    await this.refresh();
    this.schedule();
  }

  start(): void {
    this.stopped = false;
    void this.tick();
  }

  /** Call after the configured location changes. */
  async onPlaceChanged(): Promise<void> {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.backoff = BACKOFF_START_MS;
    await this.tick();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }
}
