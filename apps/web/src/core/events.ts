import type { CalendarEvent } from "@chrono-desk/shared";
import { addDays, compareYMD, type YMD } from "./calendarPlan";
import { holidayOn, tetDay, type Holiday } from "./holidays";
import { fromSolar } from "./lunar";
import { partsIn } from "./time";

const parseDay = (s: string): YMD => {
  const [year, month, day] = s.split("-").map(Number);
  return { year: year!, month: month!, day: day! };
};

export const ymdKey = (d: YMD) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

const dayIn = (ms: number, tz: string): YMD => {
  const p = partsIn(ms, tz);
  return { year: p.year, month: p.month, day: p.day };
};

/** Offset of `tz` from UTC at instant `ms`, in ms. */
function offsetAt(ms: number, tz: string): number {
  const p = partsIn(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - (ms - (ms % 1000));
}

/** Instant of local midnight of `d` in `tz`. */
export function midnightIn(d: YMD, tz: string): number {
  const guess = Date.UTC(d.year, d.month - 1, d.day);
  return guess - offsetAt(guess - offsetAt(guess, tz), tz);
}

/** Start and (exclusive) end instants. All-day events span local midnights of the display's time zone. */
export function eventSpan(e: CalendarEvent, tz: string): { start: number; end: number } {
  if (e.allDay) {
    const start = midnightIn(parseDay(e.start), tz);
    const endDay = parseDay(e.end);
    const end = compareYMD(endDay, parseDay(e.start)) > 0 ? midnightIn(endDay, tz) : midnightIn(addDays(parseDay(e.start), 1), tz);
    return { start, end };
  }
  const start = Date.parse(e.start);
  return { start, end: Math.max(start, Date.parse(e.end)) };
}

/** Calendar days (in `tz`) an event touches, capped at 31. */
export function eventDays(e: CalendarEvent, tz: string): YMD[] {
  const { start, end } = eventSpan(e, tz);
  const first = e.allDay ? parseDay(e.start) : dayIn(start, tz);
  // A timed event ending exactly at midnight does not touch the next day.
  const last = e.allDay ? addDays(first, Math.max(0, Math.round((end - start) / 86_400_000) - 1)) : dayIn(Math.max(start, end - 1), tz);
  const out: YMD[] = [];
  for (let d = first; compareYMD(d, last) <= 0 && out.length < 31; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Events grouped by day key ("YYYY-MM-DD"), in start order. */
export function eventsByDay(events: CalendarEvent[], tz: string): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    for (const d of eventDays(e, tz)) {
      const k = ymdKey(d);
      const list = map.get(k);
      if (list) list.push(e);
      else map.set(k, [e]);
    }
  }
  return map;
}

/** Events not yet over, soonest first (all-day before timed on the same start). */
export function upcoming(events: CalendarEvent[], now: number, tz: string, limit = 5): CalendarEvent[] {
  return events
    .map((e) => ({ e, ...eventSpan(e, tz) }))
    .filter((x) => x.end > now)
    .sort((a, b) => a.start - b.start || Number(b.e.allDay) - Number(a.e.allDay))
    .slice(0, limit)
    .map((x) => x.e);
}

export type When =
  | { kind: "now"; until: number | null }
  | { kind: "day"; offset: number; day: YMD; time: number | null };

/** How far away an event is: happening now, or the day offset from today plus its start time. */
export function whenOf(e: CalendarEvent, now: number, tz: string): When {
  const { start, end } = eventSpan(e, tz);
  if (start <= now && now < end) return { kind: "now", until: e.allDay ? null : end };
  const today = dayIn(now, tz);
  const day = e.allDay ? parseDay(e.start) : dayIn(start, tz);
  const offset = Math.round((Date.UTC(day.year, day.month - 1, day.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000);
  return { kind: "day", offset, day, time: e.allDay ? null : start };
}

export interface NextHoliday {
  date: YMD;
  inDays: number;
  /** A named holiday, or null for Tết itself (lunar 1/1). */
  holiday: Holiday | null;
}

/** First holiday (or Tết) after `from` within `maxDays`, excluding `from` itself (shown elsewhere). */
export function nextHoliday(from: YMD, maxDays = 60): NextHoliday | null {
  for (let i = 1; i <= maxDays; i++) {
    const d = addDays(from, i);
    const l = fromSolar(d.day, d.month, d.year);
    const h = holidayOn(d.day, d.month, l);
    if (h || tetDay(l) === 1) return { date: d, inDays: i, holiday: h };
  }
  return null;
}
