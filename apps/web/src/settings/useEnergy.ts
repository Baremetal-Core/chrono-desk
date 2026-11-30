import type { EnergyPayload } from "@chrono-desk/shared";
import { usePolling } from "./usePolling";

/** Energy figures from the server (Home Assistant sensors + statistics), refreshed every 30 s while shown. */
export function useEnergy(enabled = true) {
  const { data, error } = usePolling<EnergyPayload>("/api/energy", 30_000, enabled);
  return { energy: data, offline: !!error };
}
