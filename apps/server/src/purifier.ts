import type { HaPurifier, PurifierAction, PurifierMap } from "@chrono-desk/shared";
import type { HaState } from "./ha-live.js";

/**
 * Air purifiers built from one Home Assistant device's entities. Xiaomi Home (and similar MIoT integrations) expose
 * every property as its own entity (switch for power, select for mode, number for the fan level, sensors for PM2.5 and
 * the filter...). The roles are recognised from entity ids, names, units and options; the result can be saved as is.
 */

interface Ent {
  entity_id: string;
  attributes?: Record<string, unknown>;
}

const domainOf = (id: string) => id.split(".")[0]!;
const text = (e: Ent) => `${e.entity_id} ${String(e.attributes?.friendly_name ?? "")}`.toLowerCase();
const unit = (e: Ent) => String(e.attributes?.unit_of_measurement ?? "").toLowerCase();
const options = (e: Ent) => (Array.isArray(e.attributes?.options) ? (e.attributes!.options as unknown[]).map(String) : []);
const has = (e: Ent, ...words: string[]) => words.some((w) => text(e).includes(w));

/** Map a device's entities to purifier roles; null unless it has a PM2.5 sensor and a way to switch it. */
export function mapPurifier(entities: Ent[], name: string): PurifierMap | null {
  const find = (pred: (e: Ent) => boolean) => entities.find(pred)?.entity_id ?? "";
  const pm25 = find((e) => domainOf(e.entity_id) === "sensor" && (e.attributes?.device_class === "pm25" || has(e, "pm2_5", "pm25", "pm2.5")));
  const fan = find((e) => domainOf(e.entity_id) === "fan");
  const power = fan || find((e) => domainOf(e.entity_id) === "switch" && (/_on(_p_\d+_\d+)?$/.test(e.entity_id) || has(e, "switch status", "power")) && !has(e, "lock", "alarm", "buzzer", "led"));
  if (!pm25 || !power) return null;
  return {
    name,
    power,
    pm25,
    mode: find((e) => domainOf(e.entity_id) === "select" && options(e).some((o) => /^auto$/i.test(o)) && !has(e, "brightness", "screen", "country")),
    level: find((e) => domainOf(e.entity_id) === "number" && has(e, "favorite", "level", "speed") && !has(e, "heartbeat", "filter")),
    filterLife: find((e) => domainOf(e.entity_id) === "sensor" && has(e, "filter_life", "filter life") && unit(e) === "%"),
    filterDays: find((e) => domainOf(e.entity_id) === "sensor" && has(e, "filter_left", "left time", "filter_life_remaining") && unit(e) === "d"),
    brightness: find((e) => domainOf(e.entity_id) === "select" && has(e, "brightness", "screen", "led")),
    childLock: find((e) => domainOf(e.entity_id) === "switch" && has(e, "lock")),
    buzzer: find((e) => domainOf(e.entity_id) === "switch" && has(e, "alarm", "buzzer", "beep")),
    fault: find((e) => domainOf(e.entity_id) === "sensor" && has(e, "fault")),
    resetFilter: find((e) => domainOf(e.entity_id) === "button" && has(e, "reset_filter", "reset filter")),
  };
}

const num = (s: HaState | undefined) => {
  const v = s ? Number(s.state) : NaN;
  return Number.isFinite(v) ? v : null;
};
const bool = (s: HaState | undefined) => (!s || s.state === "unavailable" || s.state === "unknown" ? null : s.state === "on");
const str = (s: HaState | undefined) => (!s || s.state === "unavailable" || s.state === "unknown" ? null : s.state);

/** Entity ids of a mapping (for live-update subscriptions and state reads). */
export const purifierIds = (m: PurifierMap) => [m.power, m.mode, m.level, m.pm25, m.filterLife, m.filterDays, m.brightness, m.childLock, m.buzzer, m.fault].filter(Boolean);

export function purifierState(m: PurifierMap, states: Map<string, HaState>): HaPurifier {
  const g = (id: string) => (id ? states.get(id) : undefined);
  const level = g(m.level);
  const power = g(m.power);
  const mode = g(m.mode);
  return {
    name: m.name,
    available: !!power && power.state !== "unavailable",
    power: bool(power),
    // A fan entity carries the mode as its preset.
    mode: str(mode) ?? (typeof power?.attributes?.preset_mode === "string" ? (power.attributes.preset_mode as string) : null),
    modes: mode ? options(mode) : Array.isArray(power?.attributes?.preset_modes) ? (power!.attributes!.preset_modes as unknown[]).map(String) : [],
    level: num(level),
    levelMin: Number(level?.attributes?.min ?? 0),
    levelMax: Number(level?.attributes?.max ?? 14),
    pm25: num(g(m.pm25)),
    filterLife: num(g(m.filterLife)),
    filterDays: num(g(m.filterDays)),
    brightness: str(g(m.brightness)),
    brightnessOptions: g(m.brightness) ? options(g(m.brightness)!) : [],
    childLock: bool(g(m.childLock)),
    buzzer: bool(g(m.buzzer)),
    fault: str(g(m.fault)),
    canResetFilter: !!m.resetFilter,
  };
}

export class PurifierError extends Error {}

/** Home Assistant service call for an action, validated against the mapping and the current state. */
export function purifierService(m: PurifierMap, a: PurifierAction, cur: HaPurifier): { domain: string; service: string; data: Record<string, unknown> } {
  const need = (id: string) => {
    if (!id) throw new PurifierError("this purifier has no such control");
    return id;
  };
  switch (a.action) {
    case "power": {
      const id = need(m.power);
      return { domain: domainOf(id), service: a.value ? "turn_on" : "turn_off", data: { entity_id: id } };
    }
    case "childLock":
    case "buzzer": {
      const id = need(m[a.action]);
      return { domain: "switch", service: a.value ? "turn_on" : "turn_off", data: { entity_id: id } };
    }
    case "mode": {
      if (!cur.modes.includes(a.value)) throw new PurifierError("unsupported mode");
      if (m.mode) return { domain: "select", service: "select_option", data: { entity_id: m.mode, option: a.value } };
      return { domain: "fan", service: "set_preset_mode", data: { entity_id: need(m.power), preset_mode: a.value } };
    }
    case "brightness": {
      if (!cur.brightnessOptions.includes(a.value)) throw new PurifierError("unsupported brightness");
      return { domain: "select", service: "select_option", data: { entity_id: need(m.brightness), option: a.value } };
    }
    case "level": {
      const id = need(m.level);
      if (!Number.isFinite(a.value) || a.value < cur.levelMin || a.value > cur.levelMax) throw new PurifierError(`level must be ${cur.levelMin}–${cur.levelMax}`);
      return { domain: "number", service: "set_value", data: { entity_id: id, value: Math.round(a.value) } };
    }
    case "resetFilter":
      return { domain: "button", service: "press", data: { entity_id: need(m.resetFilter) } };
  }
}
