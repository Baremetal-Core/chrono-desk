import { Battery, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, PlugZap } from "lucide-react";
import type { InfraDeviceState } from "@chrono-desk/shared";
import { useT } from "../i18n";

/** "87%" with a battery icon (bolt while charging; amber at 20 % or less, red at 10 % or less, on battery). */
export function BatteryBadge({ battery, size = 18, className }: { battery: NonNullable<InfraDeviceState["battery"]>; size?: number; className?: string }) {
  const t = useT();
  const { pct, charging, onAc } = battery;
  const Icon = charging ? BatteryCharging : onAc && pct >= 99 ? PlugZap : pct >= 90 ? BatteryFull : pct >= 50 ? BatteryMedium : pct > 20 ? Battery : BatteryLow;
  const color = !onAc && pct <= 10 ? "var(--md-critical)" : !onAc && pct <= 20 ? "var(--md-warning)" : charging ? "var(--md-healthy)" : undefined;
  return (
    <span className={className} style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", color }} title={`${t("battery")} ${pct}%${charging ? ` · ${t("charging")}` : onAc ? ` · ${t("onAc")}` : ""}`}>
      <Icon size={size} strokeWidth={2} />
      {pct}%
    </span>
  );
}
