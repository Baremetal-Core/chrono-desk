import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, MapPin, RefreshCw } from "lucide-react";
import type { CalendarEvent } from "@chrono-desk/shared";
import { addDays, addMonths, compareYMD, daysInMonth, isoWeek, sameYMD, weekdayOf, type YMD } from "../../core/calendarPlan";
import { calendarColor, layoutColumns } from "../../core/calendarLayout";
import { eventSpan, eventsByDay, midnightIn, ymdKey } from "../../core/events";
import { clockText, spanText } from "../../core/eventText";
import { monthLong, weekdayLong } from "../../core/format";
import { holidayOn } from "../../core/holidays";
import { fromSolar, yearName } from "../../core/lunar";
import { lunarInfo } from "../../core/lunarText";
import { partsIn } from "../../core/time";
import { useClockMinute } from "../../faces/useClock";
import { ymdOf } from "../../faces/parts";
import { localeOf, useT, type Key } from "../../i18n";
import { useAuth } from "../../settings/auth";
import { useEffective } from "../../settings/effective";
import { useCalendarEvents } from "../../settings/useCalendar";
import { useShared } from "../../settings/shared";
import styles from "./Calendar.module.css";

type View = "month" | "week" | "schedule";
const HEAD: Key[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const HOUR_PX = 72;
const monday = (d: YMD) => addDays(d, -((weekdayOf(d) + 6) % 7));
/** Calendar colours follow the order of the calendars chosen in Settings. */
const ColorOf = createContext<(id: string) => string>((id) => calendarColor(id));

/** Google Calendar–style calendar: month, week and schedule views, a day panel, and visible sync status. */
export default function CalendarApp() {
  const c = useClockMinute();
  const t = useT();
  const { can } = useAuth();
  const today = ymdOf(c);
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState<YMD>(today);
  const [sel, setSel] = useState<YMD>(today);

  // The days each view shows (and fetches).
  const range = useMemo(() => {
    if (view === "week") {
      const from = monday(anchor);
      return { from, to: addDays(from, 6) };
    }
    if (view === "schedule") return { from: anchor, to: addDays(anchor, 30) };
    const from = monday({ ...anchor, day: 1 });
    const last = { ...anchor, day: daysInMonth(anchor.year, anchor.month) };
    return { from, to: addDays(monday(last), 6) };
  }, [view, anchor]);
  const { payload, offline, sync, syncing, syncError } = useCalendarEvents(range.from, range.to, view);
  const events = payload?.events ?? [];
  const byDay = useMemo(() => eventsByDay(events, c.tz), [events, c.tz]);
  const order = useShared().config.calendar.entities;
  const colorOf = useMemo(() => (id: string) => calendarColor(id, order), [order]);

  const step = (n: number) => {
    const next = view === "month" ? addMonths({ ...anchor, day: 1 }, n) : addDays(anchor, n * (view === "week" ? 7 : 30));
    setAnchor(next);
    // Keep today selected when it is on screen, otherwise the first day shown.
    const first = view === "week" ? monday(next) : next;
    const has =
      view === "month"
        ? next.year === today.year && next.month === today.month
        : view === "week"
          ? compareYMD(first, today) <= 0 && compareYMD(today, addDays(first, 6)) <= 0
          : sameYMD(next, today);
    setSel(has ? today : first);
  };
  const goToday = () => (setAnchor(today), setSel(today));
  const title =
    view === "week"
      ? weekTitle(range.from, range.to, c.lang)
      : view === "schedule"
        ? `${monthLong(range.from, c.lang)} ${range.from.year}`
        : `${monthLong(anchor, c.lang)} ${anchor.year}`;

  return (
    <ColorOf.Provider value={colorOf}>
      <div className={styles.app}>
        <header className={styles.bar}>
          <button className={styles.todayBtn} onClick={goToday}>
            {t("today")}
          </button>
          <div className={styles.arrows}>
            <button onClick={() => step(-1)} aria-label={t("calPrev")}>
              <ChevronLeft size={34} />
            </button>
            <button onClick={() => step(1)} aria-label={t("calNext")}>
              <ChevronRight size={34} />
            </button>
          </div>
          <h2>{title}</h2>
          <SyncStatus
            fetchedAt={payload?.configured ? payload.fetchedAt : null}
            offline={offline}
            error={syncError ?? payload?.error ?? null}
            syncing={syncing}
            onSync={can("control") && payload?.configured ? () => void sync() : null}
          />
          <div className={styles.views} role="tablist">
            {(["month", "week", "schedule"] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} data-on={view === v} onClick={() => setView(v)}>
                {t(v === "month" ? "calMonth" : v === "week" ? "calWeek" : "calSchedule")}
              </button>
            ))}
          </div>
        </header>

        <div className={styles.body}>
          <main className={styles.main}>
            {view === "month" && <MonthView anchor={anchor} range={range} today={today} sel={sel} byDay={byDay} onSelect={setSel} onSwipe={step} />}
            {view === "week" && <WeekView from={range.from} today={today} byDay={byDay} onSelect={setSel} sel={sel} />}
            {view === "schedule" && <ScheduleView from={range.from} to={range.to} today={today} byDay={byDay} onSelect={setSel} />}
          </main>
          <DayPanel day={sel} today={today} events={byDay.get(ymdKey(sel)) ?? []} configured={!!payload?.configured} />
        </div>
      </div>
    </ColorOf.Provider>
  );
}

