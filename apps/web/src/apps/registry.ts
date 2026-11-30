import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { SharedConfig } from "@chrono-desk/shared";
import type { Key } from "../i18n";
import { IconCalendar, IconClock, IconEnergy, IconHome, IconPlay, IconServers, IconSettings, IconSystem, IconWeather } from "../ui/icons";

export type AppId = SharedConfig["appOrder"][number];

export interface AppDef {
  id: AppId;
  nameKey: Key;
  Icon: ComponentType<{ size?: number }>;
  /** Tile gradient. */
  accent: [string, string];
  component: LazyExoticComponent<ComponentType>;
}

/** Each application is an independent lazy-loaded module; add one by registering it here. */
export const APPS: Record<AppId, AppDef> = {
  clock: { id: "clock", nameKey: "appClock", Icon: IconClock, accent: ["#ffb300", "#ff4d00"], component: lazy(() => import("./clock/ClockApp")) },
  weather: { id: "weather", nameKey: "appWeather", Icon: IconWeather, accent: ["#38bdf8", "#4f46e5"], component: lazy(() => import("./weather/WeatherApp")) },
  calendar: { id: "calendar", nameKey: "appCalendar", Icon: IconCalendar, accent: ["#f472b6", "#a855f7"], component: lazy(() => import("./calendar/CalendarApp")) },
  home: { id: "home", nameKey: "appHome", Icon: IconHome, accent: ["#34d399", "#0ea5a4"], component: lazy(() => import("./home/HomeApp")) },
  media: { id: "media", nameKey: "appMedia", Icon: IconPlay, accent: ["#b4a0ff", "#5b4bc4"], component: lazy(() => import("./media/MediaApp")) },
  infra: { id: "infra", nameKey: "appInfra", Icon: IconServers, accent: ["#83c6a0", "#2f7a5a"], component: lazy(() => import("./infra/InfraApp")) },
  energy: { id: "energy", nameKey: "appEnergy", Icon: IconEnergy, accent: ["#f5cd7c", "#d9822b"], component: lazy(() => import("./energy/EnergyApp")) },
  system: { id: "system", nameKey: "appSystem", Icon: IconSystem, accent: ["#94a3b8", "#475569"], component: lazy(() => import("./system/SystemApp")) },
  settings: { id: "settings", nameKey: "appSettings", Icon: IconSettings, accent: ["#a3a3b8", "#52526b"], component: lazy(() => import("./settings/SettingsApp")) },
};
