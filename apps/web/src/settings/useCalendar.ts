import { useEffect, useState } from "react";
import type { CalendarPayload } from "@chrono-desk/shared";
import { ymdKey } from "../core/events";
import type { YMD } from "../core/calendarPlan";
import { usePolling } from "./usePolling";

const KEY = "chrono-desk.calendar.v1";

function cached(key: string): CalendarPayload | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/**
 * Home Assistant calendar events for a day range (inclusive), polled every 5 minutes. Keeps the last good copy
 * (one per `slot`, e.g. "upcoming" or "month") in this browser so events still show while the server is unreachable.
 */
export function useCalendarEvents(from: YMD, to: YMD, slot: string, enabled = true) {
  const range = `from=${ymdKey(from)}&to=${ymdKey(to)}`;
  const key = `${KEY}.${slot}`;
  const { data, error } = usePolling<CalendarPayload>(`/api/calendar/events?${range}`, 5 * 60_000, enabled);
  const [fallback, setFallback] = useState(() => cached(key));
  useEffect(() => setFallback(cached(key)), [key, range]);
  useEffect(() => {
    if (!data?.configured || data.error) return;
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      /* storage full: fine */
    }
  }, [data, key]);
  // A total upstream failure (error, nothing loaded) keeps showing the last good copy.
  const failed = !data || (!!data.error && data.events.length === 0);
  const payload = failed ? (fallback ?? data) : data;
  return { payload, offline: !!error || (!!data?.error && payload !== data) };
}
