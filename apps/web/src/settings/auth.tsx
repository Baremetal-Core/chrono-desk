import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AuthMe, PairedDevice, Role } from "@chrono-desk/shared";
import { api } from "./api";

export interface AuthState {
  /** This display's pairing, or null when unpaired (read-only). `undefined` while loading. */
  device: PairedDevice | null | undefined;
  can: (role: Role) => boolean;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState<PairedDevice | null | undefined>(undefined);
  const refresh = useCallback(async () => {
    try {
      setDevice((await api<AuthMe>("/api/auth/me")).device);
    } catch {
      setDevice((d) => d ?? null); // offline: keep what we knew
    }
  }, []);
  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 10 * 60_000); // notice revocation
    return () => clearInterval(id);
  }, [refresh]);
  const value = useMemo<AuthState>(
    () => ({ device, can: (role) => !!device && (device.role === "admin" || role === "control"), refresh }),
    [device, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider missing");
  return v;
}
