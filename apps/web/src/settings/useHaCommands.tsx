import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HaAction, HaEntity, HaPurifier, HaStatus, PurifierAction } from "@chrono-desk/shared";
import { CONFIRM_TIMEOUT_MS, NOTICE_MS, commandState, entitySignature, type CommandState, type PendingCommand } from "../core/haCommand";
import { actionFor, applyIntents, confirmed, intentFor, keyOf, mergeIntent, needsSend, type Intent } from "../core/haOptimistic";
import { api } from "./api";
import { useLive } from "./live";

/** Quiet time after the last tap before a command goes out: a quick double tap cancels itself. */
export const COALESCE_MS = 220;

interface Notice {
  kind: "unconfirmed" | "failed";
  error?: string;
  at: number;
}

interface HaCommands {
  /** Home Assistant status with the user's pending wishes applied, so controls react immediately. */
  ha: HaStatus | null;
  run: (e: HaEntity, a: HaAction) => Promise<void>;
  stateOf: (id: string) => CommandState;
  /** Air purifier with pending wishes applied; `purifierBusy` while a command is unconfirmed. */
  runPurifier: (a: PurifierAction) => void;
  purifierBusy: boolean;
  purifierError: string | null;
}

type PurifierWish = Partial<Pick<HaPurifier, "power" | "mode" | "level" | "brightness" | "childLock" | "buzzer">>;
const wishOf = (a: PurifierAction): PurifierWish | null => (a.action === "resetFilter" ? null : ({ [a.action]: a.value } as PurifierWish));
const wishMet = (p: HaPurifier, w: PurifierWish) => Object.entries(w).every(([k, v]) => p[k as keyof PurifierWish] === v);

const Ctx = createContext<HaCommands | null>(null);

/**
 * One command queue for the whole app, so a tap in flight survives switching between the dashboard and the Home app.
 * Predictable actions (on/off, brightness, temperature, mode) are optimistic: shown at once, coalesced per entity,
 * sent as explicit values (never "toggle", which would invert a stale state) one at a time, and reconciled with the
 * state Home Assistant reports. Unconfirmed or refused wishes revert to the reported state with a notice.
 * Other actions (scenes, scripts, media players) keep the classic pending → confirmed flow.
 */
