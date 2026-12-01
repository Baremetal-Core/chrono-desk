import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EnergyHistory, deriveDaily, type DayRecord } from "../src/energyHistory.js";

const rec = (day: string, r: Partial<DayRecord>): DayRecord => ({ day, at: 0, today: null, month: null, acToday: null, acMonth: null, ...r });

describe("locally sampled energy history", () => {
  it("derives the house total from the change in the month total, and AC from its today sensor", () => {
    const out = deriveDaily([
      rec("2026-11-29", { month: 170, acToday: 3 }),
      rec("2026-11-30", { month: 176.5, acToday: 2.5 }),
      rec("2026-12-01", { month: 4, acToday: 1 }), // first of the month: the total restarts
      rec("2026-12-02", { month: 3, today: 5 }), // reset glitch: fall back to the today sensor
    ]);
    expect(out).toEqual([
      { day: "2026-11-29", totalKwh: null, acKwh: 3 }, // no previous day to subtract
      { day: "2026-11-30", totalKwh: 6.5, acKwh: 2.5 },
      { day: "2026-12-01", totalKwh: 4, acKwh: 1 },
      { day: "2026-12-02", totalKwh: 5, acKwh: null },
    ]);
  });

  it("uses the AC month total when there is no AC today sensor, and skips gaps", () => {
    const out = deriveDaily([rec("2026-11-27", { month: 150, acMonth: 60 }), rec("2026-11-29", { month: 170, acMonth: 70 }), rec("2026-11-30", { month: 175, acMonth: 72 })]);
    expect(out.map((d) => [d.totalKwh, d.acKwh])).toEqual([
      [null, null],
      [null, null], // 28th missing: no reliable subtraction
      [5, 2],
    ]);
  });

  describe("store", () => {
    let dir = "";
    afterEach(() => rm(dir, { recursive: true, force: true }));
    it("keeps the latest readings per day across restarts", async () => {
      dir = await mkdtemp(path.join(tmpdir(), "cd-eh-"));
      const h = new EnergyHistory(dir);
      await h.record("2026-11-30", 1, { today: null, month: 170, acToday: 2, acMonth: null });
      await h.record("2026-11-30", 2, { today: null, month: 171, acToday: null, acMonth: null }); // AC sensor briefly unavailable
      const again = new EnergyHistory(dir);
      await again.record("2026-12-01", 3, { today: null, month: 1.5, acToday: 0.5, acMonth: null });
      expect(await again.daily()).toEqual([
        { day: "2026-11-30", totalKwh: null, acKwh: 2 },
        { day: "2026-12-01", totalKwh: 1.5, acKwh: 0.5 },
      ]);
    });
  });
});
