import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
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
 * Home Assistant calendar events for a day range (inclusive), polled every 2 minutes (the server caches 2 minutes
 * too, so a change shows within ~4 min of Home Assistant having it). `sync()` asks Home Assistant to refresh the
 * calendars from their source now. Keeps the last good copy
 * (one per `slot`, e.g. "upcoming" or "month") in this browser so events still show while the server is unreachable.
 */
export function useCalendarEvents(from: YMD, to: YMD, slot: string, enabled = true) {
  const range = `from=${ymdKey(from)}&to=${ymdKey(to)}`;
  const key = `${KEY}.${slot}`;
  const { data, error, refresh } = usePolling<CalendarPayload>(`/api/calendar/events?${range}`, 2 * 60_000, enabled);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const sync = useCallback(async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      await api("/api/calendar/sync", { method: "POST" });
      refresh();
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : String(e));
    } finally {
      // Keep the spinner until the fresh copy is likely in (the refresh above is not awaited).
      setTimeout(() => setSyncing(false), 800);
    }
  }, [refresh]);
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
  return { payload, offline: !!error || (!!data?.error && payload !== data), sync, syncing, syncError };
}
