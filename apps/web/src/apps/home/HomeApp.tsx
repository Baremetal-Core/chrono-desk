import { useState, type ComponentType } from "react";
import type { HaEntity, HaStatus } from "@chrono-desk/shared";
import { useT } from "../../i18n";
import { usePolling } from "../../settings/usePolling";
import { IconBulb, IconFan, IconPlay, IconPower, IconSnow, IconTv } from "../../ui/icons";
import styles from "./Home.module.css";

const ICONS: Record<string, ComponentType<{ size?: number }>> = {
  light: IconBulb,
  fan: IconFan,
  climate: IconSnow,
  media_player: IconTv,
  scene: IconPlay,
  script: IconPlay,
  switch: IconPower,
  input_boolean: IconPower,
};

const isAction = (d: string) => d === "scene" || d === "script";

export default function HomeApp() {
  const t = useT();
  const { data, error, refresh } = usePolling<HaStatus>("/api/ha", 1500);
  // Optimistic state: show the expected result at once, but fall back to the server as soon as it reports a
  // change from the state we started at (so e.g. "on" becomes "cool"), or after 6 s.
  const [pending, setPending] = useState<Record<string, { from: string; state: string; until: number }>>({});

  const toggle = async (e: HaEntity) => {
    const next = isAction(e.domain) ? e.state : e.state === "on" ? "off" : "on";
    setPending((p) => ({ ...p, [e.id]: { from: e.state, state: next, until: Date.now() + 6000 } }));
    try {
      const r = await fetch("/api/ha/toggle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entityId: e.id }) });
      if (!r.ok) throw new Error(String(r.status));
      // Home Assistant applies the change within a moment: re-read a few times instead of waiting for the next poll.
      [250, 800, 1800].forEach((ms) => setTimeout(refresh, ms));
    } catch {
      setPending(({ [e.id]: _drop, ...rest }) => rest);
    }
  };

  if (!data) return <div className={styles.msg}>{error ? t("offline") : t("loading")}</div>;
  if (!data.configured || !data.tokenSet) return <div className={styles.msg}>{t("haNotConfigured")}</div>;
  if (!data.entities.length) return <div className={styles.msg}>{t("haNoDevices")}</div>;

  return (
    <div className={styles.app}>
      {data.error && <div className={styles.error}>{data.error}</div>}
      <div className={styles.grid}>
        {data.entities.map((e) => {
          const p = pending[e.id];
          const state = p && p.until > Date.now() && e.state === p.from ? p.state : e.state;
          const unavailable = state === "unavailable" || state === "unknown";
          const on = !unavailable && state !== "off" && !isAction(e.domain);
          const Icon = ICONS[e.domain] ?? IconPower;
          return (
            <button key={e.id} className={`${styles.tile} ${on ? styles.on : ""} ${unavailable ? styles.off : ""}`} onClick={() => !unavailable && void toggle(e)}>
              <Icon size={92} />
              <div className={styles.name}>{e.name}</div>
              <div className={styles.state}>{unavailable ? t("haUnavailable") : isAction(e.domain) ? t("run") : state === "on" ? t("on") : state === "off" ? t("off") : state}</div>
              {!isAction(e.domain) && (
                <span className={`${styles.knob} ${on ? styles.knobOn : ""}`}>
                  <i />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
