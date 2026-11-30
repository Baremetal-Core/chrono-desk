import { useEffect, useState, type ReactNode } from "react";
import { AnimationProvider, profileVars, useAnimation } from "../animation/profiles";
import { useDevice } from "../settings/device";
import { useShared } from "../settings/shared";
import { useClockMinute } from "../faces/useClock";
import { DEX_SCALE_Y, useDisplayProfile } from "../settings/displayProfile";
import styles from "./Stage.module.css";

export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

/** Layout viewport size; in DeX mode it is taller by 1/DEX_SCALE_Y so the later scaleY brings it back to the real screen. */
function useScale(fixY: number) {
  const calc = () => {
    const h = innerHeight / fixY;
    return { scale: Math.min(innerWidth / DESIGN_W, h / DESIGN_H), h };
  };
  const [v, setV] = useState(calc);
  useEffect(() => {
    const on = () => setV(calc());
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [fixY]);
  return v;
}

/** Subtle periodic drift of the whole picture to avoid static image retention. */
export function usePixelShift(enabled: boolean) {
  const [o, setO] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (!enabled) {
      setO({ x: 0, y: 0 });
      return;
    }
    const id = setInterval(() => setO({ x: Math.round((Math.random() - 0.5) * 14), y: Math.round((Math.random() - 0.5) * 14) }), 3 * 60_000);
    return () => clearInterval(id);
  }, [enabled]);
  return o;
}

function Inner({ children }: { children: ReactNode }) {
  const clock = useClockMinute();
  const anim = useAnimation();
  const profile = useDisplayProfile();
  const fixY = profile === "dex-3x2" ? DEX_SCALE_Y : 1;
  const { h } = useScale(fixY);
  return (
    <div
      className={styles.outer}
      data-night={clock.night}
      style={{
        ...profileVars(anim),
        background: clock.night ? "#000" : "var(--bg)",
        ...(fixY !== 1 && { inset: "auto", top: 0, left: 0, width: "100vw", height: h, transform: `scaleY(${fixY})`, transformOrigin: "top left" }),
      }}
    >
      {children}
    </div>
  );
}

/** Legacy immersive apps retain their original canvas while the dashboard uses the viewport. */
export function ImmersiveStage({ children }: { children: ReactNode }) {
  const dev = useDevice();
  const profile = useDisplayProfile();
  const { scale } = useScale(profile === "dex-3x2" ? DEX_SCALE_Y : 1);
  const shift = usePixelShift(dev.pixelShift);
  return (
    <div
      className={styles.stage}
      style={{
        width: DESIGN_W,
        height: DESIGN_H,
        transform: `translate(-50%, -50%) translate(${shift.x}px, ${shift.y}px) scale(${scale})`,
      }}
    >
      {children}
    </div>
  );
}

export function Stage({ children }: { children: ReactNode }) {
  useShared();
  return (
    <AnimationProvider>
      <Inner>{children}</Inner>
    </AnimationProvider>
  );
}
