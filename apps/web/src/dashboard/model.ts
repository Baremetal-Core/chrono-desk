import type { AppId } from "../apps/registry";
import type { Key } from "../i18n";
import { DashboardLayoutSchema, type DashboardLayout, type DashboardWidget, type HaEntity, type HaIcon, type WidgetType } from "@chrono-desk/shared";

/** What a widget can be showing. Missing data is never presented as a measured value. */
export type WidgetState<T> =
  | { status: "loading" }
  | { status: "empty"; message: string; action?: { label: Key; app: AppId } }
  | { status: "error"; message: string }
  | { status: "ready"; data: T; stale?: boolean; /** Last successful update, shown when stale. */ updatedAt?: number };

export type MockScenario = "demo" | "degraded" | "offline";

/** `?mock=demo|degraded|offline` switches every widget to clearly labelled sample data. */
export function mockScenario(search: string): MockScenario | null {
  const v = new URLSearchParams(search).get("mock");
  return v === "demo" || v === "degraded" || v === "offline" ? v : null;
}

export interface WidgetSizing {
  sizes: readonly number[];
}

/**
 * Validates a layout against the registry: unknown types and duplicate ids are dropped, widths snap to the
 * closest size the widget supports. An invalid layout falls back to the default one.
 */
export function resolveLayout(raw: unknown, registry: Partial<Record<WidgetType, WidgetSizing>>): DashboardWidget[] {
  const parsed = DashboardLayoutSchema.safeParse(raw ?? {});
  const layout: DashboardLayout = parsed.success ? parsed.data : DashboardLayoutSchema.parse({});
  const seen = new Set<string>();
  const out: DashboardWidget[] = [];
  for (const w of layout.widgets) {
    const def = registry[w.type];
    if (!def || seen.has(w.id)) continue;
    seen.add(w.id);
    const width = def.sizes.reduce((best, s) => (Math.abs(s - w.width) < Math.abs(best - w.width) ? s : best), def.sizes[0]!);
    out.push({ ...w, width });
  }
  return out;
}

export type { DeviceStatus, InfraDeviceState as InfraDevice } from "@chrono-desk/shared";

export type TileKind =
  | "light"
  | "switch"
  | "climate"
  | "fan"
  | "media"
  | "scene"
  | "air"
  | "power"
  | "energy"
  | "temperature"
  | "humidity"
  | "presence"
  | "sensor";

export interface HomeTile {
  id: string;
  name: string;
  kind: TileKind;
  /** Main reading, e.g. "On", "24°", "320 W". */
  value: string;
  detail?: string;
  active: boolean;
  unavailable: boolean;
  estimated?: boolean;
  /** Tapping toggles / runs it (controllable domains only). */
  toggleable: boolean;
  icon?: HaIcon | null;
}

export interface TileLabels {
  on: string;
  off: string;
  unavailable: string;
  run: string;
  home: string;
  away: string;
  detected: string;
  clear: string;
  hvac: (mode: string) => string;
}

const KIND_BY_DOMAIN: Record<string, TileKind> = {
  light: "light",
  switch: "switch",
  input_boolean: "switch",
  fan: "fan",
  climate: "climate",
  media_player: "media",
  scene: "scene",
  script: "scene",
  person: "presence",
  device_tracker: "presence",
};
const TOGGLEABLE = new Set(["light", "switch", "input_boolean", "fan", "climate", "media_player", "scene", "script"]);

function sensorKind(e: HaEntity): TileKind {
  const dc = e.deviceClass ?? "";
  const unit = (e.unit ?? "").toLowerCase();
  if (dc === "power" || unit === "w" || unit === "kw") return "power";
  if (dc === "energy" || unit === "kwh" || unit === "wh") return "energy";
  if (["pm25", "pm10", "aqi", "carbon_dioxide", "volatile_organic_compounds"].includes(dc)) return "air";
  if (dc === "temperature" || unit === "°c" || unit === "°f") return "temperature";
  if (dc === "humidity") return "humidity";
  if (["occupancy", "motion", "presence", "door", "window"].includes(dc)) return "presence";
  return "sensor";
}

