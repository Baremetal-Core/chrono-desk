import { describe, expect, it } from "vitest";
import { clockDigits, flipDelayMs, meridiemChanged, planClockFlip } from "./flipPlan";
import { addDays, addMonths, dayOfYear, daysInMonth, isLeapYear, isoWeek, planCalendar, weekdayOf } from "./calendarPlan";

const slots = (p: ReturnType<typeof planClockFlip>) => p.flips.map((f) => f.slot);

describe("clock flip plan", () => {
  it("flips only the changed digit within a minute", () => {
    const p = planClockFlip({ hour: 12, minute: 34 }, { hour: 12, minute: 35 }, "24");
    expect(p.kind).toBe("minute");
    expect(slots(p)).toEqual(["m1"]);
  });

  it("cascades low to high on a carry", () => {
    const p = planClockFlip({ hour: 12, minute: 39 }, { hour: 12, minute: 40 }, "24");
    expect(p.flips.map((f) => [f.slot, f.order])).toEqual([["m1", 0], ["m10", 1]]);
  });

  it("is an hour transition across the hour", () => {
    const p = planClockFlip({ hour: 12, minute: 59 }, { hour: 13, minute: 0 }, "24");
    expect(p.kind).toBe("hour");
    expect(slots(p)).toEqual(["m1", "m10", "h1"]);
  });

  it("flips all four digits at midnight", () => {
    const p = planClockFlip({ hour: 23, minute: 59 }, { hour: 0, minute: 0 }, "24");
    expect(p.kind).toBe("midnight");
    expect(slots(p)).toEqual(["m1", "m10", "h1", "h10"]);
    expect(flipDelayMs("midnight", 3, 100)).toBeGreaterThan(flipDelayMs("minute", 3, 100));
  });

  it("does nothing for the same minute or first render", () => {
    expect(planClockFlip({ hour: 1, minute: 1 }, { hour: 1, minute: 1 }, "24").kind).toBe("none");
    expect(planClockFlip(null, { hour: 1, minute: 1 }, "24").flips).toEqual([]);
  });

  it("formats 12 h with a blank tens digit and 12 at midnight/noon", () => {
    expect(clockDigits({ hour: 9, minute: 5 }, "12")).toEqual({ h10: "", h1: "9", m10: "0", m1: "5" });
    expect(clockDigits({ hour: 0, minute: 0 }, "12")).toEqual({ h10: "1", h1: "2", m10: "0", m1: "0" });
    expect(clockDigits({ hour: 12, minute: 30 }, "12").h1).toBe("2");
    const p = planClockFlip({ hour: 9, minute: 59 }, { hour: 10, minute: 0 }, "12");
    expect(slots(p)).toContain("h10");
    expect(meridiemChanged({ hour: 11, minute: 59 }, { hour: 12, minute: 0 })).toBe(true);
    expect(meridiemChanged({ hour: 12, minute: 0 }, { hour: 12, minute: 1 })).toBe(false);
  });
});

describe("calendar plan", () => {
  const d = (year: number, month: number, day: number) => ({ year, month, day });

  it("flips only the page for an ordinary day", () => {
    expect(planCalendar(d(2026, 5, 10), d(2026, 5, 11))).toMatchObject({ kind: "day", flipPage: true, flipMonth: false, flipYear: false });
  });

  it("flips the month tile at month end", () => {
    expect(planCalendar(d(2026, 4, 30), d(2026, 5, 1))).toMatchObject({ kind: "month", flipMonth: true, flipYear: false });
  });

  it("flips month and year tiles at year end", () => {
    expect(planCalendar(d(2026, 12, 31), d(2027, 1, 1))).toMatchObject({ kind: "year", flipMonth: true, flipYear: true, direction: 1 });
  });

  it("handles leap years", () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2023, 2)).toBe(28);
    expect(addDays(d(2024, 2, 28), 1)).toEqual(d(2024, 2, 29));
    expect(addDays(d(2024, 2, 29), 1)).toEqual(d(2024, 3, 1));
    expect(addDays(d(2023, 2, 28), 1)).toEqual(d(2023, 3, 1));
    expect(planCalendar(d(2024, 2, 29), d(2024, 3, 1)).flipMonth).toBe(true);
  });

  it("clamps the day when adding months and supports going backwards", () => {
    expect(addMonths(d(2024, 1, 31), 1)).toEqual(d(2024, 2, 29));
    expect(addMonths(d(2026, 12, 15), 1)).toEqual(d(2027, 1, 15));
    expect(addMonths(d(2026, 1, 15), -1)).toEqual(d(2025, 12, 15));
    expect(planCalendar(d(2027, 1, 1), d(2026, 12, 31)).direction).toBe(-1);
  });

  it("reports no transition for the same date", () => {
    expect(planCalendar(d(2026, 1, 1), d(2026, 1, 1)).kind).toBe("none");
  });
});

describe("calendar helpers", () => {
  it("computes ISO weeks across year boundaries", () => {
    expect(isoWeek({ year: 2026, month: 1, day: 1 })).toBe(1);
    expect(isoWeek({ year: 2024, month: 12, day: 30 })).toBe(1);
    expect(isoWeek({ year: 2021, month: 1, day: 3 })).toBe(53);
    expect(isoWeek({ year: 2026, month: 11, day: 16 })).toBe(47);
  });
  it("computes day of year and weekday", () => {
    expect(dayOfYear({ year: 2024, month: 12, day: 31 })).toBe(366);
    expect(dayOfYear({ year: 2026, month: 12, day: 31 })).toBe(365);
    expect(weekdayOf({ year: 2026, month: 11, day: 16 })).toBe(1);
  });
});
