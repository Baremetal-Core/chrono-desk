import { useEffect, useState, type ReactNode } from "react";
import { AnimationProvider, profileVars, useAnimation } from "../animation/profiles";
import { useDevice } from "../settings/device";
import { useShared } from "../settings/shared";
import { useClockMinute } from "../faces/useClock";
import styles from "./Stage.module.css";

export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

function useScale() {
  const [scale, setScale] = useState(() => Math.min(innerWidth / DESIGN_W, innerHeight / DESIGN_H));
  useEffect(() => {
    const on = () => setScale(Math.min(innerWidth / DESIGN_W, innerHeight / DESIGN_H));
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return scale;
}

/** Subtle periodic drift of the whole picture to avoid static image retention. */
function usePixelShift(enabled: boolean) {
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
  const dev = useDevice();
  const clock = useClockMinute();
  const anim = useAnimation();
  const scale = useScale();
  const shift = usePixelShift(dev.pixelShift);
  return (
    <div className={styles.outer} data-night={clock.night} style={{ background: clock.night ? "#000" : "var(--bg)" }}>
      <div
        className={styles.stage}
        style={{
          ...profileVars(anim),
          width: DESIGN_W,
          height: DESIGN_H,
          transform: `translate(-50%, -50%) translate(${shift.x}px, ${shift.y}px) scale(${scale})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Fixed 1920×1080 design canvas scaled to fit any display, with animation profile and night theme applied. */
export function Stage({ children }: { children: ReactNode }) {
  useShared();
  return (
    <AnimationProvider>
      <Inner>{children}</Inner>
    </AnimationProvider>
  );
}
