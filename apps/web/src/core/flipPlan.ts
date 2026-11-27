// Pure planning of split-flap clock transitions (no DOM) so the sequencing is unit-testable.
export type Slot = "h10" | "h1" | "m10" | "m1";
export type TransitionKind = "none" | "minute" | "hour" | "midnight";

export interface DigitFlip {
  slot: Slot;
  from: string;
  to: string;
  /** Position in the cascade: 0 flips first. */
  order: number;
}

export interface ClockFlipPlan {
  kind: TransitionKind;
  flips: DigitFlip[];
}

export interface HM {
  hour: number;
  minute: number;
}

const SLOTS: Slot[] = ["m1", "m10", "h1", "h10"]; // cascade from the lowest digit upward

/** Four display characters; in 12 h mode hours 1–9 have a blank tens digit. */
export function clockDigits(t: HM, format: "12" | "24"): Record<Slot, string> {
  let h = t.hour;
  if (format === "12") h = h % 12 === 0 ? 12 : h % 12;
  const hs = String(h).padStart(2, "0");
  const ms = String(t.minute).padStart(2, "0");
  return {
    h10: format === "12" && h < 10 ? "" : hs[0]!,
    h1: hs[1]!,
    m10: ms[0]!,
    m1: ms[1]!,
  };
}

export function planClockFlip(prev: HM | null, next: HM, format: "12" | "24"): ClockFlipPlan {
  if (!prev || (prev.hour === next.hour && prev.minute === next.minute)) return { kind: "none", flips: [] };
  const a = clockDigits(prev, format);
  const b = clockDigits(next, format);
  const flips: DigitFlip[] = [];
  for (const slot of SLOTS) {
    if (a[slot] !== b[slot]) flips.push({ slot, from: a[slot], to: b[slot], order: flips.length });
  }
  const midnight = next.hour === 0 && next.minute === 0;
  const kind: TransitionKind = midnight ? "midnight" : prev.hour !== next.hour ? "hour" : "minute";
  return { kind, flips };
}

/** AM/PM indicator flips when the half-day changes (12 h mode). */
export const meridiemChanged = (prev: HM | null, next: HM) => !!prev && prev.hour < 12 !== next.hour < 12;

/** Cascade delay for a flip: slower, wider ripple for hour/midnight changes. */
export function flipDelayMs(kind: TransitionKind, order: number, staggerMs: number): number {
  const factor = kind === "midnight" ? 1.6 : kind === "hour" ? 1.25 : 1;
  return Math.round(order * staggerMs * factor);
}
