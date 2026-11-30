import type { CSSProperties } from "react";
import { Flap } from "../animation/Flap";
import { profileVars, useAnimation } from "../animation/profiles";
import { clockDigits } from "../core/flipPlan";
import type { Palette } from "../core/palette";
import s from "./widgets.module.css";

/**
 * Dashboard flip clock: hours and minutes each on one wide card. Minutes flip first, then hours.
 * Digits are white per the dashboard design; the palette tint applies only when `tint` is requested.
 */
export function PairFlip({ hour, minute, format, palette, tint = false }: { hour: number; minute: number; format: "12" | "24"; palette: Palette; tint?: boolean }) {
  const anim = useAnimation();
  const d = clockDigits({ hour, minute }, format);
  const style = { ...profileVars(anim), ...(tint ? { "--tint-top": palette.top, "--tint-bottom": palette.bottom } : {}) } as CSSProperties;
  return (
    <div className={s.pairFlip} style={style} role="img" aria-label={`${d.h10}${d.h1}:${d.m10}${d.m1}`}>
      <Flap value={`${d.h10}${d.h1}`} delayMs={anim.staggerMs * 2} durationMs={anim.flipMs} />
      <div className={s.pairColon} aria-hidden>
        <i />
        <i />
      </div>
      <Flap value={`${d.m10}${d.m1}`} durationMs={anim.flipMs} />
    </div>
  );
}
