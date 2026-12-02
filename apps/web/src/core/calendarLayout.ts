/** Google Calendar's event colours (Peacock, Sage, Grape, Flamingo, Banana, Tangerine, Lavender, Basil, Blueberry, Tomato, Graphite). */
const PALETTE = ["#039be5", "#33b679", "#8e24aa", "#e67c73", "#f6bf26", "#f4511e", "#7986cb", "#0b8043", "#3f51b5", "#d50000", "#616161"];

/**
 * A stable colour per calendar: by its position in the configured list (so calendars never share a colour), or a
 * hash for one that is not in the list.
 */
export function calendarColor(calendarId: string, order: readonly string[] = []): string {
  const i = order.indexOf(calendarId);
  if (i >= 0) return PALETTE[i % PALETTE.length]!;
  let h = 0;
  for (const ch of calendarId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

export interface Placed<T> {
  item: T;
  /** Column within its group of overlapping events, and how many columns the group needs. */
  col: number;
  cols: number;
}

/**
 * Side-by-side layout of timed events in one day column (like Google Calendar's week view): events that overlap
 * share the width; each takes the first free column.
 */
export function layoutColumns<T>(items: T[], span: (x: T) => { start: number; end: number }): Placed<T>[] {
  const sorted = [...items].sort((a, b) => span(a).start - span(b).start || span(b).end - span(a).end);
  const out: Placed<T>[] = [];
  let group: Placed<T>[] = [];
  let groupEnd = -Infinity;
  const colEnds: number[] = [];
  const close = () => {
    const n = Math.max(1, ...group.map((p) => p.col + 1));
    for (const p of group) p.cols = n;
    group = [];
    colEnds.length = 0;
  };
  for (const item of sorted) {
    const { start, end } = span(item);
    if (start >= groupEnd && group.length) close();
    let col = colEnds.findIndex((e) => e <= start);
    if (col < 0) col = colEnds.length;
    colEnds[col] = Math.max(end, start + 1);
    const p = { item, col, cols: 1 };
    group.push(p);
    out.push(p);
    groupEnd = Math.max(groupEnd === -Infinity ? end : groupEnd, end);
  }
  if (group.length) close();
  return out;
}
