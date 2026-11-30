import { useCallback, useEffect, useState } from "react";
import type { HaAction, HaEntity } from "@chrono-desk/shared";
import { CONFIRM_TIMEOUT_MS, NOTICE_MS, commandState, entitySignature, type CommandState, type PendingCommand } from "../core/haCommand";
import { api } from "./api";
import { useLive } from "./live";

/** Sends Home Assistant actions and reports, per entity, whether each is pending, confirmed, unconfirmed or refused. */
export function useHaCommands() {
  const { ha, streaming, refreshHa } = useLive();
  const [pending, setPending] = useState<Record<string, PendingCommand>>({});
  const [now, setNow] = useState(Date.now);

  // Re-evaluate timeouts once a second while something is outstanding.
  const busy = Object.keys(pending).length > 0;
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setPending((p) => {
        const keep = Object.entries(p).filter(([, c]) => t - c.sentAt < CONFIRM_TIMEOUT_MS + NOTICE_MS);
        return keep.length === Object.keys(p).length ? p : Object.fromEntries(keep);
      });
    }, 1000);
    return () => clearInterval(id);
  }, [busy]);

  const run = useCallback(
    async (e: HaEntity, action: HaAction) => {
      const from = entitySignature(e);
      setPending((p) => ({ ...p, [e.id]: { from, sentAt: Date.now() } }));
      setNow(Date.now());
      try {
        await api("/api/ha/action", { method: "POST", body: action });
        if (!streaming) [300, 1200].forEach((ms) => setTimeout(refreshHa, ms));
      } catch (err) {
        setPending((p) => ({ ...p, [e.id]: { from, sentAt: Date.now(), error: err instanceof Error ? err.message : String(err) } }));
      }
    },
    [streaming, refreshHa],
  );

  const stateOf = useCallback(
    (id: string): CommandState => commandState(pending[id], ha?.entities.find((x) => x.id === id), now),
    [pending, ha, now],
  );

  return { ha, run, stateOf };
}
