import { useMemo } from "react";
import { useMinute, useSecond } from "../core/ticker";
import { minuteOfDay, partsIn, type DateParts } from "../core/time";
import { MIX_STYLES, mixIndex, resolvePalette, type Palette } from "../core/palette";
import { useDevice, type DeviceSettings } from "../settings/device";
import { useShared } from "../settings/shared";
import { useLang, type Lang } from "../i18n";

export interface ClockState {
  ms: number;
  parts: DateParts;
  tz: string;
  night: boolean;
  palette: Palette;
  lang: Lang;
  format: "12" | "24";
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function isNight(dev: Pick<DeviceSettings, "nightMode" | "nightStart" | "nightEnd">, minute: number): boolean {
  if (dev.nightMode === "on") return true;
  if (dev.nightMode === "off") return false;
  const a = toMin(dev.nightStart);
  const b = toMin(dev.nightEnd);
  return a <= b ? minute >= a && minute < b : minute >= a || minute < b;
}

function useBuild(ms: number): ClockState {
  const dev = useDevice();
  const { config } = useShared();
  const lang = useLang();
  const tz = dev.timezone === "shared" ? config.timezone : dev.timezone;
  return useMemo(() => {
    const parts = partsIn(ms, tz);
    const night = isNight(dev, minuteOfDay(parts));
    return {
      ms,
      parts,
      tz,
      night,
      palette: resolvePalette(dev.colorStyle === "mix" ? MIX_STYLES[mixIndex(Math.floor(ms / 60_000), dev.mixMinutes, MIX_STYLES.length)]! : dev.colorStyle, minuteOfDay(parts), night),
      lang,
      format: dev.timeFormat,
    };
  }, [ms, tz, lang, dev]);
}

/** Wall-clock state that re-renders once per minute. */
export function useClockMinute(): ClockState {
  return useBuild(useMinute() * 60_000);
}

/** Wall-clock state that re-renders every second. */
export function useClockSecond(): ClockState {
  return useBuild(useSecond() * 1000);
}
