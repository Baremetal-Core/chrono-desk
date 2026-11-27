import type { Lang } from "../i18n";

export type IconKind = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "showers" | "snow" | "thunder";
export type FxKind = "none" | "rain" | "snow" | "storm" | "fog";

const TEXT: Record<IconKind, { vi: string; en: string }> = {
  clear: { vi: "Trời quang", en: "Clear" },
  partly: { vi: "Ít mây", en: "Partly cloudy" },
  cloudy: { vi: "Nhiều mây", en: "Overcast" },
  fog: { vi: "Sương mù", en: "Fog" },
  drizzle: { vi: "Mưa phùn", en: "Drizzle" },
  rain: { vi: "Mưa", en: "Rain" },
  showers: { vi: "Mưa rào", en: "Showers" },
  snow: { vi: "Tuyết", en: "Snow" },
  thunder: { vi: "Giông bão", en: "Thunderstorm" },
};

/** WMO weather interpretation code → icon family. */
export function iconFor(code: number): IconKind {
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if (code >= 61 && code <= 67) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 80 && code <= 82) return "showers";
  if (code >= 95) return "thunder";
  return "cloudy";
}

export const describeWeather = (code: number, lang: Lang) => TEXT[iconFor(code)][lang];

export function fxFor(code: number): FxKind {
  switch (iconFor(code)) {
    case "drizzle":
    case "rain":
    case "showers":
      return "rain";
    case "snow":
      return "snow";
    case "thunder":
      return "storm";
    case "fog":
      return "fog";
    default:
      return "none";
  }
}

/** US AQI category colour (EPA). */
export function aqiColor(aqi: number): string {
  if (aqi <= 50) return "#00e400";
  if (aqi <= 100) return "#ffd400";
  if (aqi <= 150) return "#ff7e00";
  if (aqi <= 200) return "#ff3030";
  if (aqi <= 300) return "#8f3f97";
  return "#7e0023";
}
