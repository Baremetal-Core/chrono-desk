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

const KEEP_DAYS = 62;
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
      const round = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
      return { day: r.day, totalKwh: round(total), acKwh: round(ac) };
    });
}

export class EnergyHistory {
  private records: DayRecord[] = [];
  private readonly file: string;
  private loaded = false;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "energy-history.json");
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const raw = await readJson(this.file);
    if (Array.isArray(raw)) this.records = raw.filter((r): r is DayRecord => !!r && typeof r === "object" && typeof (r as DayRecord).day === "string");
  }

  /** Keep the latest readings of `day` (null readings never erase a known value of the same day). */
  async record(day: string, at: number, r: Readings): Promise<void> {
    await this.load();
    const old = this.records.find((x) => x.day === day) ?? { day, at, ...EMPTY };
    const merged: DayRecord = { day, at, today: r.today ?? old.today, month: r.month ?? old.month, acToday: r.acToday ?? old.acToday, acMonth: r.acMonth ?? old.acMonth };
    this.records = [...this.records.filter((x) => x.day !== day), merged].sort((a, b) => a.day.localeCompare(b.day)).slice(-KEEP_DAYS);
    await writeAtomic(this.file, JSON.stringify(this.records));
  }

  async daily(days = 31): Promise<DailyEnergy[]> {
    await this.load();
    return deriveDaily(this.records).slice(-days);
  }
}