function weekTitle(from: YMD, to: YMD, lang: "vi" | "en") {
  if (from.month === to.month) return `${monthLong(from, lang)} ${from.year}`;
  const short = (d: YMD) => new Intl.DateTimeFormat(localeOf(lang), { month: "short", timeZone: "UTC" }).format(Date.UTC(d.year, d.month - 1, d.day, 12));
  return from.year === to.year ? `${short(from)} – ${short(to)} ${to.year}` : `${short(from)} ${from.year} – ${short(to)} ${to.year}`;
}

/** "Synced 09:42" with a sync button; shows when the copy is old, offline or partly failed. */
function SyncStatus({
  fetchedAt,
  offline,
  error,
  syncing,
  onSync,
}: {
  fetchedAt: number | null;
  offline: boolean;
  error: string | null;
  syncing: boolean;
  onSync: (() => void) | null;
}) {
  const t = useT();
  const c = useClockMinute();
  if (fetchedAt == null) return <span className={styles.sync} />;
  const mins = Math.max(0, Math.round((c.ms - fetchedAt) / 60_000));
  const state = offline || error ? "warn" : mins > 10 ? "old" : "ok";
  return (
    <span className={styles.sync} data-state={state} title={error ?? undefined}>
      <span>
        {offline ? t("calOffline") : t("calSynced", { t: clockText(fetchedAt, c.tz, c.format) })}
        {mins >= 1 && !offline && <em> · {t("updatedAgo", { n: mins })}</em>}
      </span>
      {onSync && (
        <button onClick={onSync} disabled={syncing} aria-label={t("calSync")}>
          <RefreshCw size={26} className={syncing ? styles.spin : ""} />
          {t("calSync")}
        </button>
      )}
    </span>
  );
}

function Chip({ e, tz, format }: { e: CalendarEvent; tz: string; format: "12" | "24" }) {
  const color = useContext(ColorOf)(e.calendarId);
  if (e.allDay) {
    return (
      <span className={styles.chipAll} style={{ background: color }} title={e.title}>
        {e.title}
      </span>
    );
  }
  return (
    <span className={styles.chip} style={{ "--c": color } as CSSProperties} title={e.title}>
      <i />
      <b>{clockText(eventSpan(e, tz).start, tz, format)}</b>
      {e.title}
    </span>
  );
}

function MonthView({
  anchor,
  range,
  today,
  sel,
  byDay,
  onSelect,
  onSwipe,
}: {
  anchor: YMD;
  range: { from: YMD; to: YMD };
  today: YMD;
  sel: YMD;
  byDay: Map<string, CalendarEvent[]>;
  onSelect: (d: YMD) => void;
  onSwipe: (n: number) => void;
}) {
  const t = useT();
  const c = useClockMinute();
  const eff = useEffective();
  const startY = useRef<number | null>(null);
  const weeks = useMemo(() => {
    const rows: YMD[][] = [];
    for (let d = range.from; compareYMD(d, range.to) <= 0; d = addDays(d, 7)) rows.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
    return rows;
  }, [range]);
  const maxChips = weeks.length > 5 ? 2 : 3;
  return (
    <div
      className={styles.month}
      style={{ "--weeks": weeks.length } as CSSProperties}
      onPointerDown={(e) => (startY.current = e.clientY)}
      onPointerUp={(e) => {
        if (startY.current == null) return;
        const dy = e.clientY - startY.current;
        startY.current = null;
        if (Math.abs(dy) > 110) onSwipe(dy < 0 ? 1 : -1);
      }}
    >
      <div className={styles.monthHead}>
        <span className={styles.wkHead}>{t("week")}</span>
        {HEAD.map((k, i) => (
          <span key={k} data-weekend={i >= 5}>
            {t(k)}
          </span>
        ))}
      </div>
      <div className={styles.monthGrid}>
        {weeks.flatMap((row) => [
          <span key={`w${ymdKey(row[0]!)}`} className={styles.wkNo}>
            {isoWeek(row[3]!)}
          </span>,
          ...row.map((d) => {
            const key = ymdKey(d);
            const list = byDay.get(key) ?? [];
            const l = fromSolar(d.day, d.month, d.year);
            const h = eff.showHolidays ? holidayOn(d.day, d.month, l) : null;
            const outside = d.month !== anchor.month;
            const isToday = sameYMD(d, today);
            return (
              <button key={key} className={styles.cell} data-outside={outside} data-sel={sameYMD(d, sel)} data-sunday={weekdayOf(d) === 0} onClick={() => onSelect(d)}>
                <span className={styles.cellTop}>
                  <b className={styles.dayNum} data-today={isToday}>
                    {d.day === 1 && !isToday ? `${d.day}/${d.month}` : d.day}
                  </b>
                  {eff.showLunar && (
                    <span className={styles.lunar} data-first={l.day === 1}>
                      {l.day === 1 ? `${l.day}/${l.month}` : l.day}
                    </span>
                  )}
                </span>
                {h && <span className={styles.holiday}>{c.lang === "vi" ? h.vi : h.en}</span>}
                <span className={styles.chips}>
                  {list.slice(0, maxChips).map((e) => (
                    <Chip key={e.id} e={e} tz={c.tz} format={c.format} />
                  ))}
                  {list.length > maxChips && <span className={styles.more}>{t("calMore", { n: list.length - maxChips })}</span>}
                </span>
              </button>
            );
          }),
        ])}
      </div>
    </div>
  );
}

