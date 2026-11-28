import { useCallback, useEffect, useRef, useState } from "react";

/** Polls a JSON endpoint while the component is mounted and the page is visible. Keeps the last good value. */
export function usePolling<T>(url: string, intervalMs: number, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const trigger = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled) return;
    setData(null); // a different URL means different data: do not show the previous one
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      if (document.hidden) {
        timer = setTimeout(run, intervalMs);
        return;
      }
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(Math.min(intervalMs, 10_000)) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = (await r.json()) as T;
        if (!stop) {
          setData(j);
          setError(null);
          setAt(Date.now());
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
      if (!stop) timer = setTimeout(run, intervalMs);
    };
    const wake = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        void run();
      }
    };
    trigger.current = () => {
      clearTimeout(timer);
      void run();
    };
    void run();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [url, intervalMs, enabled]);

  /** Fetch now (and restart the interval), e.g. right after an action that changes the data. */
  const refresh = useCallback(() => trigger.current(), []);
  return { data, error, at, refresh };
}
