import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from "react";
import type { ProfileId } from "../settings/device";
import { useDevice } from "../settings/device";

export interface AnimationProfile {
  id: ProfileId;
  /** Total duration of one panel flip (ms) at speed 1. */
  flipMs: number;
  /** Gap between successive digits in a cascade (ms). */
  staggerMs: number;
  /** 0–1 amplitude of the mechanical settle bounce. */
  bounce: number;
  /** Dynamic shadows and highlights on moving panels. */
  shadows: boolean;
  /** CSS perspective distance in px. */
  perspective: number;
  /** Duration of page/app transitions (ms). */
  transitionMs: number;
  spring: { type: "spring"; stiffness: number; damping: number; mass: number };
  /** Frame cap for canvas effects. */
  fxFps: number;
  /** Ambient effects (weather particles, drifting light). */
  ambient: boolean;
}

export const PROFILES: Record<ProfileId, AnimationProfile> = {
  minimal: {
    id: "minimal",
    flipMs: 360,
    staggerMs: 0,
    bounce: 0,
    shadows: false,
    perspective: 1800,
    transitionMs: 180,
    spring: { type: "spring", stiffness: 420, damping: 42, mass: 1 },
    fxFps: 15,
    ambient: false,
  },
  balanced: {
    id: "balanced",
    flipMs: 620,
    staggerMs: 90,
    bounce: 0.5,
    shadows: true,
    perspective: 1600,
    transitionMs: 320,
    spring: { type: "spring", stiffness: 260, damping: 30, mass: 1 },
    fxFps: 24,
    ambient: true,
  },
  cinematic: {
    id: "cinematic",
    flipMs: 940,
    staggerMs: 150,
    bounce: 1,
    shadows: true,
    perspective: 1300,
    transitionMs: 520,
    spring: { type: "spring", stiffness: 150, damping: 20, mass: 1.1 },
    fxFps: 30,
    ambient: true,
  },
};

/** Profile with the speed multiplier applied to every duration. */
export function scaleProfile(p: AnimationProfile, speed: number): AnimationProfile {
  const s = Math.max(0.25, speed);
  return {
    ...p,
    flipMs: Math.round(p.flipMs / s),
    staggerMs: Math.round(p.staggerMs / s),
    transitionMs: Math.round(p.transitionMs / s),
    spring: { ...p.spring, stiffness: p.spring.stiffness * s * s },
  };
}

const Ctx = createContext<AnimationProfile>(PROFILES.balanced);

export function AnimationProvider({ children }: { children: ReactNode }) {
  const { animProfile, animSpeed } = useDevice();
  const profile = useMemo(() => {
    const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    return scaleProfile(PROFILES[reduced ? "minimal" : animProfile], animSpeed);
  }, [animProfile, animSpeed]);
  return <Ctx.Provider value={profile}>{children}</Ctx.Provider>;
}

export const useAnimation = () => useContext(Ctx);

/** CSS custom properties consumed by the flip primitives. */
export function profileVars(p: AnimationProfile): CSSProperties {
  return {
    "--flip-ms": `${p.flipMs}ms`,
    "--bounce": p.bounce,
    "--persp": `${p.perspective}px`,
    "--shadow-k": p.shadows ? 1 : 0,
  } as CSSProperties;
}

/** Delays (ms) for a staggered list of n items. */
export const stagger = (i: number, p: AnimationProfile, base = 0) => base + i * (p.staggerMs || 30) * 0.5;
