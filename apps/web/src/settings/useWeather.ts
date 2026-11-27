import { useEffect, useState } from "react";
import type { WeatherPayload } from "@chrono-desk/shared";
import { usePolling } from "./usePolling";

const KEY = "chrono-desk.weather.v1";
const STALE_AFTER_MS = 2 * 3600_000;

function cached(): WeatherPayload | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

/**
 * Weather from the server cache. Falls back to the last copy kept in this browser so the
 * clock still shows something useful when the server or the upstream API is unreachable.
 */
export function useWeather(enabled = true) {
  const { data, error } = usePolling<WeatherPayload>("/api/weather", 5 * 60_000, enabled);
  const [fallback] = useState(cached);

  useEffect(() => {
    if (data) {
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch {
        /* ignore */
      }
    }
  }, [data]);

  const weather = data ?? fallback;
  const old = !!weather && Date.now() - weather.fetchedAt > STALE_AFTER_MS;
  return { weather, offline: !!error, stale: !!weather && (weather.stale || old) };
}
