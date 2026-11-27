import { holidayOn, tetDay, type Holiday } from "./holidays";
import { daysToTet, fromSolar, yearName, type LunarDate } from "./lunar";
import type { Key, Lang } from "../i18n";
import type { YMD } from "./calendarPlan";

export interface LunarInfo {
  lunar: LunarDate;
  /** Main lunar line, e.g. "ÂM LỊCH · 8/10 Bính Ngọ". */
  primary: string;
  /** Extra lines: holiday, Tết countdown. */
  extras: string[];
  holiday: Holiday | null;
}

type T = (key: Key, vars?: Record<string, string | number>) => string;

/** Lunar text following chrono-node's rules for special days (mùng 1, rằm, Tết, holidays). */
export function lunarInfo(d: YMD, lang: Lang, t: T): LunarInfo {
  const lunar = fromSolar(d.day, d.month, d.year);
  const holiday = holidayOn(d.day, d.month, lunar);
  const name = yearName(lunar.year);
  const month = `${lunar.month}${lunar.leap ? ` ${t("leap")}` : ""}`;
  const monthYear = lang === "vi" ? `tháng ${month} ${name}` : `month ${month} · ${name}`;

  let primary = `${t("lunar").toUpperCase()} · ${lunar.day}/${month} ${name}`;
  const tet = tetDay(lunar);
  if (tet) primary = `${t("tetDayN", { n: tet })} · ${name}`;
  else if (!lunar.leap && lunar.day === 1) primary = `${t("mung1")} · ${monthYear}`;
  else if (lunar.day === 15) primary = `${t("rams")} · ${monthYear}`;

  const extras: string[] = [];
  if (holiday) extras.push(`${(lang === "vi" ? holiday.vi : holiday.en).toUpperCase()}${holiday.lunar ? ` · ${holiday.day}/${holiday.month} ${t("lunarShort")}` : ""}`);
  const left = daysToTet(d.day, d.month, d.year);
  if (left > 0 && left <= 30) extras.push(left === 1 ? t("tetTomorrow") : t("tetLeft", { n: left }));
  return { lunar, primary, extras, holiday };
}
