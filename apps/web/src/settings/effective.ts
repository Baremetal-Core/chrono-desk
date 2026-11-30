import { useDevice } from "./device";
import { useShared } from "./shared";

const pick = (o: "shared" | "on" | "off", shared: boolean) => (o === "shared" ? shared : o === "on");

/** Shared (server) settings with this device's overrides applied. Read these instead of `useShared().config`. */
export function useEffective() {
  const dev = useDevice();
  const { config } = useShared();
  const known = new Set(config.appOrder);
  const appOrder = dev.appOrder
    ? [...dev.appOrder.filter((id) => known.has(id)), ...config.appOrder.filter((id) => !dev.appOrder!.includes(id))]
    : config.appOrder;
  return {
    showLunar: pick(dev.showLunar, config.showLunar),
    showHolidays: pick(dev.showHolidays, config.showHolidays),
    weatherPlace: dev.weatherPlace ?? config.weather,
    appOrder,
    /** Apps that can be opened: the order without apps switched off in settings. */
    visibleApps: appOrder.filter((id) => id !== "energy" || config.energy.enabled),
    energyEnabled: config.energy.enabled,
    /** Dashboard widgets for this display (its own layout, or the shared one). */
    layout: dev.dashboardLayout ?? config.dashboard.widgets,
  };
}
