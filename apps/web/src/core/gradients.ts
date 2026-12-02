import type { CSSProperties } from "react";
import type { DashboardWidget } from "@chrono-desk/shared";

/** Card gradient presets: three colours each (two glows and a base), blended into the theme's card colour. */
export const GRADIENTS = {
  aurora: ["#6b5cff", "#2ecc8f", "#1f3b73"],
  sunset: ["#ff7a59", "#ff3d7f", "#5b2a86"],
  ocean: ["#2ea8ff", "#1fd1c1", "#123a6b"],
  forest: ["#3fbf6f", "#a3d977", "#1d4a35"],
  ember: ["#ff9f43", "#e8505b", "#4a1f1f"],
  lavender: ["#b38cff", "#ff9ad5", "#3a2a5e"],
  citrus: ["#ffd166", "#06d6a0", "#264653"],
  slate: ["#94a3b8", "#64748b", "#1e293b"],
} as const satisfies Record<string, readonly [string, string, string]>;
export type GradientId = keyof typeof GRADIENTS;
export const GRADIENT_IDS = Object.keys(GRADIENTS) as GradientId[];

/** The card's chosen gradient, or null for the widget's own colours. */
export function gradientOf(w: DashboardWidget): GradientId | null {
  const g = w.options.gradient;
  return typeof g === "string" && g in GRADIENTS ? (g as GradientId) : null;
}

export function gradientVars(id: GradientId | null): CSSProperties {
  if (!id) return {};
  const [a, b, c] = GRADIENTS[id];
  return { "--g1": a, "--g2": b, "--g3": c } as CSSProperties;
}

/** CSS for a small preview swatch. */
export const swatch = (id: GradientId) => `linear-gradient(135deg, ${GRADIENTS[id][0]}, ${GRADIENTS[id][1]} 55%, ${GRADIENTS[id][2]})`;

/**
 * Mix: every card a different preset, neighbours never alike. `round` shifts the assignment so pressing Mix again
 * gives a new combination.
 */
export function mixGradients(widgets: DashboardWidget[], round: number): DashboardWidget[] {
  const n = GRADIENT_IDS.length;
  const step = [1, 3, 5, 7][round % 4]!; // co-prime with 8: a permutation of the presets
  return widgets.map((w, i) => ({ ...w, options: { ...w.options, gradient: GRADIENT_IDS[(round + i * step) % n] } }));
}

/** Which mix is on now when the colours change every `minutes` (counted in local time, so "daily" turns at midnight). */
export function cycleRound(local: { year: number; month: number; day: number; hour: number; minute: number }, minutes: number): number {
  return Math.floor(Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) / 60_000 / minutes);
}

export function clearGradients(widgets: DashboardWidget[]): DashboardWidget[] {
  return widgets.map((w) => {
    const { gradient: _drop, ...options } = w.options;
    return { ...w, options };
  });
}