function WeekView({ from, today, byDay, sel, onSelect }: { from: YMD; today: YMD; byDay: Map<string, CalendarEvent[]>; sel: YMD; onSelect: (d: YMD) => void }) {
  const t = useT();
  const colorOf = useContext(ColorOf);
  const c = useClockMinute();
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const scroller = useRef<HTMLDivElement>(null);
  // Open at 7:00 (or an hour before now when it is later), like Google Calendar.
  useEffect(() => {
    const h = partsIn(Date.now(), c.tz).hour;
    scroller.current?.scrollTo({ top: Math.max(0, Math.min(h - 1, 7) * HOUR_PX - 16) });
  }, [from, c.tz]);
  const now = partsIn(c.ms, c.tz);
  const nowTop = (now.hour + now.minute / 60) * HOUR_PX;
  const fmtDay = (d: YMD) => new Intl.DateTimeFormat(localeOf(c.lang), { weekday: "short", timeZone: "UTC" }).format(Date.UTC(d.year, d.month - 1, d.day, 12));
  const hasAllDay = days.some((d) => (byDay.get(ymdKey(d)) ?? []).some((e) => e.allDay));
  return (
    <div className={styles.week}>
      <div className={styles.weekHead}>
        <span className={styles.weekNo}>{t("weekShort", { n: isoWeek(addDays(from, 3)) })}</span>
        {days.map((d) => (
          <button key={ymdKey(d)} className={styles.weekDay} data-today={sameYMD(d, today)} data-sel={sameYMD(d, sel)} onClick={() => onSelect(d)}>
            <span>{fmtDay(d)}</span>
            <b>{d.day}</b>
          </button>
        ))}
      </div>
      {hasAllDay && (
        <div className={styles.allDayRow}>
          <span />
          {days.map((d) => (
            <div key={ymdKey(d)}>
              {(byDay.get(ymdKey(d)) ?? [])
                .filter((e) => e.allDay)
                .map((e) => (
                  <Chip key={e.id} e={e} tz={c.tz} format={c.format} />
                ))}
            </div>
          ))}
        </div>
      )}
      <div ref={scroller} className={`${styles.timeScroll} scroll`} data-noswipe>
        <div className={styles.timeGrid} style={{ height: 24 * HOUR_PX }}>
          <div className={styles.hours}>
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} style={{ top: h * HOUR_PX }}>
                {h === 0 ? "" : c.format === "12" ? `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}` : `${String(h).padStart(2, "0")}:00`}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const dayStart = midnightIn(d, c.tz);
            const dayEnd = midnightIn(addDays(d, 1), c.tz);
            const timed = (byDay.get(ymdKey(d)) ?? []).filter((e) => !e.allDay);
            const placed = layoutColumns(timed, (e) => {
              const s = eventSpan(e, c.tz);
              return { start: Math.max(s.start, dayStart), end: Math.min(Math.max(s.end, s.start + 15 * 60_000), dayEnd) };
            });
            return (
              <div key={ymdKey(d)} className={styles.dayCol} data-today={sameYMD(d, today)} onClick={() => onSelect(d)}>
                {placed.map(({ item: e, col, cols }) => {
                  const s = eventSpan(e, c.tz);
                  const start = Math.max(s.start, dayStart);
                  const end = Math.min(Math.max(s.end, s.start + 30 * 60_000), dayEnd);
                  const top = ((start - dayStart) / 3_600_000) * HOUR_PX;
                  const height = Math.max(26, ((end - start) / 3_600_000) * HOUR_PX - 2);
                  return (
                    <div
                      key={e.id}
                      className={styles.block}
                      data-short={height < 50}
                      style={{ top, height, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 6px)`, background: colorOf(e.calendarId) } as CSSProperties}
                      title={e.title}
                    >
                      <b>{e.title}</b>
                      <span>
                        {clockText(s.start, c.tz, c.format)} – {clockText(s.end, c.tz, c.format)}
                      </span>
                    </div>
                  );
                })}
                {sameYMD(d, today) && <i className={styles.nowLine} style={{ top: nowTop }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ScheduleView({ from, to, today, byDay, onSelect }: { from: YMD; to: YMD; today: YMD; byDay: Map<string, CalendarEvent[]>; onSelect: (d: YMD) => void }) {
  const t = useT();
  const colorOf = useContext(ColorOf);
  const c = useClockMinute();
  const eff = useEffective();
  const rows: { d: YMD; list: CalendarEvent[]; holiday: string | null }[] = [];
  for (let d = from; compareYMD(d, to) <= 0; d = addDays(d, 1)) {
    const list = byDay.get(ymdKey(d)) ?? [];
    const h = eff.showHolidays ? holidayOn(d.day, d.month, fromSolar(d.day, d.month, d.year)) : null;
    if (list.length || h || sameYMD(d, today)) rows.push({ d, list, holiday: h ? (c.lang === "vi" ? h.vi : h.en) : null });
  }
  const wd = (d: YMD) => new Intl.DateTimeFormat(localeOf(c.lang), { weekday: "short", timeZone: "UTC" }).format(Date.UTC(d.year, d.month - 1, d.day, 12));
  return (
    <div className={`${styles.schedule} scroll`} data-noswipe>
      {rows.map(({ d, list, holiday }) => (
        <div key={ymdKey(d)} className={styles.sRow} onClick={() => onSelect(d)}>
          <div className={styles.sDate} data-today={sameYMD(d, today)}>
            <b>{d.day}</b>
            <span>
              {wd(d)}, {monthLong(d, c.lang)}
            </span>
          </div>
          <div className={styles.sEvents}>
            {holiday && <div className={styles.sHoliday}>{holiday}</div>}
            {list.length === 0 && !holiday && <div className={styles.sEmpty}>{t("noEventsDay")}</div>}
            {list.map((e) => (
              <div key={e.id} className={styles.sEvent}>
                <i style={{ background: colorOf(e.calendarId) }} />
                <span className={styles.sTime}>{spanText(e, c.tz, c.format, t)}</span>
                <span className={styles.sTitle}>{e.title}</span>
                <span className={styles.sCal}>{e.calendarName}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The selected day: date, lunar date and holiday, and its events with time, calendar and place. */
function DayPanel({ day, today, events, configured }: { day: YMD; today: YMD; events: CalendarEvent[]; configured: boolean }) {
  const t = useT();
  const colorOf = useContext(ColorOf);
  const c = useClockMinute();
  const info = lunarInfo(day, c.lang, t);
  return (
    <aside className={`${styles.panel} scroll`} data-noswipe>
      <div className={styles.pDate} data-today={sameYMD(day, today)}>
        <b>{day.day}</b>
        <div>
          <span>{weekdayLong(day, c.lang)}</span>
          <em>
            {new Intl.DateTimeFormat(localeOf(c.lang), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(day.year, day.month - 1, day.day, 12))}
          </em>
        </div>
      </div>
      <div className={styles.pLunar}>
        {t("lunar")} {info.lunar.day}/{info.lunar.month}
        {info.lunar.leap ? ` ${t("leap")}` : ""} · {yearName(info.lunar.year)}
      </div>
      {info.holiday && <div className={styles.pHoliday}>{c.lang === "vi" ? info.holiday.vi : info.holiday.en}</div>}
      <div className={styles.pEvents}>
        {!configured && <div className={styles.pEmpty}>{t("calNotSetUp")}</div>}
        {configured && events.length === 0 && <div className={styles.pEmpty}>{t("noEventsDay")}</div>}
        {events.map((e) => (
          <div key={e.id} className={styles.pEvent} style={{ "--c": colorOf(e.calendarId) } as CSSProperties}>
            <b>{e.title}</b>
            <span>{spanText(e, c.tz, c.format, t)}</span>
            {e.location && (
              <span className={styles.pPlace}>
                <MapPin size={18} /> {e.location}
              </span>
            )}
            <em>{e.calendarName}</em>
          </div>
        ))}
      </div>
    </aside>
  );
}
