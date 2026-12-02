import type { CalendarEvent, HaPurifier, WeatherPayload } from "@chrono-desk/shared";
import type { Lang } from "../i18n";
import type { HomeTile, InfraDevice, MockScenario } from "./model";

/** Sample data for `?mock=…`. Everything here is fictional and the UI shows a MOCK DATA badge. */

const HOUR = 3600_000;

export function mockWeather(now: number, scenario: MockScenario): WeatherPayload {
  const start = Math.floor(now / HOUR) * HOUR;
  const temps = [28, 29, 30, 31, 31, 30, 29, 27, 26, 25, 25, 24];
  const codes = [2, 2, 1, 3, 80, 80, 61, 3, 2, 2, 1, 1];
  return {
    fetchedAt: scenario === "degraded" ? now - 3 * HOUR : now - 4 * 60_000,
    stale: scenario === "degraded",
    place: { name: "Hồ Chí Minh", latitude: 10.82, longitude: 106.63 },
    current: { temperature: 28.4, apparent: 32.1, humidity: 68, code: 2, isDay: true },
    hourly: temps.map((t, i) => ({ time: start + i * HOUR, temperature: t, code: codes[i]!, precipProb: [5, 10, 10, 30, 60, 70, 55, 25, 10, 5, 5, 0][i]!, isDay: i < 7 })),
    daily: [
      { time: start, code: 80, max: 31, min: 24, precipProb: 70 },
      { time: start + 24 * HOUR, code: 2, max: 32, min: 25, precipProb: 20 },
      { time: start + 48 * HOUR, code: 61, max: 30, min: 24, precipProb: 80 },
    ],
    air: { usAqi: 58, pm25: 14.2, fetchedAt: now },
  };
}

export interface MediaInfo {
  title: string;
  artist: string;
  album: string | null;
  source: string;
  durationSec: number | null;
  positionSec: number | null;
  playing: boolean;
  /** Accent taken from the artwork (mock artwork is a generated gradient). */
  accent: [string, string];
  canSeek: boolean;
  canSkip: boolean;
}

export function mockMedia(scenario: MockScenario): MediaInfo | null {
  if (scenario !== "demo") return null;
  return {
    title: "Đêm Sài Gòn",
    artist: "Sample Artist",
    album: "City Lights (mock)",
    source: "Mock provider",
    durationSec: 272,
    positionSec: 138,
    playing: true,
    accent: ["#b4a0ff", "#5b4bc4"],
    canSeek: true,
    canSkip: true,
  };
}

export function mockServers(now: number, scenario: MockScenario): InfraDevice[] {
  const ago = (min: number) => now - min * 60_000;
  const degraded = scenario === "degraded";
  const none = { swap: null, uptimeSec: null, netRxBps: null, netTxBps: null, checkedAt: now, wakingUntil: null, reason: null };
  const acts = (wake = false) => ({ wake, managementUrl: null });
  return [
    { ...none, id: "falcon", name: "Falcon", note: "Raspberry Pi 5", kind: "pi", status: "online", cpu: 23, mem: 41, disk: 38, tempC: 52, load: 0.62, uptimeSec: 86_400 * 12, netRxBps: 120_000, netTxBps: 40_000, lastSeen: ago(0), actions: acts(), bytes: { mem: { used: 3543348019, total: 8589934592 }, swap: { used: 214748364, total: 2147483648 }, disk: { used: 46170898432, total: 121332826112 } } },
    { ...none, id: "beagle", name: "BeagleBone", note: "Management node", kind: "board", status: degraded ? "degraded" : "online", reason: degraded ? "cpu 96%" : null, cpu: degraded ? 96 : 34, mem: 72, disk: 81, tempC: degraded ? 71 : 48, load: degraded ? 3.9 : 0.8, lastSeen: ago(0), actions: acts() },
    degraded
      ? { ...none, id: "optiplex", name: "OptiPlex", note: "Storage server", kind: "server", status: "unreachable", reason: "tcp 22: timeout", cpu: null, mem: null, disk: null, tempC: null, load: null, lastSeen: ago(7), actions: acts(true) }
      : { ...none, id: "optiplex", name: "OptiPlex", note: "Storage server", kind: "server", status: "online", cpu: 12, mem: 63, disk: 67, tempC: null, load: 0.4, lastSeen: ago(1), actions: acts(true) },
    { ...none, id: "ryzen", name: "Ryzen 9", note: "Workstation", kind: "workstation", status: "offline", cpu: null, mem: null, disk: null, tempC: null, load: null, lastSeen: ago(184), actions: acts(true) },
  ];
}

