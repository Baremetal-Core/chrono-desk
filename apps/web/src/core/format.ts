import type { Lang } from "../i18n";
import { localeOf } from "../i18n";
import type { YMD } from "./calendarPlan";

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(lang: Lang, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = lang + JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(localeOf(lang), opts);
    cache.set(key, f);
  }
  return f;
}

/** Noon UTC of a calendar date, safe from any time-zone shift. */
const noon = (d: YMD) => Date.UTC(d.year, d.month - 1, d.day, 12);
const cap = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

export const weekdayLong = (d: YMD, lang: Lang) => cap(fmt(lang, { weekday: "long", timeZone: "UTC" }).format(noon(d)));
export const monthLong = (d: YMD, lang: Lang) => cap(fmt(lang, { month: "long", timeZone: "UTC" }).format(noon(d)));
export const monthShort = (d: YMD, lang: Lang) => cap(fmt(lang, { month: "short", timeZone: "UTC" }).format(noon(d)));
export const fullDate = (d: YMD, lang: Lang) =>
  cap(fmt(lang, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(noon(d)));
export const dayMonthYear = (d: YMD, lang: Lang) =>
  fmt(lang, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(noon(d));

export const pad2 = (n: number) => String(n).padStart(2, "0");
