import { useId, useState, type PointerEvent as RPointerEvent } from "react";
import { clockText } from "../../core/eventText";
import { useT } from "../../i18n";
import styles from "./Infra.module.css";

export interface Pt {
  t: number;
  v: number | null;
}

/** A round axis maximum for `v` (1, 2, 2.5, 5 × 10ⁿ). */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** Current, min, average and max of the non-empty values (null when there are none). */
export function summarize(points: Pt[]): { now: number | null; min: number; avg: number; max: number } | null {
  const vs = points.map((p) => p.v).filter((v): v is number => v != null);
  if (!vs.length) return null;
  const last = [...points].reverse().find((p) => p.v != null)?.v ?? null;
  return { now: last, min: Math.min(...vs), avg: vs.reduce((a, b) => a + b, 0) / vs.length, max: Math.max(...vs) };
}

/**
 * History chart with real numbers: current value, min/avg/max, a y-axis scale and time labels, and a readout of the
 * value at the touched moment. The x-axis is the whole range, so gaps (machine off, server restarted) stay visible.
 */
export function MetricChart({
  title,
  color,
  points,
  from,
  to,
  fmt,
  axis,
  tz,
  format,
}: {
  title: string;
  color: string;
  points: Pt[];
  from: number;
  to: number;
  fmt: (v: number) => string;
  axis: { min: number; max: number };
  tz: string;
  format: "12" | "24";
}) {
  const t = useT();
  const [pick, setPick] = useState<number | null>(null);
  const gid = useId();
  const s = summarize(points);
  const span = Math.max(1, to - from);
  const x = (ms: number) => ((ms - from) / span) * 1000;
  const y = (v: number) => 100 - Math.min(1, Math.max(0, (v - axis.min) / (axis.max - axis.min || 1))) * 100;
  const segs: string[] = [];
  let cur: string[] = [];
  const flush = () => {
    if (cur.length > 1) segs.push(cur.join(""));
    cur = [];
  };
  // A gap longer than three samples' worth breaks the line.
  const gap = Math.max(90_000, (span / Math.max(1, points.length)) * 3);
  points.forEach((p, i) => {
    if (p.v == null || (i > 0 && p.t - points[i - 1]!.t > gap)) flush();
    if (p.v != null) cur.push(`${cur.length ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`);
  });
  flush();
  const area = segs.map((d) => `${d}L${d.match(/([\d.]+) [\d.]+$/)?.[1] ?? 0} 100L${d.match(/^M([\d.]+)/)?.[1] ?? 0} 100Z`);

  const nearest = (e: RPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = from + ((e.clientX - r.left) / r.width) * span;
    let best = -1;
    points.forEach((p, i) => {
      if (p.v != null && (best < 0 || Math.abs(p.t - at) < Math.abs(points[best]!.t - at))) best = i;
    });
    setPick(best >= 0 ? best : null);
  };
  const picked = pick != null ? points[pick] : null;
  const ticks = [0, 1 / 3, 2 / 3, 1].map((f) => from + f * span);
  const mid = (axis.min + axis.max) / 2;

  return (
    <div className={styles.chart} style={{ "--c": color } as React.CSSProperties}>
      <div className={styles.chartHead}>
        <span>{title}</span>
        <b>{s?.now != null ? fmt(s.now) : "—"}</b>
      </div>
      <div className={styles.chartStats}>{s ? `${t("chartMin")} ${fmt(s.min)} · ${t("chartAvg")} ${fmt(s.avg)} · ${t("chartMax")} ${fmt(s.max)}` : t("noDataYet")}</div>
      <div className={styles.plotWrap}>
        <div className={styles.yAxis}>
          <span>{fmt(axis.max)}</span>
          <span>{fmt(mid)}</span>
          <span>{fmt(axis.min)}</span>
        </div>
        <div
          className={styles.plot}
          data-noswipe
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            nearest(e);
          }}
          onPointerMove={(e) => e.buttons && nearest(e)}
          onPointerLeave={() => setPick(null)}
        >
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={title}>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={color} stopOpacity={0.32} />
                <stop offset="1" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            {area.map((d, i) => (
              <path key={`a${i}`} d={d} fill={`url(#${gid})`} />
            ))}
            {segs.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={color} strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            ))}
          </svg>
          {picked?.v != null && (
            <>
              <i className={styles.mcCursor} style={{ left: `${x(picked.t) / 10}%` }} />
              <i className={styles.mcDot} style={{ left: `${x(picked.t) / 10}%`, top: `${y(picked.v)}%` }} />
              <span className={styles.mcReadout} data-right={x(picked.t) > 700} style={{ left: `${x(picked.t) / 10}%` }}>
                <b>{fmt(picked.v)}</b> {clockText(picked.t, tz, format)}
              </span>
            </>
          )}
        </div>
        <span />
        <div className={styles.xAxis}>
          {ticks.map((ms, i) => (
            <span key={i}>{clockText(ms, tz, format)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
