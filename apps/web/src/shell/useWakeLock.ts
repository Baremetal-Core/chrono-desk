import { useEffect, useSyncExternalStore } from "react";

export type WakeState = "off" | "active" | "released" | "unsupported" | "error";
export interface WakeStatus {
  state: WakeState;
  error?: string;
}

let status: WakeStatus = { state: "off" };
const listeners = new Set<() => void>();
const set = (s: WakeStatus) => {
  status = s;
  listeners.forEach((l) => l());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const useWakeStatus = () => useSyncExternalStore(subscribe, () => status);

/**
 * Holds a Screen Wake Lock while `want` is true. Re-acquires after the browser releases it
 * (tab hidden, power saver) once the page is visible again, and reports errors instead of throwing.
 */
export function useWakeLock(want: boolean) {
  useEffect(() => {
    if (!want) {
      set({ state: "off" });
      return;
    }
    if (!("wakeLock" in navigator) || !window.isSecureContext) {
      set({ state: "unsupported" });
      return;
    }
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const acquire = async () => {
      if (cancelled || document.hidden || sentinel) return;
      try {
        const s = await navigator.wakeLock.request("screen");
        if (cancelled) {
          void s.release();
          return;
        }
        sentinel = s;
        set({ state: "active" });
        s.addEventListener("release", () => {
          sentinel = null;
          if (cancelled) return;
          set({ state: "released" });
          retry = setTimeout(acquire, 1500);
        });
      } catch (e) {
        set({ state: "error", error: e instanceof Error ? e.message : String(e) });
        retry = setTimeout(acquire, 30_000);
      }
    };
    const onVisible = () => {
      if (!document.hidden) void acquire();
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release();
      sentinel = null;
    };
  }, [want]);
}
