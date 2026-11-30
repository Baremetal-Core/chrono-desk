import { useSyncExternalStore } from "react";

/** default = no correction; dex-3x2 = preset for DeX 1920×1080 on a 1920×1280 panel; custom = calibrated factor. */
export type DisplayProfile = "default" | "dex-3x2" | "custom";

const KEY = "chrono-desk-display-profile";
const FACTOR_KEY = "chrono-desk-display-fix-y";

/** DeX outputs 1920×1080 but the panel is 1920×1280, so the picture is stretched vertically by 1280/1080. */
export const DEX_SCALE_Y = 1080 / 1280;
export const FIX_Y_MIN = 0.7;
export const FIX_Y_MAX = 1.3;

const listeners = new Set<() => void>();
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
};

export function getDisplayProfile(): DisplayProfile {
  const v = read(KEY);
  return v === "dex-3x2" || v === "custom" ? v : "default";
}

export function setDisplayProfile(profile: DisplayProfile): void {
  write(KEY, profile);
}

/** The calibrated vertical factor (used by the custom profile); defaults to the DeX preset. */
export function getCustomFixY(): number {
  const n = Number(read(FACTOR_KEY));
  return Number.isFinite(n) && n >= FIX_Y_MIN && n <= FIX_Y_MAX ? n : DEX_SCALE_Y;
}

export function setCustomFixY(v: number): void {
  write(FACTOR_KEY, String(Math.min(FIX_Y_MAX, Math.max(FIX_Y_MIN, Math.round(v * 1000) / 1000))));
}

/** Vertical pre-compensation factor applied to the whole app (1 = none). */
export function fixYOf(profile: DisplayProfile, custom: number): number {
  return profile === "dex-3x2" ? DEX_SCALE_Y : profile === "custom" ? custom : 1;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function useDisplayProfile(): DisplayProfile {
  return useSyncExternalStore(subscribe, getDisplayProfile);
}

export function useCustomFixY(): number {
  return useSyncExternalStore(subscribe, getCustomFixY);
}

export function useFixY(): number {
  return fixYOf(useDisplayProfile(), useCustomFixY());
}
