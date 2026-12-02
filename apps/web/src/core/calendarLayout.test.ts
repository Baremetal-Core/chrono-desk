import { describe, expect, it } from "vitest";
import { calendarColor, layoutColumns } from "./calendarLayout";

const ev = (id: string, start: number, end: number) => ({ id, start, end });
const span = (e: { start: number; end: number }) => e;

describe("week view layout", () => {
  it("puts overlapping events side by side and lets separate ones use the full width", () => {
    const placed = layoutColumns([ev("a", 9, 11), ev("b", 10, 12), ev("c", 10.5, 11.5), ev("d", 13, 14)], span);
    const by = Object.fromEntries(placed.map((p) => [p.item.id, [p.col, p.cols]]));
    expect(by).toEqual({ a: [0, 3], b: [1, 3], c: [2, 3], d: [0, 1] });
  });
  it("reuses a column once its event has ended", () => {
    const placed = layoutColumns([ev("a", 9, 10), ev("b", 9, 12), ev("c", 10, 11)], span);
    const by = Object.fromEntries(placed.map((p) => [p.item.id, [p.col, p.cols]]));
    expect(by).toEqual({ b: [0, 2], a: [1, 2], c: [1, 2] });
  });
  it("gives each calendar a stable colour", () => {
    expect(calendarColor("calendar.home")).toBe(calendarColor("calendar.home"));
    expect(calendarColor("calendar.home")).toMatch(/^#[0-9a-f]{6}$/);
  });
});
