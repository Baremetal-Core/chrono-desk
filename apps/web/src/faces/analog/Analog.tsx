import { memo, useMemo } from "react";
import { useClockMinute } from "../useClock";
import { monthLong, weekdayLong } from "../../core/format";
import { lunarInfo } from "../../core/lunarText";
import { yearName } from "../../core/lunar";
import { MoonChip, WeatherLine, ymdOf } from "../parts";
import { useT } from "../../i18n";
import { useShared } from "../../settings/shared";
import type { Palette } from "../../core/palette";
import styles from "./Analog.module.css";

const C = 400;

const Dial = memo(function Dial({ palette }: { palette: Palette }) {
  const ticks = useMemo(
    () =>
      Array.from({ length: 60 }, (_, i) => {
        const major = i % 5 === 0;
        const a = (i * 6 * Math.PI) / 180;
        const r1 = 372;
        const r2 = major ? 322 : 346;
        return { i, major, x1: C + Math.sin(a) * r1, y1: C - Math.cos(a) * r1, x2: C + Math.sin(a) * r2, y2: C - Math.cos(a) * r2 };
      }),
    [],
  );
  return (
    <>
      <defs>
        <linearGradient id="ring" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.top} />
          <stop offset="1" stopColor={palette.bottom} />
        </linearGradient>
        <radialGradient id="face" cx="50%" cy="40%" r="70%">
          <stop offset="0" stopColor="#10142b" />
          <stop offset="1" stopColor="#05060f" />
        </radialGradient>
      </defs>
      <circle cx={C} cy={C} r="392" fill="url(#face)" stroke="url(#ring)" strokeWidth="8" />
      {ticks.map((t) => (
        <line key={t.i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.major ? "#e8e9f2" : "#6b7090"} strokeWidth={t.major ? 8 : 3} strokeLinecap="round" />
      ))}
      {Array.from({ length: 12 }, (_, i) => {
        const n = i === 0 ? 12 : i;
        const a = (n * 30 * Math.PI) / 180;
        return (
          <text key={n} x={C + Math.sin(a) * 268} y={C - Math.cos(a) * 268 + 24} textAnchor="middle" fontSize="70" fontWeight="500" fill="#d9dbea">
            {n}
          </text>
        );
      })}
    </>
  );
});

export default function AnalogFace() {
  const c = useClockMinute();
  const t = useT();
  const { config } = useShared();
  const date = ymdOf(c);
  const { hour, minute } = c.parts;
  const hourDeg = ((hour % 12) + minute / 60) * 30;
  const minDeg = minute * 6;
  const sec = (c.ms % 60_000) / 1000;
  const info = config.showLunar ? lunarInfo(date, c.lang, t) : null;

  return (
    <div className={styles.face}>
      <svg className={styles.dial} viewBox="0 0 800 800">
        <Dial palette={c.palette} />
        <g className={styles.hand} style={{ transform: `rotate(${hourDeg}deg)` }}>
          <line x1={C} y1={C + 30} x2={C} y2={C - 190} stroke="#e8e9f2" strokeWidth="22" strokeLinecap="round" />
        </g>
        <g className={styles.hand} style={{ transform: `rotate(${minDeg}deg)` }}>
          <line x1={C} y1={C + 40} x2={C} y2={C - 290} stroke="#e8e9f2" strokeWidth="14" strokeLinecap="round" />
        </g>
        {/* Sweeping second hand: one CSS animation aligned to the real second, restarted each minute. */}
        <g key={Math.floor(c.ms / 60_000)} className={styles.second} style={{ animationDelay: `${-sec}s` }}>
          <line x1={C} y1={C + 70} x2={C} y2={C - 330} stroke={c.palette.top} strokeWidth="6" strokeLinecap="round" />
          <circle cx={C} cy={C} r="16" fill={c.palette.top} />
          <circle cx={C} cy={C} r="6" fill="#05060f" />
        </g>
      </svg>
      <div className={styles.side}>
        <div className={styles.weekday}>{weekdayLong(date, c.lang)}</div>
        <div className={styles.day}>{date.day}</div>
        <div className={styles.month}>
          {monthLong(date, c.lang)} {date.year}
        </div>
        {info && (
          <div className={styles.lunar}>
            <div>
              {t("lunarShort")} {info.lunar.day}/{info.lunar.month}
              {info.lunar.leap ? ` ${t("leap")}` : ""}
            </div>
            <div className={styles.dim}>{yearName(info.lunar.year)}</div>
            {config.showHolidays && info.extras.map((e) => <div key={e} className={styles.extra}>{e}</div>)}
          </div>
        )}
        <div className={styles.chips}>
          <MoonChip ms={c.ms} />
        </div>
      </div>
      <div className={styles.bottom}>
        <WeatherLine night={c.night} />
      </div>
    </div>
  );
}
