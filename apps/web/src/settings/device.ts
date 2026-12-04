import { useSyncExternalStore } from "react";
import type { ColorStyleKey } from "../core/palette";
import type { DashboardWidget, SharedConfig } from "@chrono-desk/shared";

export type FaceId = "flip" | "digital" | "analog" | "flipCalendar" | "sevenSeg" | "weatherBackdrop" | "nixie" | "board" | "words" | "scenic";
export type ScenicTheme = "auto" | "aurora" | "sky" | "synthwave";
export type ThemeId = "midnight" | "light" | "amoled" | "warm" | "auto";
export type FaceChoice = FaceId | "mix";
export type TransitionId = "slide" | "fade" | "zoom" | "flip" | "mix";
export type ProfileId = "minimal" | "balanced" | "cinematic";
export type WakeLockMode = "always" | "auto" | "system";
export type NightMode = "auto" | "on" | "off";

/** Preferences stored in this browser only (one per display client). */
export interface DeviceSettings {
  deviceId: string;
  face: FaceChoice;
  mixFaces: FaceId[]; // faces "mix" takes turns through
  mixMinutes: number; // rotation period for face / colour mix (1–60)
  transition: TransitionId; // screen change animation
  colorStyle: ColorStyleKey;
  tintDigits: boolean;
  timeFormat: "24" | "12";
  showSeconds: boolean;
  secondsStyle: "bar" | "flip"; // flip clock face only
  showPhrase: boolean;
  showWeather: boolean;
  animProfile: ProfileId;
  animSpeed: number; // 0.5 – 2
  timezone: string; // "shared" | "auto" | IANA zone
  language: "shared" | "vi" | "en";
  nightMode: NightMode;
  nightStart: string; // HH:MM
  nightEnd: string;
  wakeLock: WakeLockMode;
  idleSleepSec: number; // Auto Sleep: release wake lock after this idle time
  returnToClockSec: number; // 0 = never
  pixelShift: boolean;
  /** Quote of the day in the dashboard's top bar. */
  showQuote: boolean;
  /** Give the dashboard cards a new gradient mix every this many minutes (0 = keep the layout's colours). */
  gradientCycleMin: number;
  /** Scene behind the scenic face. */
  scenicTheme: ScenicTheme;
  fullscreenOnTouch: boolean;
  // Per-device overrides of shared settings: "shared"/null means follow the server.
  showLunar: "shared" | "on" | "off";
  showHolidays: "shared" | "on" | "off";
  weatherPlace: { name: string; latitude: number; longitude: number } | null;
  appOrder: SharedConfig["appOrder"] | null;
  /** Dashboard look on this display ("auto": Light by day, Midnight at night). */
  theme: ThemeId;
  /** This display's own dashboard layout; null = the shared one. */
  dashboardLayout: DashboardWidget[] | null;
  /** Switch from the dashboard to the ambient clock after this much inactivity (s); 0 = never. */
  ambientAfterSec: number;
  /** Open Media mode when something starts playing (from the dashboard or the clock). */
  mediaModeOnPlay: boolean;
}

const KEY = "chrono-desk.device.v1";

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);

export const DEVICE_DEFAULTS: DeviceSettings = {
  deviceId: "",
  face: "flip",
  mixFaces: ["flip", "digital", "analog", "sevenSeg", "weatherBackdrop"],
  mixMinutes: 5,
  transition: "slide",
  colorStyle: "time",
  tintDigits: true,
  timeFormat: "24",
  showSeconds: true,
  secondsStyle: "bar",
  showPhrase: true,
  showWeather: true,
  animProfile: "balanced",
  animSpeed: 1,
  timezone: "shared",
  language: "shared",
  nightMode: "auto",
  nightStart: "22:00",
  nightEnd: "06:30",
  wakeLock: "always",
  idleSleepSec: 600,
  returnToClockSec: 30,
  pixelShift: true,
  showQuote: true,
  gradientCycleMin: 0,
  scenicTheme: "auto",
  fullscreenOnTouch: true,
  showLunar: "shared",
  showHolidays: "shared",
  weatherPlace: null,
  appOrder: null,
  theme: "midnight",
  dashboardLayout: null,
  ambientAfterSec: 0,
  mediaModeOnPlay: false,
};

function load(): DeviceSettings {
  let stored: Partial<DeviceSettings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    /* corrupted storage: fall back to defaults */
  }
  const s = { ...DEVICE_DEFAULTS, ...stored };
  if (!s.deviceId) s.deviceId = newId();
  return s;
}

let state = load();
const listeners = new Set<() => void>();

export const getDevice = () => state;

export function setDevice(patch: Partial<DeviceSettings>) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep working in memory */
  }
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const useDevice = () => useSyncExternalStore(subscribe, getDevice);

// Persist the generated id on first run.
setDevice({});