export function HaCommandsProvider({ children }: { children: ReactNode }) {
  const { ha, streaming, refreshHa } = useLive();
  const [intents, setIntents] = useState<Record<string, Intent>>({});
  const [notices, setNotices] = useState<Record<string, Notice>>({});
  const [pending, setPending] = useState<Record<string, PendingCommand>>({});
  const [now, setNow] = useState(Date.now);

  const intentsRef = useRef(intents);
  intentsRef.current = intents;
  const haRef = useRef(ha);
  haRef.current = ha;
  const inFlight = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;

  const actual = (id: string) => haRef.current?.entities.find((e) => e.id === id);
  const notice = (id: string, n: Omit<Notice, "at">) => setNotices((m) => ({ ...m, [id]: { ...n, at: Date.now() } }));
  const drop = (key: string) =>
    setIntents((m) => {
      if (!(key in m)) return m;
      const { [key]: _, ...rest } = m;
      return rest;
    });

  const send = useCallback(async (key: string) => {
    if (inFlight.current.has(key)) return; // re-checked when the current command finishes
    const it = intentsRef.current[key];
    if (!it) return;
    if (!needsSend(it, actual(it.id))) {
      if (!it.sent) drop(key); // the burst of taps ended where Home Assistant already is
      return;
    }
    inFlight.current.add(key);
    const sentPatch = it.patch;
    setIntents((m) => (m[key] ? { ...m, [key]: { ...m[key]!, sent: sentPatch } } : m));
    intentsRef.current = { ...intentsRef.current, [key]: { ...it, sent: sentPatch } };
    try {
      await api("/api/ha/action", { method: "POST", body: actionFor(it) });
      if (!streamingRef.current) [300, 1200].forEach((ms) => setTimeout(refreshHa, ms));
    } catch (err) {
      drop(key);
      notice(it.id, { kind: "failed", error: err instanceof Error ? err.message : String(err) });
    } finally {
      inFlight.current.delete(key);
      if (intentsRef.current[key]) void send(key); // the wish changed while this command was in flight
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Reconcile with reported states.
  useEffect(() => {
    for (const [key, it] of Object.entries(intents)) if (confirmed(it, actual(it.id), inFlight.current.has(key))) drop(key);
  }, [ha, intents]); // eslint-disable-line react-hooks/exhaustive-deps

  // Timeouts and notice expiry, once a second while anything is outstanding.
  const busy = Object.keys(intents).length + Object.keys(notices).length + Object.keys(pending).length > 0;
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      for (const [key, it] of Object.entries(intentsRef.current)) {
        if (t - it.changedAt > CONFIRM_TIMEOUT_MS && !inFlight.current.has(key)) {
          drop(key);
          notice(it.id, { kind: "unconfirmed" });
        }
      }
      setNotices((m) => {
        const keep = Object.entries(m).filter(([, n]) => t - n.at < NOTICE_MS);
        return keep.length === Object.keys(m).length ? m : Object.fromEntries(keep);
      });
      setPending((p) => {
        const keep = Object.entries(p).filter(([, c]) => t - c.sentAt < CONFIRM_TIMEOUT_MS + NOTICE_MS);
        return keep.length === Object.keys(p).length ? p : Object.fromEntries(keep);
      });
    }, 1000);
    return () => clearInterval(id);
  }, [busy]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Purifier: one wish per control, shown at once, dropped once reported (or after the confirmation timeout).
  const [pWish, setPWish] = useState<{ wish: PurifierWish; at: number } | null>(null);
  const [purifierError, setPurifierError] = useState<string | null>(null);
  useEffect(() => {
    if (pWish && ha?.purifier && wishMet(ha.purifier, pWish.wish)) setPWish(null);
  }, [ha, pWish]);
  useEffect(() => {
    if (!pWish) return;
    const id = setTimeout(() => setPWish(null), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [pWish]);
  useEffect(() => {
    if (!purifierError) return;
    const id = setTimeout(() => setPurifierError(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [purifierError]);
  const runPurifier = useCallback(
    (a: PurifierAction) => {
      const w = wishOf(a);
      if (w) setPWish((p) => ({ wish: { ...(p?.wish ?? {}), ...w }, at: Date.now() }));
      setPurifierError(null);
      api("/api/ha/purifier/action", { method: "POST", body: a })
        .then(() => !streamingRef.current && [300, 1200].forEach((ms) => setTimeout(refreshHa, ms)))
        .catch((err) => {
          setPWish(null);
          setPurifierError(err instanceof Error ? err.message : String(err));
        });
    },
    [refreshHa],
  );

  const shown = useMemo<HaStatus | null>(() => {
    if (!ha) return ha;
    const list = Object.values(intents).sort((a, b) => a.changedAt - b.changedAt);
    const purifier = ha.purifier && pWish ? { ...ha.purifier, ...pWish.wish } : ha.purifier;
    return list.length || purifier !== ha.purifier ? { ...ha, purifier, entities: list.length ? ha.entities.map((e) => applyIntents(e, list)) : ha.entities } : ha;
  }, [ha, intents, pWish]);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  const run = useCallback(
    async (e: HaEntity, a: HaAction) => {
      const current = shownRef.current?.entities.find((x) => x.id === e.id) ?? e;
      const it = intentFor(current, a, Date.now());
      if (it) {
        const key = keyOf(it.id, it.kind);
        setNotices((m) => (m[it.id] ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== it.id)) : m));
        // Power and brightness both decide whether a light is on: the newest wins.
        const rival = it.kind === "power" ? keyOf(it.id, "brightness") : it.kind === "brightness" ? keyOf(it.id, "power") : null;
        const next = { ...intentsRef.current, [key]: mergeIntent(intentsRef.current[key], it) };
        if (rival && !inFlight.current.has(rival)) delete next[rival];
        intentsRef.current = next;
        setIntents(next);
        clearTimeout(timers.current.get(key));
        timers.current.set(key, setTimeout(() => void send(key), COALESCE_MS));
        return;
      }
      const from = entitySignature(e);
      setPending((p) => ({ ...p, [e.id]: { from, sentAt: Date.now() } }));
      setNow(Date.now());
      try {
        await api("/api/ha/action", { method: "POST", body: a });
        if (!streamingRef.current) [300, 1200].forEach((ms) => setTimeout(refreshHa, ms));
      } catch (err) {
        setPending((p) => ({ ...p, [e.id]: { from, sentAt: Date.now(), error: err instanceof Error ? err.message : String(err) } }));
      }
    },
    [send, refreshHa],
  );

  const stateOf = useCallback(
    (id: string): CommandState => {
      if (Object.values(intents).some((it) => it.id === id)) return { kind: "pending" };
      const n = notices[id];
      if (n) return n.kind === "failed" ? { kind: "failed", error: n.error ?? "" } : { kind: "unconfirmed" };
      return commandState(pending[id], ha?.entities.find((x) => x.id === id), now);
    },
    [intents, notices, pending, ha, now],
  );

  const value = useMemo(() => ({ ha: shown, run, stateOf, runPurifier, purifierBusy: !!pWish, purifierError }), [shown, run, stateOf, runPurifier, pWish, purifierError]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useHaCommands(): HaCommands {
  const v = useContext(Ctx);
  if (!v) throw new Error("useHaCommands needs <HaCommandsProvider>");
  return v;
}
