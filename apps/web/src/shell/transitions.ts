import type { TargetAndTransition } from "motion/react";
import type { TransitionId } from "../settings/device";

export type Concrete = Exclude<TransitionId, "mix">;
export interface Nav {
  /** x = sideways between screens, y = launcher open/close. */
  axis: "x" | "y";
  /** 1 = forward (new screen arrives from the right / below), -1 = backward. */
  dir: 1 | -1;
  kind: Concrete;
}

const MIX: Concrete[] = ["slide", "fade", "zoom", "flip"];
let last: Concrete | null = null;

/** Resolves "mix" to a concrete style, never the same one twice in a row. */
export function pickTransition(id: TransitionId): Concrete {
  if (id !== "mix") return id;
  const options = MIX.filter((k) => k !== last);
  last = options[Math.floor(Math.random() * options.length)]!;
  return last;
}

/** Off-screen state for a layer that is entering or leaving. */
export function layerOff(n: Nav, entering: boolean): TargetAndTransition {
  const sign = entering ? n.dir : (-n.dir as 1 | -1);
  if (n.axis === "y") return { opacity: 0, y: sign * 90, scale: 0.97 };
  switch (n.kind) {
    case "fade":
      return { opacity: 0 };
    case "zoom":
      return { opacity: 0, scale: sign > 0 ? 0.88 : 1.12 };
    case "flip":
      return { opacity: 0, rotateY: sign * 70, transformPerspective: 1800 };
    case "slide":
    default:
      return { x: sign > 0 ? "100%" : "-100%" };
  }
}

export const layerOn: TargetAndTransition = { opacity: 1, x: 0, y: 0, scale: 1, rotateY: 0, transformPerspective: 1800 };
