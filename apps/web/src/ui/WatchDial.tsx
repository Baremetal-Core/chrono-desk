import { memo, useMemo } from "react";
import type { Palette } from "../core/palette";
import s from "./WatchDial.module.css";

/**
 * Watch dial shared by the full-screen and dashboard analog faces. Every hand turns continuously with a CSS
 * animation (60 s, 1 h and 12 h per turn) started at the current position, so the minute and hour hands glide like
 * a real watch instead of jumping each minute; nothing is computed per frame. The component re-keys the hands once a
 * minute (when the parent re-renders) to stay in sync with the clock.
 */

const R = 500;
const polar = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * r, -Math.cos(a) * r] as const;
};

const Face = memo(function Face({ accent, day }: { accent: string; day: number }) {
  const rays = useMemo(() => Array.from({ length: 120 }, (_, i) => i * 3), []);
  const ticks = useMemo(() => Array.from({ length: 60 }, (_, i) => i).filter((i) => i % 5), []);
  return (
    <>
      <defs>
        <linearGradient id="wd-bezel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e9ecf2" />
          <stop offset="0.35" stopColor="#8a909c" />
          <stop offset="0.6" stopColor="#d5d9e1" />
          <stop offset="1" stopColor="#4b505a" />
        </linearGradient>
        <radialGradient id="wd-dial" cx="50%" cy="38%" r="68%">
          <stop offset="0" stopColor="#1d2a44" />
          <stop offset="0.65" stopColor="#0d1424" />
          <stop offset="1" stopColor="#05080f" />
        </radialGradient>
        <linearGradient id="wd-steel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f4f6fa" />
          <stop offset="0.5" stopColor="#b9c0cc" />
          <stop offset="0.51" stopColor="#8c94a3" />
          <stop offset="1" stopColor="#dfe3ea" />
        </linearGradient>
      </defs>
      <circle r={R - 4} fill="url(#wd-bezel)" />
      <circle r={R - 30} fill="#07090f" />
      <circle r={R - 40} fill="url(#wd-dial)" />
      {/* Sunburst: faint rays from the centre catch the "light". */}
      <g className={s.rays}>
        {rays.map((d) => {
          const [x, y] = polar(d, R - 40);
          return <line key={d} x1={0} y1={0} x2={x} y2={y} />;
        })}
      </g>
      {/* Minute track */}
      {ticks.map((i) => {
        const [x1, y1] = polar(i * 6, R - 52);
        const [x2, y2] = polar(i * 6, R - 70);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={s.tick} />;
      })}
      {/* Applied hour indices: faceted batons with a luminous strip; a double index at 12, the date at 3. */}
      {Array.from({ length: 12 }, (_, h) => h).map((h) => {
        if (h === 3) return null;
        const w = h === 0 ? 20 : 26;
        const xs = h === 0 ? [-20, 20] : [0];
        return (
          <g key={h} transform={`rotate(${h * 30})`}>
            {xs.map((dx) => (
              <g key={dx} transform={`translate(${dx} 0)`}>
                <rect x={-w / 2} y={-(R - 78)} width={w} height={h % 3 === 0 ? 112 : 88} rx={6} fill="url(#wd-steel)" className={s.index} />
                <rect x={-w / 2 + 6} y={-(R - 86)} width={w - 12} height={h % 3 === 0 ? 96 : 72} rx={3} fill={accent} className={s.lume} />
              </g>
            ))}
          </g>
        );
      })}
      <g transform={`translate(${R - 190} 0)`}>
        <rect x={-46} y={-34} width={92} height={68} rx={10} fill="#f2f3f6" stroke="url(#wd-steel)" strokeWidth={6} />
        <text x={0} y={18} textAnchor="middle" className={s.date}>
          {day}
        </text>
      </g>
      <text x={0} y={-150} textAnchor="middle" className={s.brand}>
        CHRONO DESK
      </text>
      <text x={0} y={190} textAnchor="middle" className={s.sub}>
        AUTOMATIC
      </text>
    </>
  );
});

/** A hand that turns once per `period` seconds, starting at `start` (0–1 of a turn). */
function Hand({ period, start, children, className = "" }: { period: number; start: number; children: React.ReactNode; className?: string }) {
  return (
    <g className={`${s.hand} ${className}`} style={{ animationDuration: `${period}s`, animationDelay: `${-start * period}s` }}>
      {children}
    </g>
  );
}

/** `hour`/`minute` are the displayed (time-zone) time; `ms` supplies the seconds within that minute. */
export function WatchDial({ hour, minute, ms, palette, day, className }: { hour: number; minute: number; ms: number; palette: Palette; day: number; className?: string }) {
  const local = hour * 3600 + minute * 60 + (ms % 60_000) / 1000;
  const minuteKey = Math.floor(ms / 60_000);
  return (
    <svg className={`${s.watch} ${className ?? ""}`} viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`} role="img" aria-hidden>
      <Face accent={palette.top} day={day} />
      <g key={minuteKey}>
        <Hand period={43_200} start={(local % 43_200) / 43_200} className={s.hourHand}>
          <path d="M -24 60 L -24 -210 L 0 -262 L 24 -210 L 24 60 Z" fill="url(#wd-steel)" />
          <path d="M -9 -40 L -9 -205 L 0 -228 L 9 -205 L 9 -40 Z" fill={palette.top} className={s.lume} />
        </Hand>
        <Hand period={3600} start={(local % 3600) / 3600} className={s.minuteHand}>
          <path d="M -17 70 L -17 -350 L 0 -400 L 17 -350 L 17 70 Z" fill="url(#wd-steel)" />
          <path d="M -6 -60 L -6 -345 L 0 -368 L 6 -345 L 6 -60 Z" fill={palette.top} className={s.lume} />
        </Hand>
        <Hand period={60} start={(local % 60) / 60} className={s.secondHand}>
          <line x1={0} y1={110} x2={0} y2={-420} stroke={palette.bottom} strokeWidth={6} strokeLinecap="round" />
          <circle cy={-300} r={16} fill="none" stroke={palette.bottom} strokeWidth={6} />
          <rect x={-10} y={70} width={20} height={70} rx={8} fill={palette.bottom} />
        </Hand>
      </g>
      <circle r={22} fill="url(#wd-steel)" />
      <circle r={9} fill={palette.bottom} />
    </svg>
  );
}
