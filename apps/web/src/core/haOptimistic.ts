import type { HaAction, HaEntity } from "@chrono-desk/shared";

/**
 * Optimistic Home Assistant control: the UI shows what the user asked for immediately, sends one command for the
 * final value of a burst of taps, and reconciles with the state Home Assistant reports.
 */

/** Domains whose on/off we predict (their state is exactly "on" | "off"). */
export const OPTIMISTIC_POWER = new Set(["light", "switch", "fan", "input_boolean"]);

export type IntentKind = "power" | "brightness" | "temp" | "mode";
export type Patch = Partial<Pick<HaEntity, "state" | "brightness" | "targetTemp">>;

export interface Intent {
  id: string; // entity id
  kind: IntentKind;
  patch: Patch;
  /** Last user change (ms); the confirmation timeout counts from here. */
  changedAt: number;
  /** Patch of the last command sent; undefined until the first send. */
  sent?: Patch;
}

export const keyOf = (id: string, kind: IntentKind) => `${id}|${kind}`;

const near = (a: number | null | undefined, b: number | null | undefined, tol: number) => a != null && b != null && Math.abs(a - b) <= tol;

/** Whether the reported entity already shows the patch (brightness tolerates HA's 0–255 rounding). */
export function matches(e: HaEntity, p: Patch): boolean {
  if (p.state !== undefined && e.state !== p.state) return false;
  if (p.brightness !== undefined && !near(e.brightness, p.brightness, 1)) return false;
  if (p.targetTemp !== undefined && !near(e.targetTemp, p.targetTemp, 0.01)) return false;
  return true;
}

export const samePatch = (a: Patch | undefined, b: Patch) => !!a && a.state === b.state && a.brightness === b.brightness && a.targetTemp === b.targetTemp;

/** The entity as the user expects to see it. */
export function applyIntents(e: HaEntity, intents: Intent[]): HaEntity {
  let out = e;
  for (const it of intents) if (it.id === e.id) out = { ...out, ...it.patch };
  return out;
}

/**
 * A command is needed when the latest wish differs from what was last sent, or, before anything was sent, from what
 * Home Assistant reports. (After a send, the report may still lag, so it cannot be used to skip a later change.)
 */
export function needsSend(it: Intent, actual: HaEntity | undefined): boolean {
  if (!actual) return false;
  return it.sent ? !samePatch(it.sent, it.patch) : !matches(actual, it.patch);
}

/** Done: the last command was for the current wish and Home Assistant shows it. */
export const confirmed = (it: Intent, actual: HaEntity | undefined, inFlight: boolean) => !inFlight && !!actual && samePatch(it.sent, it.patch) && matches(actual, it.patch);

/** Home Assistant command for an intent. */
export function actionFor(it: Intent): HaAction {
  switch (it.kind) {
    case "power":
      return { entityId: it.id, action: it.patch.state === "on" ? "turn_on" : "turn_off" };
    case "brightness":
      return { entityId: it.id, action: "brightness", value: it.patch.brightness! };
    case "temp":
      return { entityId: it.id, action: "set_temperature", value: it.patch.targetTemp! };
    case "mode":
      return { entityId: it.id, action: "hvac_mode", value: it.patch.state! };
  }
}

/** Intent for a user action, or null when it cannot be predicted (scenes, scripts, media players…). */
export function intentFor(shown: HaEntity, a: HaAction, now: number): Intent | null {
  const domain = shown.id.split(".")[0]!;
  if (a.action === "toggle" || a.action === "turn_on" || a.action === "turn_off") {
    if (!OPTIMISTIC_POWER.has(domain)) return null;
    const on = a.action === "toggle" ? shown.state !== "on" : a.action === "turn_on";
    return { id: shown.id, kind: "power", patch: { state: on ? "on" : "off" }, changedAt: now };
  }
  if (a.action === "brightness") return { id: shown.id, kind: "brightness", patch: { state: "on", brightness: a.value }, changedAt: now };
  if (a.action === "set_temperature") return { id: shown.id, kind: "temp", patch: { targetTemp: a.value }, changedAt: now };
  if (a.action === "hvac_mode") return { id: shown.id, kind: "mode", patch: { state: a.value }, changedAt: now };
  return null;
}

/** Merge a new wish into an existing intent of the same kind, keeping what was already sent. */
export const mergeIntent = (prev: Intent | undefined, next: Intent): Intent => (prev ? { ...next, sent: prev.sent } : next);
