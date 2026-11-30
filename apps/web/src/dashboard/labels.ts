import { useMemo } from "react";
import { useT, type Key } from "../i18n";
import type { TileLabels } from "./model";

const HVAC: Record<string, Key> = { off: "off", cool: "hvacCool", heat: "hvacHeat", dry: "hvacDry", auto: "hvacAuto", heat_cool: "hvacAuto", fan_only: "hvacFan" };

/** Localized words for Home Assistant tiles. */
export function useTileLabels(): TileLabels {
  const t = useT();
  return useMemo(
    () => ({
      on: t("on"),
      off: t("off"),
      unavailable: t("haUnavailable"),
      run: t("run"),
      home: t("home"),
      away: t("away"),
      detected: t("detected"),
      clear: t("clear"),
      hvac: (m: string) => (HVAC[m] ? t(HVAC[m]!) : m),
    }),
    [t],
  );
}
