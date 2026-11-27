import { memo, useEffect, useState, type AnimationEvent, type CSSProperties } from "react";
import styles from "./Flap.module.css";

export interface FlapProps {
  value: string;
  /** Delay before this panel starts flipping (ms), used to cascade digits. */
  delayMs?: number;
  /** Flip duration (ms); 0 disables the animation. */
  durationMs: number;
  className?: string;
  style?: CSSProperties;
}

interface State {
  cur: string;
  prev: string;
  id: number;
  flipping: boolean;
}

function Half({ v, pos }: { v: string; pos: "top" | "bottom" }) {
  return (
    <div className={`${styles.half} ${pos === "top" ? styles.top : styles.bottom}`}>
      <span className={styles.ink}>{v}</span>
    </div>
  );
}

/**
 * Split-flap panel with independent upper and lower halves.
 * The top leaf falls under gravity (ease-in), the bottom leaf lands with a settle bounce.
 * Everything animates with CSS transforms/opacity; React only toggles state at start/end.
 */
export const Flap = memo(function Flap({ value, delayMs = 0, durationMs, className, style }: FlapProps) {
  const [s, setS] = useState<State>({ cur: value, prev: value, id: 0, flipping: false });

  // Derived state: react to a new value during render so there is no frame with stale content.
  if (value !== s.cur) {
    const animate = durationMs > 0 && typeof document !== "undefined" && !document.hidden;
    setS({ cur: value, prev: s.cur, id: s.id + 1, flipping: animate });
  }

  // Safety net: finish even if animationend never fires (hidden tab, interrupted animation).
  useEffect(() => {
    if (!s.flipping) return;
    const t = setTimeout(() => setS((x) => (x.id === s.id ? { ...x, prev: x.cur, flipping: false } : x)), delayMs + durationMs + 250);
    return () => clearTimeout(t);
  }, [s.flipping, s.id, delayMs, durationMs]);

  const done = (e: AnimationEvent) => {
    if (e.target === e.currentTarget) setS((x) => (x.id === s.id ? { ...x, prev: x.cur, flipping: false } : x));
  };

  const vars = { "--delay": `${delayMs}ms`, ...style } as CSSProperties;
  return (
    <div className={`${styles.flap} ${s.flipping ? styles.flipping : ""} ${className ?? ""}`} style={vars}>
      <div key={`t${s.id}`} className={`${styles.static} ${styles.staticTop}`}>
        <Half v={s.cur} pos="top" />
      </div>
      <div key={`b${s.id}`} className={`${styles.static} ${styles.staticBottom}`}>
        <Half v={s.flipping ? s.prev : s.cur} pos="bottom" />
      </div>
      {s.flipping && (
        <>
          <div key={`lt${s.id}`} className={`${styles.leaf} ${styles.leafTop}`}>
            <Half v={s.prev} pos="top" />
          </div>
          <div key={`lb${s.id}`} className={`${styles.leaf} ${styles.leafBottom}`} onAnimationEnd={done}>
            <Half v={s.cur} pos="bottom" />
          </div>
        </>
      )}
      <div className={styles.seam} />
      <i className={`${styles.pin} ${styles.pinL}`} />
      <i className={`${styles.pin} ${styles.pinR}`} />
    </div>
  );
});
