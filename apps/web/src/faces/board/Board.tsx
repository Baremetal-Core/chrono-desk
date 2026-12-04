import { memo, useMemo } from "react";
import { Plane } from "lucide-react";
import { addDays } from "../../core/calendarPlan";
import { clockText } from "../../core/eventText";
import { upcoming } from "../../core/events";
import { pad2 } from "../../core/format";
import { fromSolar, yearName } from "../../core/lunar";
import { useSecond } from "../../core/ticker";
import { describeWeather } from "../../core/wmo";
import { localeOf, useT } from "../../i18n";
import { useDevice } from "../../settings/device";
import { useCalendarEvents } from "../../settings/useCalendar";
import { useWeather } from "../../settings/useWeather";
import { ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import styles from "./Board.module.css";

const COLS = 22;

/**
 * One split-flap tile. Keyed by its character, so a change remounts it and replays the flap; `i` staggers the
 * start so a changing word ripples across the board like a real departure board.
 */
const Flap = memo(function Flap({ ch, i, big }: { ch: string; i: number; big?: boolean }) {
  return (
    <span className={big ? styles.bigTile : styles.tile} style={{ animationDelay: `${i * 35}ms` }}>
      <b>{ch === " " ? "\u00a0" : ch}</b>
    </span>
  );
});

function FlapText({ text, cols = COLS, big }: { text: string; cols?: number; big?: boolean }) {
  const chars = [...text.slice(0, cols).padEnd(cols, " ")];
  return (
    <span className={styles.flaps}>
      {chars.map((ch, i) => (
        <Flap key={`${i}:${ch}`} ch={ch} i={i} big={big} />
      ))}
    </span>
  );
}

function Seconds() {
  return <FlapText text={pad2(useSecond() % 60)} cols={2} big />;
}

/** Departure-board face: the time on big flaps, then date, lunar date, weather and the next appointment. */
export default function BoardFace() {
  const c = useClockMinute();
  const t = useT();
  const dev = useDevice();
  const up = (s: string) => s.toLocaleUpperCase(localeOf(c.lang));
  const date = ymdOf(c);
  const hh = c.format === "12" ? pad2(c.parts.hour % 12 || 12) : pad2(c.parts.hour);
  const { weather } = useWeather(true);
  const range = useMemo(() => ({ from: date, to: addDays(date, 7) }), [date.year, date.month, date.day]); // eslint-disable-line react-hooks/exhaustive-deps
  const { payload } = useCalendarEvents(range.from, range.to, "upcoming");
  const next = upcoming(payload?.events ?? [], c.ms, c.tz, 1)[0];
  const lunar = fromSolar(date.day, date.month, date.year);
  const weekday = new Intl.DateTimeFormat(localeOf(c.lang), { weekday: "long", timeZone: c.tz }).format(c.ms);
  const rows: [string, string, string?][] = [
    [t("boardDate"), `${weekday} ${pad2(date.day)}/${pad2(date.month)}/${date.year}`],
    [t("lunar"), `${pad2(lunar.day)}/${pad2(lunar.month)} ${yearName(lunar.year)}`],
    ...(weather ? ([[t("boardWeather"), `${Math.round(weather.current.temperature)}° ${describeWeather(weather.current.code, c.lang)}`]] as [string, string][]) : []),
    [
      t("boardNext"),
      next ? `${next.allDay ? t("allDay") : clockText(Date.parse(next.start), c.tz, c.format)} ${next.title}` : t("boardNothing"),
      next ? t("boardOnTime") : undefined,
    ],
  ];
  return (
    <div className={styles.face}>
      <header className={styles.head}>
        <span className={styles.brand}>
          <Plane size={30} strokeWidth={2.2} /> CHRONO DESK
        </span>
        <span>{up(t("boardTitle"))}</span>
      </header>
      <div className={styles.time}>
        <FlapText text={hh} cols={2} big />
        <span className={styles.colon}>:</span>
        <FlapText text={pad2(c.parts.minute)} cols={2} big />
        {dev.showSeconds && (
          <>
            <span className={styles.colon}>:</span>
            <Seconds />
          </>
        )}
        {c.format === "12" && <span className={styles.ampm}>{c.parts.hour < 12 ? "AM" : "PM"}</span>}
      </div>
      <div className={styles.rows}>
        {rows.map(([label, value, status]) => (
          <div key={label} className={styles.row}>
            <span className={styles.label}>{up(label)}</span>
            <FlapText text={up(value)} />
            {status && <span className={styles.status}>{up(status)}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
