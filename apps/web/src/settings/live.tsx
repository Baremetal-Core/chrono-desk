import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HaStatus, InfraPayload, MediaPayload, SharedConfig } from "@chrono-desk/shared";
import { api } from "./api";
import { useShared } from "./shared";

export interface LiveState {
  /** Latest Home Assistant status pushed by the server (or polled while the stream is down). */
  ha: HaStatus | null;
  /** Monitored machines, pushed after every server-side check (every 30 s). */
  infra: InfraPayload | null;
  /** Media sources (Home Assistant players, Android companions), pushed on every change. */
  media: MediaPayload | null;
  /** True while the event stream is open. */
  streaming: boolean;
  /** Fetch the Home Assistant status now (e.g. right after a command). */
  refreshHa: () => void;
}

const Ctx = createContext<LiveState | null>(null);
const POLL_MS = 5000;

/**
 * One `EventSource` (`/api/stream`) per display: Home Assistant states and shared-config changes arrive as they
 * happen. The stream is closed while the page is hidden and reopened when it is visible again; while it is down,
 * Home Assistant is polled instead.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { apply } = useShared();
  const [ha, setHa] = useState<HaStatus | null>(null);
  const [infra, setInfra] = useState<InfraPayload | null>(null);
  const [media, setMedia] = useState<MediaPayload | null>(null);
  const [streaming, setStreaming] = useState(false);
  const streamingRef = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;

  const refreshHa = useCallback(() => {
    void api<HaStatus>("/api/ha")
      .then(setHa)
      .catch(() => undefined);
    void api<InfraPayload>("/api/infra")
      .then(setInfra)
      .catch(() => undefined);
    void api<MediaPayload>("/api/media")
      .then(setMedia)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let es: EventSource | null = null;
    let reopen: ReturnType<typeof setTimeout> | undefined;
    const mark = (v: boolean) => {
      streamingRef.current = v;
      setStreaming(v);
    };
    const open = () => {
      if (es || document.hidden || typeof EventSource === "undefined") return;
      const s = new EventSource("/api/stream");
      es = s;
      s.onopen = () => mark(true);
      s.addEventListener("ha", (e) => setHa(JSON.parse((e as MessageEvent).data) as HaStatus));
      s.addEventListener("config", (e) => applyRef.current(JSON.parse((e as MessageEvent).data) as SharedConfig));
      s.addEventListener("infra", (e) => setInfra(JSON.parse((e as MessageEvent).data) as InfraPayload));
      s.addEventListener("media", (e) => setMedia(JSON.parse((e as MessageEvent).data) as MediaPayload));
      s.onerror = () => {
        mark(false);
        // The browser retries by itself, except after an HTTP error (e.g. 503): then try again later.
        if (s.readyState === EventSource.CLOSED) {
          es = null;
          clearTimeout(reopen);
          reopen = setTimeout(open, 15_000);
        }
      };
    };
    const close = () => {
      clearTimeout(reopen);
      es?.close();
      es = null;
      mark(false);
    };
    const onVisibility = () => (document.hidden ? close() : (open(), refreshHa()));

    refreshHa();
    open();
    const poll = setInterval(() => {
      if (!streamingRef.current && !document.hidden) refreshHa();
    }, POLL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      close();
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshHa]);

  const value = useMemo(() => ({ ha, infra, media, streaming, refreshHa }), [ha, infra, media, streaming, refreshHa]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLive(): LiveState {
  const v = useContext(Ctx);
  if (!v) throw new Error("LiveProvider missing");
  return v;
}
