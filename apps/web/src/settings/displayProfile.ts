import { useSyncExternalStore } from "react";

export type DisplayProfile = "default" | "dex-3x2";

const KEY = "chrono-desk-display-profile";

/** DeX outputs 1920×1080 but the panel is 1920×1280, so the picture is stretched vertically by 1280/1080. */
export const DEX_SCALE_Y = 1080 / 1280;

const listeners = new Set<() => void>();

export function getDisplayProfile(): DisplayProfile {
  try {
    return localStorage.getItem(KEY) === "dex-3x2" ? "dex-3x2" : "default";
  } catch {
    return "default";
  }
}

export function setDisplayProfile(profile: DisplayProfile): void {
  try {
    localStorage.setItem(KEY, profile);
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}

export function useDisplayProfile(): DisplayProfile {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    getDisplayProfile,
  );
}
