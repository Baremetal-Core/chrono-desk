import { useId } from "react";

/**
 * Line/area chart for 0..max values. Missing samples (null) break the line instead of being drawn as zero.
 * Pure SVG, rendered once per data change; no animation loop.
 */
export function Spark({ values, max = 100, color, height = 120, fill = true }: { values: (number | null)[]; max?: number; color: string; height?: number; fill?: boolean }) {
  const id = useId();
  const n = values.length;
  if (n < 2) return <svg width="100%" height={height} />;
  const x = (i: number) => (i / (n - 1)) * 1000;
  const y = (v: number) => 100 - Math.min(1, Math.max(0, v / (max || 1))) * 100;
  const segs: string[] = [];
  const areas: string[] = [];
  let cur: [number, number][] = [];
  const flush = () => {
    if (cur.length > 1) {
      segs.push(cur.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)} ${b.toFixed(1)}`).join(""));
      areas.push(`M${cur[0]![0].toFixed(1)} 100` + cur.map(([a, b]) => `L${a.toFixed(1)} ${b.toFixed(1)}`).join("") + `L${cur[cur.length - 1]![0].toFixed(1)} 100Z`);
    }
    cur = [];
  };
  values.forEach((v, i) => (v == null ? flush() : cur.push([x(i), y(v)])));
  flush();
  return (
    <svg width="100%" height={height} viewBox="0 0 1000 100" preserveAspectRatio="none" role="img">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity={0.35} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {fill && areas.map((d, i) => <path key={`a${i}`} d={d} fill={`url(#${id})`} />)}
      {segs.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={color} strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

/** Vertical bars with labels; the last bar can be highlighted (e.g. today, still running). */
export function Bars({ items, color, height = 260, highlightLast = false }: { items: { label: string; value: number }[]; color: string; height?: number; highlightLast?: boolean }) {
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height }}>
      {items.map((it, i) => (
        <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, height: "100%", justifyContent: "flex-end" }} title={`${it.label}: ${it.value.toFixed(1)}`}>
          <div
            style={{
              width: "100%",
              height: `${Math.max(2, (it.value / max) * 100)}%`,
              borderRadius: 6,
              background: color,
              opacity: highlightLast && i === items.length - 1 ? 0.55 : 1,
            }}
          />
          <span style={{ fontSize: 16, color: "var(--md-text-3)", whiteSpace: "nowrap" }}>{it.label}</span>
        </div>
      ))}
    </div>
  );
}

export interface StackItem {
  label: string;
  /** Bottom segment (e.g. air conditioner) and the rest on top; null = no data for that part. */
  a: number | null;
  b: number | null;
}

const kwhShort = (v: number) => (v >= 10 ? String(Math.round(v)) : v >= 1 ? v.toFixed(1) : v.toFixed(2));

/**
 * Bars split in two parts (bottom `a`, top `b`); slots without data stay empty. With `values`, each bar carries its
 * total above it (`valueClass` lets a card hide them when the bars get too thin).
 */
export function StackedBars({ items, colors, height = 260, labels = true, values = false, valueClass, fontSize = 14, selected, onSelect }: { items: StackItem[]; colors: [string, string]; height?: number | string; labels?: boolean; values?: boolean; valueClass?: string; fontSize?: number; selected?: number; onSelect?: (i: number) => void }) {
  const max = Math.max(...items.map((i) => (i.a ?? 0) + (i.b ?? 0)), 0) || 1;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height }}>
      {items.map((it, i) => {
        const a = it.a ?? 0;
        const b = it.b ?? 0;
        const total = it.a == null && it.b == null ? null : a + b;
        return (
          <div
            key={i}
            style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end", cursor: onSelect ? "pointer" : undefined, opacity: selected == null || selected === i ? 1 : 0.45, transition: "opacity 0.15s" }}
            title={`${it.label}: ${(a + b).toFixed(2)} kWh`}
            onClick={onSelect && ((e) => (e.stopPropagation(), onSelect(i)))}
          >
            {values && total != null && (
              <span className={valueClass} style={{ fontSize, fontWeight: 600, lineHeight: 1, whiteSpace: "nowrap", color: "var(--md-text-2)", fontVariantNumeric: "tabular-nums" }}>
                {kwhShort(total)}
              </span>
            )}
            {/* Leave room above the tallest bar for its value. */}
            <div style={{ width: "100%", height: `${((a + b) / max) * (values ? 82 : 100)}%`, minHeight: a + b > 0 ? 3 : 0, display: "flex", flexDirection: "column", borderRadius: 5, overflow: "hidden" }}>
              {/* Percentages, not flex-grow: grow factors summing below 1 (e.g. 0.35 kWh) would leave the bar part-empty. */}
              <div style={{ height: `${a + b > 0 ? (b / (a + b)) * 100 : 0}%`, background: colors[1] }} />
              <div style={{ height: `${a + b > 0 ? (a / (a + b)) * 100 : 0}%`, background: colors[0] }} />
            </div>
            {labels && <span style={{ fontSize, color: "var(--md-text-3)", whiteSpace: "nowrap" }}>{it.label}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Split a day's total into the AC part and the rest (the AC never exceeds the total). */
export function splitDay(totalKwh: number | null, acKwh: number | null): { a: number | null; b: number | null } {
  if (totalKwh == null) return { a: acKwh, b: null };
  const ac = acKwh == null ? 0 : Math.min(acKwh, totalKwh);
  return { a: acKwh == null ? null : ac, b: Math.max(0, totalKwh - ac) };
}
