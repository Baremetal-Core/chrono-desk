import { useEffect, useState } from "react";
import type { WeatherPayload } from "@chrono-desk/shared";
import { usePolling } from "./usePolling";
import { useDevice } from "./device";

const KEY = "chrono-desk.weather.v1";
const keyFor = (p: { latitude: number; longitude: number } | null) => (p ? `${KEY}.${p.latitude},${p.longitude}` : KEY);
const STALE_AFTER_MS = 2 * 3600_000;

function cached(key: string): WeatherPayload | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/**
 * Weather from the server cache. Falls back to the last copy kept in this browser so the
 * clock still shows something useful when the server or the upstream API is unreachable.
 */
export function useWeather(enabled = true) {
  const place = useDevice().weatherPlace;
  const url = place ? `/api/weather?lat=${place.latitude}&lon=${place.longitude}&name=${encodeURIComponent(place.name)}` : "/api/weather";
  const key = keyFor(place);
  const { data, error } = usePolling<WeatherPayload>(url, 5 * 60_000, enabled);
  const [fallback, setFallback] = useState(() => cached(key));
  useEffect(() => setFallback(cached(key)), [key]);

  useEffect(() => {
    if (data) {
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {
        /* ignore */
      }
    }
  }, [data, key]);

  const weather = data ?? fallback;
  const old = !!weather && Date.now() - weather.fetchedAt > STALE_AFTER_MS;
  return { weather, offline: !!error, stale: !!weather && (weather.stale || old) };
}