/** Numbers as Home Assistant sends them can be long ("21.3456"): keep at most one decimal. */
export function formatReading(state: string, unit?: string | null): string {
  const n = Number(state);
  const v = state.trim() !== "" && Number.isFinite(n) ? String(Math.round(n * 10) / 10) : state;
  return unit ? `${v} ${unit}` : v;
}

export function haTiles(entities: HaEntity[], label: TileLabels): HomeTile[] {
  return entities.map((e) => {
    const unavailable = e.state === "unavailable" || e.state === "unknown";
    const sensor = e.domain === "sensor" || e.domain === "binary_sensor";
    const kind = sensor ? sensorKind(e) : (KIND_BY_DOMAIN[e.domain] ?? "sensor");
    const base = { id: e.id, name: e.name, kind, unavailable, icon: e.icon ?? null, toggleable: TOGGLEABLE.has(e.domain) && !unavailable };
    if (unavailable) return { ...base, value: label.unavailable, active: false };
    if (e.domain === "binary_sensor") return { ...base, value: e.state === "on" ? label.detected : label.clear, active: e.state === "on" };
    if (kind === "presence") return { ...base, value: e.state === "home" ? label.home : e.state === "not_home" ? label.away : e.state, active: e.state === "home" };
    if (sensor) return { ...base, value: formatReading(e.state, e.unit), active: false };
    if (kind === "scene") return { ...base, value: label.run, active: false };
    if (kind === "climate") {
      const on = e.state !== "off";
      const detail = [label.hvac(e.state), on && e.targetTemp != null ? `${e.targetTemp}°` : null].filter(Boolean).join(" · ");
      return { ...base, value: e.currentTemp != null ? `${formatReading(String(e.currentTemp))}°` : label.hvac(e.state), detail, active: on };
    }
    const active = e.state !== "off" && e.state !== "idle" && e.state !== "standby";
    const value = e.state === "on" ? label.on : e.state === "off" ? label.off : e.state;
    return { ...base, value, detail: kind === "light" && e.state === "on" && e.brightness != null ? `${e.brightness}%` : undefined, active };
  });
}

/** Splits widgets into 12-column rows (in order) and returns each row's height weight: the largest in the row. */
export function rowWeights(widgets: { width: number; weight: number }[], columns = 12): number[] {
  return rowSpecs(widgets.map((w) => ({ ...w, min: 0 })), columns).map((r) => r.weight);
}

/** Per grid row: the largest weight and the largest minimum height of the widgets packed into it. */
export function rowSpecs(widgets: { width: number; weight: number; min: number }[], columns = 12): { weight: number; min: number }[] {
  const rows: { weight: number; min: number }[] = [];
  let used = columns;
  for (const w of widgets) {
    if (used + w.width > columns) {
      rows.push({ weight: w.weight, min: w.min });
      used = 0;
    } else {
      const r = rows[rows.length - 1]!;
      r.weight = Math.max(r.weight, w.weight);
      r.min = Math.max(r.min, w.min);
    }
    used += w.width;
  }
  return rows;
}

/** Whole minutes since `at`, or null when there was never a successful update. */
export const minutesSince = (at: number | null, now: number) => (at ? Math.max(0, Math.floor((now - at) / 60_000)) : null);

/** The energy card is shown only when Settings › Energy › Show energy is on (and it is in the layout). */
export function withEnergy(layout: DashboardWidget[], enabled: boolean): DashboardWidget[] {
  return enabled ? layout : layout.filter((w) => w.type !== "energy");
}

/**
 * Add the energy card where it fits best: between Now playing and the next card of that row (which gives up 3
 * columns; Now playing keeps its width), or else on its own row at the end. No-op when the layout has one.
 */
export function placeEnergy(layout: DashboardWidget[], id = `energy-${Date.now().toString(36)}`): DashboardWidget[] {
  if (layout.some((w) => w.type === "energy")) return layout;
  const energy: DashboardWidget = { id, type: "energy", width: 3, options: {} };
  const i = layout.findIndex((w) => w.type === "now-playing");
  const next = layout[i + 1];
  if (i >= 0 && next && layout[i]!.width + next.width === 12 && next.width - 3 >= 4) {
    const out = [...layout];
    out.splice(i + 1, 1, energy, { ...next, width: next.width - 3 });
    return out;
  }
  return [...layout, { ...energy, width: 12 }];
}