export function mockHome(scenario: MockScenario, lang: Lang): HomeTile[] {
  const vi = lang === "vi";
  const degraded = scenario === "degraded";
  return [
    { id: "light.living", name: vi ? "Đèn phòng khách" : "Living room", kind: "light", value: vi ? "Bật" : "On", detail: "70%", active: true, unavailable: false, toggleable: true },
    { id: "climate.bedroom", name: vi ? "Máy lạnh" : "Air conditioner", kind: "climate", value: "26°", detail: vi ? "Làm mát · đặt 24°" : "Cool · set 24°", active: true, unavailable: false, toggleable: true },
    { id: "sensor.pm25", name: "PM2.5", kind: "air", value: "14 µg/m³", detail: vi ? "Tốt · máy lọc tự động" : "Good · purifier auto", active: false, unavailable: false, toggleable: false },
    degraded
      ? { id: "switch.desk", name: vi ? "Ổ cắm bàn" : "Desk plug", kind: "switch", value: vi ? "Không khả dụng" : "Unavailable", active: false, unavailable: true, toggleable: false }
      : { id: "switch.desk", name: vi ? "Ổ cắm bàn" : "Desk plug", kind: "switch", value: vi ? "Tắt" : "Off", active: false, unavailable: false, toggleable: true },
    { id: "sensor.power", name: vi ? "Công suất" : "Power now", kind: "power", value: "320 W", detail: vi ? "Đo được" : "Measured", active: false, unavailable: false, toggleable: false },
    { id: "sensor.energy", name: vi ? "Điện hôm nay" : "Energy today", kind: "energy", value: "2.8 kWh", detail: vi ? "~8.400 ₫ · ước tính" : "~8,400 ₫ · estimated", active: false, unavailable: false, estimated: true, toggleable: false },
  ];
}

export function mockEvents(now: number, scenario: MockScenario, lang: Lang): CalendarEvent[] {
  if (scenario === "offline") return [];
  const vi = lang === "vi";
  const at = (h: number) => new Date(Math.ceil(now / HOUR) * HOUR + h * HOUR).toISOString();
  const day = (n: number) => new Date(now + n * 24 * HOUR).toISOString().slice(0, 10);
  const base = { calendarId: "calendar.mock", calendarName: "Mock", location: null };
  return [
    { ...base, id: "m1", title: vi ? "Họp nhóm (mẫu)" : "Team sync (sample)", allDay: false, start: at(2), end: at(3) },
    { ...base, id: "m2", title: vi ? "Sinh nhật mẹ (mẫu)" : "Mom's birthday (sample)", allDay: true, start: day(2), end: day(3) },
  ];
}

/** A sample air purifier (like a Xiaomi Smart Air Purifier 4 Compact); a polluted reading in "degraded". */
export function mockPurifier(scenario: MockScenario): HaPurifier | null {
  if (scenario === "offline") return null;
  return {
    name: "Xiaomi Smart Air Purifier 4 Compact",
    available: true,
    power: true,
    mode: "Auto",
    modes: ["Auto", "Sleep", "Manual"],
    level: 9,
    levelMin: 0,
    levelMax: 14,
    pm25: scenario === "degraded" ? 48 : 8,
    filterLife: 96,
    filterDays: 280,
    brightness: "Dim",
    brightnessOptions: ["Off", "Dim", "On"],
    childLock: false,
    buzzer: true,
    fault: "No Faults",
    canResetFilter: true,
  };
}
