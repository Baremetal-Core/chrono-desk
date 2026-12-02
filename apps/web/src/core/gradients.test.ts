import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_WIDGETS } from "@chrono-desk/shared";
import { clearGradients, cycleRound, gradientOf, mixGradients } from "./gradients";

describe("card gradients", () => {
  it("Mix gives every card a different preset, and a new combination each round", () => {
    const six = [...DEFAULT_DASHBOARD_WIDGETS, { id: "e", type: "energy" as const, width: 3, options: { chart: "day" } }];
    const a = mixGradients(six, 1).map(gradientOf);
    expect(new Set(a).size).toBe(six.length);
    expect(mixGradients(six, 2).map(gradientOf)).not.toEqual(a);
    // Other options survive, and Default removes only the gradient.
    const mixed = mixGradients(six, 3);
    expect(mixed.at(-1)!.options.chart).toBe("day");
    expect(clearGradients(mixed).map(gradientOf).every((g) => g === null)).toBe(true);
    expect(clearGradients(mixed).at(-1)!.options).toEqual({ chart: "day" });
  });
  it("ignores unknown gradient names", () => {
    expect(gradientOf({ id: "x", type: "clock", width: 7, options: { gradient: "nope" } })).toBeNull();
  });
  it("cycles on local time: hourly turns on the hour, daily at local midnight", () => {
    const at = (day: number, hour: number, minute: number) => ({ year: 2026, month: 12, day, hour, minute });
    expect(cycleRound(at(2, 9, 59), 60)).not.toBe(cycleRound(at(2, 10, 0), 60));
    expect(cycleRound(at(2, 10, 0), 60)).toBe(cycleRound(at(2, 10, 59), 60));
    expect(cycleRound(at(2, 0, 0), 1440)).toBe(cycleRound(at(2, 23, 59), 1440));
    expect(cycleRound(at(2, 23, 59), 1440)).not.toBe(cycleRound(at(3, 0, 0), 1440));
  });
});
