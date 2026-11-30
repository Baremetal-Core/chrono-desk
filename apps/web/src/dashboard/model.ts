import type { AppId } from "../apps/registry";
import type { Key } from "../i18n";
import { DashboardLayoutSchema, type DashboardLayout, type DashboardWidget, type HaEntity, type SystemStatus, type WidgetType } from "@chrono-desk/shared";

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

export type DeviceStatus = "online" | "degraded" | "sleeping" | "offline" | "unreachable" | "unknown";

export interface InfraDevice {
  id: string;
  name: string;
  kind: "pi" | "board" | "server" | "workstation";
  status: DeviceStatus;
  /** Percentages 0–100; null when the provider does not report the metric. */
  cpu: number | null;
  mem: number | null;
  disk: number | null;
  tempC: number | null;
  load: number | null;
  updatedAt: number | null;
}

/**
 * The Chrono Desk host itself, from /api/system. A failed poll after earlier success means the host is
 * unreachable from this display — not that it is powered off.
 */
export function hostDevice(s: SystemStatus | null, error: string | null, lastOk: number): InfraDevice | null {
  if (!s) return null;
  const reachable = !error;
  return {
    id: "host",
    name: s.hostname,
    kind: "pi",
    status: reachable ? (s.cpuTempC != null && s.cpuTempC >= 80 ? "degraded" : "online") : "unreachable",
    cpu: s.cpuPercent ?? null,
    mem: s.memTotal > 0 ? (s.memUsed / s.memTotal) * 100 : null,
    disk: s.diskTotal && s.diskUsed != null ? (s.diskUsed / s.diskTotal) * 100 : null,
    tempC: s.cpuTempC,
    load: s.load[0],
    updatedAt: lastOk || null,
  };
}

export type TileKind = "light" | "switch" | "climate" | "fan" | "media" | "scene" | "air" | "power" | "energy" | "sensor";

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
};

export function haTiles(entities: HaEntity[], label: { on: string; off: string; unavailable: string; run: string }): HomeTile[] {
  return entities.map((e) => {
    const unavailable = e.state === "unavailable" || e.state === "unknown";
    const kind = KIND_BY_DOMAIN[e.domain] ?? "sensor";
    const active = !unavailable && e.state !== "off" && e.state !== "idle" && e.state !== "standby";
    let value = e.state;
    if (unavailable) value = label.unavailable;
    else if (kind === "scene") value = label.run;
    else if (e.state === "on") value = label.on;
    else if (e.state === "off") value = label.off;
    return { id: e.id, name: e.name, kind, value, active: kind === "scene" ? false : active, unavailable };
  });
}

/** Splits widgets into 12-column rows (in order) and returns each row's height weight: the largest in the row. */
export function rowWeights(widgets: { width: number; weight: number }[], columns = 12): number[] {
  const rows: number[] = [];
  let used = columns;
  for (const w of widgets) {
    if (used + w.width > columns) {
      rows.push(w.weight);
      used = 0;
    } else rows[rows.length - 1] = Math.max(rows[rows.length - 1]!, w.weight);
    used += w.width;
  }
  return rows;
}

/** Whole minutes since `at`, or null when there was never a successful update. */
export const minutesSince = (at: number | null, now: number) => (at ? Math.max(0, Math.floor((now - at) / 60_000)) : null);
