import path from "node:path";
import { readJson, writeAtomic } from "./config.js";

/**
 * Locally sampled energy history. Many meters (e.g. Hunonic in Home Assistant) expose only "today" and "this month"
 * totals without long-term statistics, so the server samples them every few minutes and keeps the last reading of
 * each local day. Daily figures are then derived:
 *  - house: the change in the month total since the previous day (the first day of a month is the month total
 *    itself); falls back to the "today" sensor when no month reading is available;
 *  - air conditioner: its "today" sensor, or the change in its month total.
 */

export interface Readings {
  today: number | null;
  month: number | null;
  acToday: number | null;
  acMonth: number | null;
}
export interface DayRecord extends Readings {
  day: string; // YYYY-MM-DD, local
  at: number; // time of the last sample
}
export interface DailyEnergy {
  day: string;
  totalKwh: number | null;
  acKwh: number | null;
}
/** Last readings of a local hour ("YYYY-MM-DDTHH"). */
export interface HourRecord {
  hour: string;
  month: number | null;
  acToday: number | null;
}
export interface PeriodEnergy {
  key: string; // "YYYY-MM-DDTHH" (hour) or "YYYY-MM" (month)
  totalKwh: number | null;
  acKwh: number | null;
}

const prevHour = (h: string) => new Date(Date.parse(`${h}:00:00Z`) - 3_600_000).toISOString().slice(0, 13);
const r2 = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);

/**
 * Hourly figures from the last readings of consecutive hours: house = change of the month total (the first hour of a
 * month is the total itself), AC = change of its today total (the first hour of a day is the total itself).
 */
export function deriveHourly(records: HourRecord[]): PeriodEnergy[] {
  const by = new Map(records.map((r) => [r.hour, r]));
  const delta = (cur: number | null, prev: number | null | undefined, restart: boolean) => {
    if (cur == null) return null;
    if (restart) return cur;
    if (prev == null) return null;
    const d = cur - prev;
    return d >= 0 ? d : null;
  };
  return [...records]
    .sort((a, b) => a.hour.localeCompare(b.hour))
    .map((r) => {
      const p = by.get(prevHour(r.hour));
      return {
        key: r.hour,
        totalKwh: r2(delta(r.month, p?.month, r.hour.endsWith("-01T00"))),
        acKwh: r2(delta(r.acToday, p?.acToday, r.hour.endsWith("T00"))),
      };
    });
}

/** Monthly sums of the daily figures (a month with no house figure at all stays null). */
export function monthlyFromDaily(days: DailyEnergy[]): PeriodEnergy[] {
  const by = new Map<string, { total: number | null; ac: number | null }>();
  for (const d of days) {
    const k = d.day.slice(0, 7);
    const m = by.get(k) ?? { total: null, ac: null };
    if (d.totalKwh != null) m.total = (m.total ?? 0) + d.totalKwh;
    if (d.acKwh != null) m.ac = (m.ac ?? 0) + d.acKwh;
    by.set(k, m);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, m]) => ({ key, totalKwh: r2(m.total), acKwh: r2(m.ac) }));
}

const KEEP_DAYS = 400; // a year and a bit, for the monthly view
const KEEP_HOURS = 72;
const EMPTY: Readings = { today: null, month: null, acToday: null, acMonth: null };

const prevDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Change of a month total between the end of the previous day and the end of `day`; null on gaps or resets. */
function monthDelta(cur: number | null, prev: DayRecord | undefined, day: string, prevValue: (r: DayRecord) => number | null): number | null {
  if (cur == null) return null;
  if (day.endsWith("-01")) return cur; // the month total restarts today
  const p = prev ? prevValue(prev) : null;
  if (p == null || !prev || prev.day.slice(0, 7) !== day.slice(0, 7)) return null;
  const d = cur - p;
  return d >= 0 ? d : null; // a negative change means the meter was reset: no reliable figure for the day
}

export function deriveDaily(records: DayRecord[]): DailyEnergy[] {
  const byDay = new Map(records.map((r) => [r.day, r]));
  return [...records]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((r) => {
      const prev = byDay.get(prevDay(r.day));
      const total = monthDelta(r.month, prev, r.day, (x) => x.month) ?? r.today;
      const ac = r.acToday ?? monthDelta(r.acMonth, prev, r.day, (x) => x.acMonth);
      return { day: r.day, totalKwh: r2(total), acKwh: r2(ac) };
    });
}

export class EnergyHistory {
  private records: DayRecord[] = [];
  private hours: HourRecord[] = [];
  private readonly file: string;
  private loaded = false;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "energy-history.json");
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const raw = await readJson(this.file);
    // Older files are a plain array of days; newer ones also keep the last hours.
    const days = Array.isArray(raw) ? raw : (raw as { days?: unknown })?.days;
    const hours = Array.isArray(raw) ? [] : (raw as { hours?: unknown })?.hours;
    if (Array.isArray(days)) this.records = days.filter((r): r is DayRecord => !!r && typeof r === "object" && typeof (r as DayRecord).day === "string");
    if (Array.isArray(hours)) this.hours = hours.filter((r): r is HourRecord => !!r && typeof r === "object" && typeof (r as HourRecord).hour === "string");
  }

  /** Keep the latest readings of `day` (null readings never erase a known value of the same day). */
  async record(day: string, at: number, r: Readings, hour?: string): Promise<void> {
    await this.load();
    const old = this.records.find((x) => x.day === day) ?? { day, at, ...EMPTY };
    const merged: DayRecord = { day, at, today: r.today ?? old.today, month: r.month ?? old.month, acToday: r.acToday ?? old.acToday, acMonth: r.acMonth ?? old.acMonth };
    this.records = [...this.records.filter((x) => x.day !== day), merged].sort((a, b) => a.day.localeCompare(b.day)).slice(-KEEP_DAYS);
    if (hour) {
      const oh = this.hours.find((x) => x.hour === hour);
      const h: HourRecord = { hour, month: r.month ?? oh?.month ?? null, acToday: r.acToday ?? oh?.acToday ?? null };
      this.hours = [...this.hours.filter((x) => x.hour !== hour), h].sort((a, b) => a.hour.localeCompare(b.hour)).slice(-KEEP_HOURS);
    }
    await writeAtomic(this.file, JSON.stringify({ days: this.records, hours: this.hours }));
  }

  async hourly(n = 48): Promise<PeriodEnergy[]> {
    await this.load();
    return deriveHourly(this.hours).slice(-n);
  }

  async monthly(n = 12): Promise<PeriodEnergy[]> {
    await this.load();
    return monthlyFromDaily(deriveDaily(this.records)).slice(-n);
  }

  async daily(days = 31): Promise<DailyEnergy[]> {
    await this.load();
    return deriveDaily(this.records).slice(-days);
  }
}
