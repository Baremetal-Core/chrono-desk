import { useMemo, useRef, useState } from "react";
import { addMonths, daysInMonth, isoWeek, sameYMD, weekdayOf, type YMD } from "../../core/calendarPlan";
import { eventsByDay, ymdKey } from "../../core/events";
import { spanText } from "../../core/eventText";
import { useCalendarEvents } from "../../settings/useCalendar";
import { fullDate, monthLong } from "../../core/format";
import { holidayOn } from "../../core/holidays";
import { fromSolar, yearName } from "../../core/lunar";
import { lunarInfo } from "../../core/lunarText";
import { useClockMinute } from "../../faces/useClock";
import { useT, type Key } from "../../i18n";
import { useEffective } from "../../settings/effective";
import { ymdOf } from "../../faces/parts";
import styles from "./Calendar.module.css";

const HEAD: Key[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export default function CalendarApp() {
  const c = useClockMinute();
  const t = useT();
  const eff = useEffective();
  const today = ymdOf(c);
  const [view, setView] = useState<YMD>({ ...today, day: 1 });
  const [sel, setSel] = useState<YMD | null>(null);
  const start = useRef<number | null>(null);

  const go = (n: number) => {
    setView((v) => addMonths(v, n));
    setSel(null);
  };

  const weeks = useMemo(() => {
    const first = weekdayOf({ ...view, day: 1 });
    const lead = (first + 6) % 7; // Monday-first
    const n = daysInMonth(view.year, view.month);
    const cells: (YMD | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: n }, (_, i) => ({ ...view, day: i + 1 }))];
    while (cells.length % 7) cells.push(null);
    const rows: (YMD | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [view]);

  const monthEnd = useMemo(() => ({ ...view, day: daysInMonth(view.year, view.month) }), [view]);
  const { payload } = useCalendarEvents(view, monthEnd, "month");
  const byDay = useMemo(() => eventsByDay(payload?.events ?? [], c.tz), [payload, c.tz]);
  const selEvents = sel ? (byDay.get(ymdKey(sel)) ?? []) : [];

  const info = sel ? lunarInfo(sel, c.lang, t) : null;
  const atToday = view.year === today.year && view.month === today.month;

  return (
    <div
      className={styles.app}
      onPointerDown={(e) => (start.current = e.clientY)}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const dy = e.clientY - start.current;
        start.current = null;
        if (Math.abs(dy) > 110 && e.clientY > innerHeight * 0.15) go(dy < 0 ? 1 : -1);
      }}
    >
      <div className={styles.bar}>
        <button onClick={() => go(-1)} className={styles.nav}>
          ‹
        </button>
        <h2>
          {monthLong(view, c.lang)} {view.year}
        </h2>
        <button onClick={() => go(1)} className={styles.nav}>
          ›
        </button>
        <button className={`${styles.today} ${atToday ? styles.dimBtn : ""}`} onClick={() => (setView({ ...today, day: 1 }), setSel(null))}>
          {t("today")}
        </button>
      </div>
      <div className={styles.grid}>
        <div className={styles.head}>
          <span>{t("week")}</span>
          {HEAD.map((k, i) => (
            <span key={k} className={i === 6 ? styles.sun : ""}>
              {t(k)}
            </span>
          ))}
        </div>
        {weeks.map((row, r) => {
          const firstDay = row.find(Boolean);
          return (
            <div key={r} className={styles.week}>
              <span className={styles.wk}>{firstDay ? isoWeek(firstDay) : ""}</span>
              {row.map((d, i) => {
                if (!d) return <span key={i} />;
                const l = fromSolar(d.day, d.month, d.year);
                const h = eff.showHolidays ? holidayOn(d.day, d.month, l) : null;
                const isToday = sameYMD(d, today);
                const red = i === 6 || !!h;
                return (
                  <button key={i} className={`${styles.cell} ${isToday ? styles.isToday : ""} ${sel && sameYMD(sel, d) ? styles.sel : ""}`} onClick={() => setSel(sel && sameYMD(sel, d) ? null : d)}>
                    <span className={`${styles.n} ${red ? styles.red : ""}`}>{d.day}</span>
                    {eff.showLunar && (
                      <span className={`${styles.l} ${l.day === 1 ? styles.l1 : ""}`}>{l.day === 1 ? `${l.day}/${l.month}` : l.day}</span>
                    )}
                    {h && <i className={styles.dot} />}
                    {byDay.has(ymdKey(d)) && <i className={styles.evDot} />}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      {sel && info && (
        <button className={styles.card} onClick={() => setSel(null)}>
          <div className={styles.cardTitle}>{fullDate(sel, c.lang)}</div>
          <div className={styles.cardLunar}>
            {t("lunar")}: {info.lunar.day}/{info.lunar.month}
            {info.lunar.leap ? ` ${t("leap")}` : ""} · {yearName(info.lunar.year)}
          </div>
          {info.holiday && <div className={styles.cardHoliday}>{(c.lang === "vi" ? info.holiday.vi : info.holiday.en).toUpperCase()}</div>}
          {payload?.configured && (
            <div className={styles.events}>
              {selEvents.length === 0 && <div className={styles.noEvents}>{t("noEventsDay")}</div>}
              {selEvents.slice(0, 4).map((e) => (
                <div key={e.id} className={styles.event}>
                  <span className={styles.evTime}>{spanText(e, c.tz, c.format, t)}</span>
                  <span className={styles.evTitle}>{e.title}</span>
                  <span className={styles.evCal}>{e.calendarName}</span>
                </div>
              ))}
            </div>
          )}
        </button>
      )}
    </div>
  );
}
