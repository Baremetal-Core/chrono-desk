import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { defaultSharedConfig, type SharedConfig } from "@chrono-desk/shared";
import { api } from "./api";

const CACHE_KEY = "chrono-desk.shared.v1";

export interface SharedState {
  config: SharedConfig;
  /** "ok" once loaded from the server this session, "offline" while using the cached copy. */
  status: "loading" | "ok" | "offline";
  save: (patch: Partial<SharedConfig>) => Promise<void>;
  /** Adopt a config pushed by the server (another display changed it). */
  apply: (config: SharedConfig) => void;
}

const Ctx = createContext<SharedState | null>(null);

function cached(): SharedConfig {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return { ...defaultSharedConfig(), ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return defaultSharedConfig();
}

export function SharedProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<SharedConfig>(cached);
  const [status, setStatus] = useState<SharedState["status"]>("loading");
  const retry = useRef(2000);
  const latest = useRef(config);
  latest.current = config;

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const pull = async () => {
      try {
        const r = await fetch("/api/config", { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(String(r.status));
        const c = (await r.json()) as SharedConfig;
        if (stop) return;
        setConfig(c);
        localStorage.setItem(CACHE_KEY, JSON.stringify(c));
        setStatus("ok");
        retry.current = 2000;
        timer = setTimeout(pull, 5 * 60_000); // pick up changes made from other displays
      } catch {
        if (stop) return;
        setStatus("offline");
        retry.current = Math.min(retry.current * 2, 60_000);
        timer = setTimeout(pull, retry.current);
      }
    };
    void pull();
    const online = () => {
      clearTimeout(timer);
      void pull();
    };
    window.addEventListener("online", online);
    return () => {
      stop = true;
      clearTimeout(timer);
      window.removeEventListener("online", online);
    };
  }, []);

  const apply = useCallback((c: SharedConfig) => {
    setConfig(c);
    setStatus("ok");
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(c));
    } catch {
      /* ignore */
    }
  }, []);

  const save = useCallback(
    async (patch: Partial<SharedConfig>) => apply(await api<SharedConfig>("/api/config", { method: "PUT", body: { ...latest.current, ...patch } })),
    [apply],
  );

  const value = useMemo(() => ({ config, status, save, apply }), [config, status, save, apply]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useShared(): SharedState {
  const v = useContext(Ctx);
  if (!v) throw new Error("SharedProvider missing");
  return v;
}
