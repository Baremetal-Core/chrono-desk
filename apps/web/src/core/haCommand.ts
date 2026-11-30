import type { HaEntity } from "@chrono-desk/shared";

/** What changes when a command takes effect. */
export const entitySignature = (e: HaEntity) => `${e.state}|${e.brightness ?? ""}|${e.targetTemp ?? ""}|${e.lastChanged ?? ""}`;

export interface PendingCommand {
  /** Signature when the command was sent. */
  from: string;
  sentAt: number;
  /** Set when Home Assistant refused the command. */
  error?: string;
}

export type CommandState = { kind: "idle" } | { kind: "pending" } | { kind: "unconfirmed" } | { kind: "failed"; error: string };

export const CONFIRM_TIMEOUT_MS = 8000;
/** How long "not confirmed" / "failed" stays visible. */
export const NOTICE_MS = 5000;

/**
 * State of a command against the latest confirmed entity: done as soon as Home Assistant reports a change; "not
 * confirmed" if nothing changed in time; "failed" if the command was refused. Notices expire after a few seconds.
 */
export function commandState(p: PendingCommand | undefined, current: HaEntity | undefined, now: number): CommandState {
  if (!p) return { kind: "idle" };
  const age = now - p.sentAt;
  if (p.error) return age < CONFIRM_TIMEOUT_MS + NOTICE_MS ? { kind: "failed", error: p.error } : { kind: "idle" };
  if (current && entitySignature(current) !== p.from) return { kind: "idle" };
  if (age < CONFIRM_TIMEOUT_MS) return { kind: "pending" };
  return age < CONFIRM_TIMEOUT_MS + NOTICE_MS ? { kind: "unconfirmed" } : { kind: "idle" };
}
