// Pure planning of calendar page transitions. All calendar arithmetic is proleptic Gregorian.
export interface YMD {
  year: number;
  month: number; // 1-12
  day: number;
}

export const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

export function addDays(d: YMD, n: number): YMD {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

export function addMonths(d: YMD, n: number): YMD {
  const idx = d.year * 12 + (d.month - 1) + n;
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return { year, month, day: Math.min(d.day, daysInMonth(year, month)) };
}

export const compareYMD = (a: YMD, b: YMD) => a.year - b.year || a.month - b.month || a.day - b.day;
export const sameYMD = (a: YMD, b: YMD) => compareYMD(a, b) === 0;

export type CalendarKind = "none" | "day" | "month" | "year";

export interface CalendarPlan {
  kind: CalendarKind;
  /** The whole page flips whenever the date changes. */
  flipPage: boolean;
  /** Month tile flips independently (month or year changed). */
  flipMonth: boolean;
  /** Year tile flips independently (year changed). */
  flipYear: boolean;
  /** 1 = forward in time (old page flips away), -1 = backward (new page falls over the old). */
  direction: 1 | -1;
}

export function planCalendar(from: YMD, to: YMD): CalendarPlan {
  if (sameYMD(from, to)) return { kind: "none", flipPage: false, flipMonth: false, flipYear: false, direction: 1 };
  const flipYear = from.year !== to.year;
  const flipMonth = flipYear || from.month !== to.month;
  return {
    kind: flipYear ? "year" : flipMonth ? "month" : "day",
    flipPage: true,
    flipMonth,
    flipYear,
    direction: compareYMD(to, from) > 0 ? 1 : -1,
  };
}

/** 0 = Sunday. */
export const weekdayOf = (d: YMD) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();

export function dayOfYear(d: YMD): number {
  return Math.round((Date.UTC(d.year, d.month - 1, d.day) - Date.UTC(d.year, 0, 1)) / 86400000) + 1;
}

/** ISO 8601 week number (weeks start on Monday, week 1 contains the first Thursday). */
export function isoWeek(d: YMD): number {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const jan1 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - jan1) / 86400000 + 1) / 7);
}
