import type { CSSProperties } from "react";
import { Flap } from "../animation/Flap";
import { profileVars, useAnimation } from "../animation/profiles";
import { clockDigits } from "../core/flipPlan";
import { pad2 } from "../core/format";
import { useSecond } from "../core/ticker";
import type { Palette } from "../core/palette";
import s from "./widgets.module.css";

function Colon() {
  return (
    <div className={s.pairColon} aria-hidden>
      <i />
      <i />
    </div>
  );
}

/** Ticks on its own so the hour and minute cards don't re-render every second. */
function SecondsFlap({ durationMs }: { durationMs: number }) {
  return <Flap value={pad2(useSecond() % 60)} durationMs={Math.min(durationMs, 600)} />;
}

/**
 * Dashboard flip clock: hours and minutes (and optionally seconds) each on one wide card; minutes flip first.
 * Digits are white per the dashboard design; the palette tint applies only when `tint` is requested.
 */
export function PairFlip({ hour, minute, format, palette, tint = false, seconds = false }: { hour: number; minute: number; format: "12" | "24"; palette: Palette; tint?: boolean; seconds?: boolean }) {
  const anim = useAnimation();
  const d = clockDigits({ hour, minute }, format);
  const style = { ...profileVars(anim), ...(tint ? { "--tint-top": palette.top, "--tint-bottom": palette.bottom } : {}) } as CSSProperties;
  return (
    <div className={s.pairFlip} data-seconds={seconds} style={style} role="img" aria-label={`${d.h10}${d.h1}:${d.m10}${d.m1}`}>
      <Flap value={`${d.h10}${d.h1}`} delayMs={anim.staggerMs * 2} durationMs={anim.flipMs} />
      <Colon />
      <Flap value={`${d.m10}${d.m1}`} durationMs={anim.flipMs} />
      {seconds && (
        <>
          <Colon />
          <SecondsFlap durationMs={anim.flipMs} />
        </>
      )}
    </div>
  );
}
