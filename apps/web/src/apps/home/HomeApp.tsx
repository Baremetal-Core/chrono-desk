import type { HaEntity } from "@chrono-desk/shared";
import { Minus, Plus } from "lucide-react";
import { haTiles } from "../../dashboard/model";
import { useTileLabels } from "../../dashboard/labels";
import { useT } from "../../i18n";
import { useAuth } from "../../settings/auth";
import { useHaCommands } from "../../settings/useHaCommands";
import { tileIcon } from "../../ui/haIcons";
import styles from "./Home.module.css";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Full-screen smart home. States are pushed by the server (Home Assistant WebSocket) and show what Home Assistant
 * confirmed; a command shows "Sending…" until the state changes, "Not confirmed" if it does not.
 */
export default function HomeApp() {
  const t = useT();
  const labels = useTileLabels();
  const { can } = useAuth();
  const { ha, run, stateOf } = useHaCommands();
  const control = can("control");

  if (!ha) return <div className={styles.msg}>{t("loading")}</div>;
  if (!ha.configured || !ha.tokenSet) return <div className={styles.msg}>{t("haNotConfigured")}</div>;
  if (!ha.entities.length) return <div className={styles.msg}>{t("haNoDevices")}</div>;

  const tiles = haTiles(ha.entities, labels);
  const byId = new Map(ha.entities.map((e) => [e.id, e]));
  const step = (e: HaEntity, dir: 1 | -1) => {
    if (e.domain === "light" && e.brightness != null) {
      return void run(e, { entityId: e.id, action: "brightness", value: clamp(Math.round(e.brightness / 10) * 10 + dir * 10, 10, 100) });
    }
    if (e.domain === "climate" && e.targetTemp != null) {
      const s = e.tempStep ?? 0.5;
      return void run(e, { entityId: e.id, action: "set_temperature", value: clamp(e.targetTemp + dir * s, e.minTemp ?? 16, e.maxTemp ?? 30) });
    }
  };

  return (
    <div className={styles.app}>
      <div className={styles.top}>
        {!control && <div className={styles.hint}>{t("readOnlyHint")}</div>}
        <span className={styles.mode} data-live={ha.mode === "live"}>
          <i />
          {ha.mode === "live" ? t("liveOn") : t("livePolling")}
        </span>
      </div>
      {ha.error && <div className={styles.error}>{ha.error}</div>}
      <div className={styles.grid} data-count={tiles.length > 6 ? "many" : "few"}>
        {tiles.map((tile) => {
          const e = byId.get(tile.id)!;
          const cmd = stateOf(tile.id);
          const Icon = tileIcon(tile.kind, tile.icon);
          const tappable = control && tile.toggleable;
          const adjustable = control && !tile.unavailable && ((e.domain === "light" && e.dimmable && e.state === "on" && e.brightness != null) || (e.domain === "climate" && e.state !== "off" && e.targetTemp != null));
          const isLight = e.domain === "light";
          return (
            <div key={tile.id} className={`${styles.tile} ${tile.active ? styles.on : ""} ${tile.unavailable ? styles.off : ""} ${tappable ? styles.tappable : ""}`} data-cmd={cmd.kind}>
              {/* The whole tile toggles; this button sits underneath the content, the +/- buttons above it. */}
              {tappable && (
                <button
                  className={styles.hit}
                  aria-label={`${tile.name}: ${tile.value}`}
                  aria-busy={cmd.kind === "pending" || undefined}
                  onClick={() => cmd.kind !== "pending" && void run(e, { entityId: e.id, action: "toggle" })}
                />
              )}
              <Icon size={72} strokeWidth={1.6} />
              <div className={styles.name}>{tile.name}</div>
              <div className={styles.value}>{tile.value}</div>
              <div className={styles.state}>
                {cmd.kind === "pending" && <span className={styles.pending}>{t("cmdPending")}</span>}
                {cmd.kind === "unconfirmed" && <span className={styles.warn}>{t("cmdUnconfirmed")}</span>}
                {cmd.kind === "failed" && <span className={styles.warn}>{t("cmdFailed", { e: cmd.error })}</span>}
                {cmd.kind === "idle" && tile.detail}
              </div>
              {adjustable && (
                <div className={styles.adjust}>
                  <button onClick={() => step(e, -1)} aria-label={isLight ? t("dimmer") : t("cooler")}>
                    <Minus size={40} />
                  </button>
                  <button onClick={() => step(e, 1)} aria-label={isLight ? t("brighter") : t("warmer")}>
                    <Plus size={40} />
                  </button>
                </div>
              )}
              {tile.toggleable && tile.kind !== "scene" && (
                <span className={`${styles.knob} ${tile.active ? styles.knobOn : ""}`}>
                  <i />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
