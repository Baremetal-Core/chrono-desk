import { useEffect, useState } from "react";

/** Set once the user leaves full screen on purpose, so "full screen on touch" stops pulling them back in. */
let userExited = false;

export const autoFullscreenAllowed = () => !userExited;

export async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      userExited = true;
      await document.exitFullscreen();
    } else {
      userExited = false;
      await document.documentElement.requestFullscreen?.();
    }
  } catch {
    /* refused by the browser */
  }
}

export function useIsFullscreen(): boolean {
  const [on, setOn] = useState(() => typeof document !== "undefined" && !!document.fullscreenElement);
  useEffect(() => {
    const f = () => setOn(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  return on;
}
