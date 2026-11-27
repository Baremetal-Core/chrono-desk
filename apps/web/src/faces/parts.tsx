import { memo } from "react";
import { PHRASES_EN, PHRASES_VI } from "../core/data/phrases";
import { dayMonthYear, weekdayLong, pad2 } from "../core/format";
import { moonAt } from "../core/moon";
import { lunarInfo } from "../core/lunarText";
import { describeWeather, iconFor, aqiColor } from "../core/wmo";
import { useSecond } from "../core/ticker";
import { useT, type Lang } from "../i18n";
import { useDevice } from "../settings/device";
import { useShared } from "../settings/shared";
import { useWeather } from "../settings/useWeather";
import { WeatherGlyph } from "../ui/icons";
import type { YMD } from "../core/calendarPlan";
import type { ClockState } from "./useClock";
import styles from "./parts.module.css";

const ymdOf = (c: ClockState): YMD => ({ year: c.parts.year, month: c.parts.month, day: c.parts.day });

export const PhraseLine = memo(function PhraseLine({ clock }: { clock: ClockState }) {
  const { showPhrase } = useDevice();
  if (!showPhrase) return null;
  const list = clock.lang === "vi" ? PHRASES_VI : PHRASES_EN;
  const dayIndex = Math.floor(Date.UTC(clock.parts.year, clock.parts.month - 1, clock.parts.day) / 86400000);
  return <div className={styles.phrase}>“{list[dayIndex % list.length]}”</div>;
});

export const DateLine = memo(function DateLine({ date, lang }: { date: YMD; lang: Lang }) {
  return (
    <div className={styles.date}>
      <span className={styles.weekday}>{weekdayLong(date, lang)}</span>
      <span className={styles.sep}>·</span>
      <span>{dayMonthYear(date, lang)}</span>
    </div>
  );
});

export const LunarLines = memo(function LunarLines({ date, lang }: { date: YMD; lang: Lang }) {
  const t = useT();
  const { config } = useShared();
  if (!config.showLunar) return null;
  const info = lunarInfo(date, lang, t);
  return (
    <div className={styles.lunar}>
      <div>{info.primary}</div>
      {config.showHolidays && info.extras.map((e) => <div key={e} className={styles.extra}>{e}</div>)}
    </div>
  );
});

/** Fills over the real minute using a CSS animation aligned to the actual second (no JS per frame). */
export const MinuteBar = memo(function MinuteBar({ clock }: { clock: ClockState }) {
  const sec = (clock.ms % 60_000) / 1000;
  return (
    <div className={styles.bar}>
      <div
        key={Math.floor(clock.ms / 60_000)}
        className={styles.barFill}
        style={{ animationDelay: `${-sec}s`, backgroundImage: `linear-gradient(90deg, ${clock.palette.top}, ${clock.palette.bottom})` }}
      />
    </div>
  );
});

export function SecondsText({ palette }: { palette: ClockState["palette"] }) {
  const s = useSecond() % 60;
  return (
    <span className={styles.seconds} style={{ color: palette.bottom }}>
      {pad2(s)}
    </span>
  );
}

export const MoonChip = memo(function MoonChip({ ms }: { ms: number }) {
  const m = moonAt(ms);
  const rx = Math.abs(13 * (1 - 2 * m.lit));
  const lit = `M0 -13A13 13 0 0 1 0 13A${rx.toFixed(2)} 13 0 0 ${m.lit > 0.5 ? 1 : 0} 0 -13Z`;
  return (
    <span className={styles.chip}>
      <svg width="30" height="30" viewBox="-16 -16 32 32">
        <circle r="13" fill="#2a2f48" />
        <path d={lit} fill="#f4e9b0" transform={m.waxing ? undefined : "scale(-1 1)"} />
      </svg>
      {Math.round(m.lit * 100)}%
    </span>
  );
});

export function WeatherLine({ night }: { night: boolean }) {
  const { showWeather } = useDevice();
  const { weather, stale } = useWeather(showWeather);
  const { config } = useShared();
  const t = useT();
  const lang = config.language;
  if (!showWeather || !weather) return null;
  const today = weather.daily[0];
  return (
    <div className={styles.weather} style={{ opacity: stale ? 0.55 : 1 }}>
      <WeatherGlyph kind={iconFor(weather.current.code)} night={night || !weather.current.isDay} size={72} />
      <span className={styles.temp}>{Math.round(weather.current.temperature)}°</span>
      <span className={styles.cond}>{describeWeather(weather.current.code, lang)}</span>
      {today && (
        <span className={styles.hilo}>
          {Math.round(today.max)}° / {Math.round(today.min)}°
        </span>
      )}
      {weather.air?.usAqi != null && (
        <span className={styles.aqi}>
          <i style={{ background: aqiColor(weather.air.usAqi) }} /> AQI {Math.round(weather.air.usAqi)}
        </span>
      )}
      {stale && <span className={styles.stale}>{t("stale")}</span>}
    </div>
  );
}

export { ymdOf };
