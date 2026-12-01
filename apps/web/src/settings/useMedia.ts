import { useCallback, useEffect, useState } from "react";
import type { MediaCommand, MediaState } from "@chrono-desk/shared";
import { useSecond } from "../core/ticker";
import { api } from "./api";
import { useLive } from "./live";

/** Position now, extrapolated from the last report while playing (never beyond the duration). */
export function livePosition(m: Pick<MediaState, "status" | "positionSec" | "positionAt" | "durationSec">, now: number): number | null {
  if (m.positionSec == null) return null;
  const run = m.status === "playing" && m.positionAt ? (now - m.positionAt) / 1000 : 0;
  const p = m.positionSec + Math.max(0, run);
  return m.durationSec != null ? Math.min(p, m.durationSec) : p;
}

/** Seconds-precision position for a progress bar; re-renders once per second only where it is used. */
export function usePosition(m: MediaState | null): number | null {
  const s = useSecond();
  return m ? livePosition(m, s * 1000) : null;
}

/** Sends a media command; `busy` is true while it is in flight, `error` holds a refusal for a few seconds. */
export function useMediaCommand() {
  const { refreshHa, streaming } = useLive();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);
  const send = useCallback(
    async (cmd: MediaCommand) => {
      setBusy(true);
      setError(null);
      try {
        await api("/api/media/command", { method: "POST", body: cmd });
        if (!streaming) setTimeout(refreshHa, 600);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [streaming, refreshHa],
  );
  return { send, busy, error };
}

/** Accent colours from the artwork (average of vivid pixels, plus a darker shade), for subtle tinting. */
const accentCache = new Map<string, [string, string] | null>();

export function useArtAccent(url: string | null): [string, string] | null {
  // Cached per artwork and kept while the next one is measured, so the card never blinks back to the default
  // colours when the player re-renders or the art URL changes.
  const [accent, setAccent] = useState<[string, string] | null>(() => (url ? (accentCache.get(url) ?? null) : null));
  useEffect(() => {
    if (!url) return setAccent(null);
    if (accentCache.has(url)) return setAccent(accentCache.get(url)!);
    let stop = false;
    const img = new Image();
    img.onload = () => {
      if (stop) return;
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 24;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        let r = 0, gg = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const [R, G, B] = [d[i]!, d[i + 1]!, d[i + 2]!];
          const max = Math.max(R, G, B), min = Math.min(R, G, B);
          if (max < 40 || max - min < 30) continue; // skip dark and grey pixels
          r += R; gg += G; b += B; n++;
        }
        if (!n) return void (accentCache.set(url, null), setAccent(null));
        const [R, G, B] = [r / n, gg / n, b / n].map(Math.round) as [number, number, number];
        const v: [string, string] = [`rgb(${R} ${G} ${B})`, `rgb(${Math.round(R * 0.45)} ${Math.round(G * 0.45)} ${Math.round(B * 0.45)})`];
        if (accentCache.size > 50) accentCache.clear();
        accentCache.set(url, v);
        setAccent(v);
      } catch {
        /* image not readable: keep the default colours */
      }
    };
    img.src = url;
    return () => {
      stop = true;
    };
  }, [url]);
  return accent;
}
