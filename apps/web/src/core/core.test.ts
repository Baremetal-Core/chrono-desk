import { describe, expect, it } from "vitest";
import { daysToTet, fromSolar, yearName } from "./lunar";
import { moonAt } from "./moon";
import { paletteForMinute, nightPalette, mixIndex } from "./palette";
import { gmtOffset, partsIn, zoneLabel } from "./time";
import { holidayOn, tetDay } from "./holidays";

describe("lunar", () => {
  it("finds Tết (1/1) on the right solar dates", () => {
    const tets: [number, number, number][] = [
      [10, 2, 2024],
      [29, 1, 2025],
      [17, 2, 2026],
      [6, 2, 2027],
    ];
    for (const [d, m, y] of tets) {
      expect(fromSolar(d, m, y)).toEqual({ day: 1, month: 1, year: y, leap: false });
    }
  });

  it("matches the reference screenshots", () => {
    expect(fromSolar(16, 11, 2026)).toEqual({ day: 8, month: 10, year: 2026, leap: false });
  });

  it("day before Tết belongs to the previous lunar year", () => {
    const l = fromSolar(16, 2, 2026);
    expect(l.year).toBe(2025);
    expect(l.month).toBe(12);
  });

  it("handles a leap month (2025 has a leap 6th month)", () => {
    const leapDays = [];
    for (let d = 1; d <= 120; d++) {
      const t = new Date(Date.UTC(2025, 5, d));
      const l = fromSolar(t.getUTCDate(), t.getUTCMonth() + 1, t.getUTCFullYear());
      if (l.leap) leapDays.push(l);
    }
    expect(leapDays.length).toBeGreaterThanOrEqual(29);
    expect(leapDays.every((l) => l.month === 6)).toBe(true);
  });

  it("counts days to Tết", () => {
    expect(daysToTet(17, 2, 2026)).toBe(0);
    expect(daysToTet(16, 2, 2026)).toBe(1);
    expect(daysToTet(18, 2, 2026)).toBeGreaterThan(340);
  });

  it("names years with can chi", () => {
    expect(yearName(2026)).toBe("Bính Ngọ");
    expect(yearName(2027)).toBe("Đinh Mùi");
    expect(yearName(2024)).toBe("Giáp Thìn");
  });

  it("works through the whole table range without gaps", () => {
    let prev = fromSolar(1, 1, 1901);
    for (let i = 1; i < 366 * 3; i++) {
      const t = new Date(Date.UTC(1901, 0, 1 + i));
      const cur = fromSolar(t.getUTCDate(), t.getUTCMonth() + 1, t.getUTCFullYear());
      const nextDay = cur.day === prev.day + 1 && cur.month === prev.month && cur.leap === prev.leap;
      const newMonth = cur.day === 1;
      expect(nextDay || newMonth).toBe(true);
      prev = cur;
    }
  });
});

describe("holidays", () => {
  it("finds solar and lunar holidays", () => {
    expect(holidayOn(1, 1, fromSolar(1, 1, 2026))?.vi).toBe("Tết Dương lịch");
    const trungThu = fromSolar(6, 10, 2025);
    expect(holidayOn(6, 10, trungThu)?.vi).toBe("Trung Thu");
    expect(tetDay(fromSolar(18, 2, 2026))).toBe(2);
  });
});

describe("moon", () => {
  it("is full on 2000-01-21 and new on 2000-01-06", () => {
    expect(moonAt(Date.UTC(2000, 0, 21, 4, 40)).lit).toBeGreaterThan(0.99);
    expect(moonAt(Date.UTC(2000, 0, 6, 18, 14)).lit).toBeLessThan(0.01);
  });
});

describe("palette", () => {
  it("uses the day palette at noon and blends smoothly", () => {
    expect(paletteForMinute(12 * 60)).toEqual({ top: "rgb(255 225 0)", bottom: "rgb(255 90 0)" });
    expect(paletteForMinute(3 * 60)).toEqual(nightPalette());
    expect(paletteForMinute(7 * 60)).not.toEqual(paletteForMinute(7 * 60 + 30));
  });
});

describe("partsIn", () => {
  it("converts to the requested zone", () => {
    expect(partsIn(Date.UTC(2026, 0, 1, 0, 0), "Asia/Ho_Chi_Minh")).toMatchObject({ year: 2026, month: 1, day: 1, hour: 7, weekday: 4 });
    expect(partsIn(Date.UTC(2026, 11, 31, 18, 0), "Asia/Ho_Chi_Minh")).toMatchObject({ year: 2027, month: 1, day: 1, hour: 1 });
  });
});

describe("mix rotation", () => {
  it("advances every N minutes, wraps, and is identical for the same instant", () => {
    expect(mixIndex(0, 5, 3)).toBe(0);
    expect(mixIndex(4, 5, 3)).toBe(0);
    expect(mixIndex(5, 5, 3)).toBe(1);
    expect(mixIndex(15, 5, 3)).toBe(0);
    expect(mixIndex(1_000_000, 5, 6)).toBe(mixIndex(1_000_000, 5, 6));
    expect(mixIndex(7, 0, 3)).toBe(1); // an invalid period behaves like 1 minute
    expect(mixIndex(7, 5, 0)).toBe(0); // no items: never NaN
  });
});

describe("time zone labels", () => {
  it("formats the zone name and its current GMT offset", () => {
    expect(zoneLabel("Asia/Ho_Chi_Minh")).toBe("Asia / Ho Chi Minh");
    expect(zoneLabel("America/Argentina/Buenos_Aires")).toBe("America / Argentina / Buenos Aires");
    expect(gmtOffset("Asia/Ho_Chi_Minh", Date.UTC(2026, 10, 30))).toBe("GMT+7");
    expect(gmtOffset("Asia/Kolkata", Date.UTC(2026, 10, 30))).toBe("GMT+5:30");
    // Offsets follow daylight saving time.
    expect(gmtOffset("Europe/Berlin", Date.UTC(2026, 0, 15))).toBe("GMT+1");
    expect(gmtOffset("Europe/Berlin", Date.UTC(2026, 6, 15))).toBe("GMT+2");
    expect(gmtOffset("Not/AZone", 0)).toBe("");
  });
});
