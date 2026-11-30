import type { HaIcon } from "@chrono-desk/shared";
import {
  AirVent,
  DoorOpen,
  Droplets,
  Fan,
  Gauge,
  Lamp,
  Lightbulb,
  Plug,
  Power,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Speaker,
  Thermometer,
  ToggleRight,
  Tv,
  User,
  Wind,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { TileKind } from "../dashboard/model";

/** Icons a user can pick for a Home Assistant tile (Settings → Home Assistant). */
export const HA_ICON: Record<Exclude<HaIcon, "auto">, LucideIcon> = {
  lightbulb: Lightbulb,
  lamp: Lamp,
  fan: Fan,
  "air-vent": AirVent,
  snowflake: Snowflake,
  tv: Tv,
  speaker: Speaker,
  plug: Plug,
  power: Power,
  sparkles: Sparkles,
  thermometer: Thermometer,
  droplets: Droplets,
  wind: Wind,
  zap: Zap,
  gauge: Gauge,
  user: User,
  door: DoorOpen,
  shield: ShieldCheck,
};

const BY_KIND: Record<TileKind, LucideIcon> = {
  light: Lightbulb,
  switch: ToggleRight,
  climate: AirVent,
  fan: Fan,
  media: Tv,
  scene: Sparkles,
  air: Wind,
  power: Zap,
  energy: Plug,
  temperature: Thermometer,
  humidity: Droplets,
  presence: User,
  sensor: Gauge,
};

export const tileIcon = (kind: TileKind, icon?: HaIcon | null): LucideIcon => (icon && icon !== "auto" ? HA_ICON[icon] : BY_KIND[kind]);
