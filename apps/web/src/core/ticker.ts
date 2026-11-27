import { useSyncExternalStore } from "react";

// One shared, self-correcting 1 Hz ticker. It only runs while something is subscribed,
// re-aligns to the real second boundary every tick (no drift) and re-syncs when the tab
// becomes visible again, so animations stay locked to the actual system time.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let current = Math.floor(Date.now() / 1000);

function tick() {
  current = Math.floor(Date.now() / 1000);
  listeners.forEach((l) => l());
  schedule();
}

function schedule() {
  timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 2);
}

function onVisible() {
  if (!document.hidden && listeners.size) {
    clearTimeout(timer);
    tick();
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    current = Math.floor(Date.now() / 1000);
    schedule();
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

const getSecond = () => current;
const getMinute = () => Math.floor(current / 60);

/** Epoch seconds; re-renders every second. */
export const useSecond = () => useSyncExternalStore(subscribe, getSecond);
/** Epoch minutes; re-renders once a minute. */
export const useMinute = () => useSyncExternalStore(subscribe, getMinute);
