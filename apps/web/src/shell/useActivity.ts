import { useEffect, useRef } from "react";

/** Tracks the last user interaction without re-rendering. Returns seconds-since-activity getter. */
export function useActivity(onActivity?: () => void) {
  const last = useRef(Date.now());
  const cb = useRef(onActivity);
  cb.current = onActivity;
  useEffect(() => {
    let lastMove = 0;
    const touch = (e: Event) => {
      const now = Date.now();
      if (e.type === "pointermove" && now - lastMove < 500) return;
      lastMove = now;
      last.current = now;
      cb.current?.();
    };
    const evts = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    evts.forEach((n) => window.addEventListener(n, touch, { passive: true }));
    return () => evts.forEach((n) => window.removeEventListener(n, touch));
  }, []);
  return () => (Date.now() - last.current) / 1000;
}
