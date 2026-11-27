import { memo, useEffect, useState, type AnimationEvent, type CSSProperties, type ReactNode } from "react";
import { Flap } from "../../animation/Flap";
import { profileVars, useAnimation } from "../../animation/profiles";
import { dayOfYear, isLeapYear, isoWeek, planCalendar, sameYMD, weekdayOf, type CalendarPlan, type YMD } from "../../core/calendarPlan";
import { monthLong, weekdayLong } from "../../core/format";
import { lunarInfo } from "../../core/lunarText";
import { useT, type Lang } from "../../i18n";
import { useShared } from "../../settings/shared";
import { useClockMinute } from "../useClock";
import { ymdOf } from "../parts";
import type { Palette } from "../../core/palette";
import styles from "./FlipCalendar.module.css";

const N = 8; // strips per page: more strips = smoother paper bend
const W = 900;
const H = 640;
const S = H / N;

const PageFace = memo(function PageFace({ date, lang, palette }: { date: YMD; lang: Lang; palette: Palette }) {
  const t = useT();
  const { config } = useShared();
  const info = config.showLunar ? lunarInfo(date, lang, t) : null;
  const red = weekdayOf(date) === 0 || (config.showHolidays && !!info?.holiday);
  return (
    <div className={styles.page}>
      <div className={styles.band} style={{ backgroundImage: `linear-gradient(90deg, ${palette.top}, ${palette.bottom})` }}>
        <span>{weekdayLong(date, lang)}</span>
        <span className={styles.week}>
          {t("week")} {isoWeek(date)}
        </span>
      </div>
      <div className={styles.perf} />
      <div className={`${styles.num} ${red ? styles.red : ""}`}>{date.day}</div>
      {info && (
        <div className={styles.lunar}>
          <div>{info.primary}</div>
          {config.showHolidays && info.extras.map((e) => <div key={e} className={styles.holiday}>{e}</div>)}
        </div>
      )}
      <div className={styles.foot}>
        {dayOfYear(date)}/{isLeapYear(date.year) ? 366 : 365}
      </div>
    </div>
  );
});

/** One horizontal slice of the page; slices nest so each can bend relative to the one above. */
function Strip({ i, content }: { i: number; content: ReactNode }) {
  return (
    <div className={styles.strip} style={{ height: S }}>
      <div className={styles.front}>
        <div className={styles.slice} style={{ top: -i * S }}>
          {content}
        </div>
        <div className={styles.shadeF} />
      </div>
      <div className={styles.back}>
        <div className={styles.shadeB} />
      </div>
      {i < N - 1 && (
        <div className={styles.child}>
          <Strip i={i + 1} content={content} />
        </div>
      )}
    </div>
  );
}

interface State {
  cur: YMD;
  prev: YMD;
  id: number;
  flipping: boolean;
  plan: CalendarPlan;
}

interface ViewProps {
  date: YMD;
  lang: Lang;
  palette: Palette;
}

/**
 * Desktop flip calendar. The whole page flips over its binding; month and year tiles flip on their own
 * (and only when they actually change). Forward in time the old page lifts away; backward the new page
 * falls onto the old one (the same animation played in reverse).
 */
export function FlipCalendarView({ date, lang, palette }: ViewProps) {
  const anim = useAnimation();
  const pageMs = Math.max(520, Math.round(anim.flipMs * 1.7));
  const [s, setS] = useState<State>({ cur: date, prev: date, id: 0, flipping: false, plan: planCalendar(date, date) });

  if (!sameYMD(date, s.cur)) {
    const plan = planCalendar(s.cur, date);
    setS({ cur: date, prev: s.cur, id: s.id + 1, flipping: !document.hidden && anim.flipMs > 0, plan });
  }

  useEffect(() => {
    if (!s.flipping) return;
    const t = setTimeout(() => setS((x) => (x.id === s.id ? { ...x, flipping: false } : x)), pageMs + 400);
    return () => clearTimeout(t);
  }, [s.flipping, s.id, pageMs]);

  const done = (e: AnimationEvent) => {
    if (e.target === e.currentTarget) setS((x) => (x.id === s.id ? { ...x, flipping: false } : x));
  };

  const forward = s.plan.direction === 1;
  const underDate = s.flipping ? (forward ? s.cur : s.prev) : s.cur;
  const leafDate = forward ? s.prev : s.cur;
  const monthDelay = Math.round(pageMs * 0.35);
  const yearDelay = monthDelay + Math.round(anim.staggerMs * 2.5);

  const vars = {
    ...profileVars(anim),
    "--page-ms": `${pageMs}ms`,
    "--curl": anim.id === "minimal" ? 0 : anim.id === "balanced" ? 0.7 : 1,
    "--tint-top": palette.top,
    "--tint-bottom": palette.bottom,
  } as CSSProperties;

  const monthText = lang === "vi" ? `Tháng ${s.cur.month}` : monthLong(s.cur, lang);
  return (
    <div className={styles.wrap} style={vars}>
      <div className={styles.tiles}>
        <Flap value={monthText.toUpperCase()} delayMs={s.plan.flipMonth ? monthDelay : 0} durationMs={anim.flipMs} className={styles.monthTile} />
        <Flap value={String(s.cur.year)} delayMs={s.plan.flipYear ? yearDelay : 0} durationMs={anim.flipMs} className={styles.yearTile} />
      </div>
      <div className={styles.desk}>
        <div className={styles.groundShadow} />
        <div className={`${styles.stack} ${anim.shadows ? "" : styles.flat}`}>
          <i className={`${styles.sheet} ${styles.sheet3}`} />
          <i className={`${styles.sheet} ${styles.sheet2}`} />
          <i className={`${styles.sheet} ${styles.sheet1}`} />
          <div className={`${styles.under}`}>
            <PageFace date={underDate} lang={lang} palette={palette} />
            {s.flipping && <div key={`u${s.id}`} className={`${styles.castShadow} ${forward ? "" : styles.reverse}`} />}
          </div>
          {s.flipping && (
            <div key={`l${s.id}`} className={`${styles.leaf} ${forward ? "" : styles.reverse}`} onAnimationEnd={done}>
              <Strip i={0} content={<PageFace date={leafDate} lang={lang} palette={palette} />} />
            </div>
          )}
          <div className={styles.rings}>
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function FlipCalendarFace() {
  const c = useClockMinute();
  return (
    <div className={styles.face}>
      <FlipCalendarView date={ymdOf(c)} lang={c.lang} palette={c.palette} />
    </div>
  );
}
