import type { CalendarEvent } from "@chrono-desk/shared";
import type { Key } from "../i18n";
import { weekdayOf } from "./calendarPlan";
import { eventSpan, type When } from "./events";
import { pad2 } from "./format";
import { partsIn } from "./time";

type T = (key: Key, vars?: Record<string, string | number>) => string;
const WEEKDAY: Key[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function clockText(ms: number, tz: string, format: "12" | "24"): string {
  const p = partsIn(ms, tz);
  if (format === "24") return `${pad2(p.hour)}:${pad2(p.minute)}`;
  return `${p.hour % 12 || 12}:${pad2(p.minute)} ${p.hour < 12 ? "AM" : "PM"}`;
}

/** "Today · 14:00", "Tomorrow · All day", "Thu · 09:30", "12/1 · 08:00", "Happening now · until 15:00". */
export function whenText(w: When, tz: string, format: "12" | "24", t: T): string {
  if (w.kind === "now") return w.until ? `${t("eventNow")} · ${t("eventUntil", { t: clockText(w.until, tz, format) })}` : t("eventNow");
  const day = w.offset === 0 ? t("today") : w.offset === 1 ? t("tomorrow") : w.offset > 1 && w.offset < 7 ? t(WEEKDAY[weekdayOf(w.day)]!) : `${w.day.day}/${w.day.month}`;
  return `${day} · ${w.time != null ? clockText(w.time, tz, format) : t("allDay")}`;
}

/** "09:00 – 10:30" or "All day". */
export function spanText(e: CalendarEvent, tz: string, format: "12" | "24", t: T): string {
  if (e.allDay) return t("allDay");
  const { start, end } = eventSpan(e, tz);
  return end > start ? `${clockText(start, tz, format)} – ${clockText(end, tz, format)}` : clockText(start, tz, format);
}
