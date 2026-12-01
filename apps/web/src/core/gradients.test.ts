import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_WIDGETS } from "@chrono-desk/shared";
import { clearGradients, gradientOf, mixGradients } from "./gradients";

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
});
