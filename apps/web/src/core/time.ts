export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const formatters = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function resolveTimeZone(tz: string): string {
  if (tz && tz !== "auto") return tz;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** Wall-clock parts of an instant in an IANA time zone (falls back to UTC if the zone is invalid). */
export function partsIn(ms: number, tz: string): DateParts {
  const zone = resolveTimeZone(tz);
  let f = formatters.get(zone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
        weekday: "short",
      });
    } catch {
      f = new Intl.DateTimeFormat("en-US", { ...{ timeZone: "UTC" }, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short" });
    }
    formatters.set(zone, f);
  }
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(ms)) o[p.type] = p.value;
  return {
    year: +o.year!,
    month: +o.month!,
    day: +o.day!,
    hour: +o.hour! % 24,
    minute: +o.minute!,
    second: +o.second!,
    weekday: WEEKDAYS.indexOf(o.weekday!),
  };
}

export const minuteOfDay = (p: DateParts) => p.hour * 60 + p.minute;

/** "Asia/Ho_Chi_Minh" -> "Asia / Ho Chi Minh". */
export const zoneLabel = (tz: string) => tz.replace(/_/g, " ").split("/").join(" / ");

/** "GMT+7" for the zone at `ms`, or "" when the runtime cannot tell. */
export function gmtOffset(tz: string, ms: number): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(ms).find((p) => p.type === "timeZoneName");
    return part?.value ?? "";
  } catch {
    return "";
  }
}
