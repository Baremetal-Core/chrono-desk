import { useState } from "react";
import { haTiles } from "../../dashboard/model";
import { useTileLabels } from "../../dashboard/labels";
import { HomeTiles } from "../../dashboard/HomeTiles";
import { OverlayContext } from "../../dashboard/HomeControls";
import { useT } from "../../i18n";
import { useAuth } from "../../settings/auth";
import { useHaCommands } from "../../settings/useHaCommands";
import styles from "./Home.module.css";

/**
 * Full-screen smart home: the same tiles as the dashboard, larger. Taps act at once (confirmed by Home Assistant
 * afterwards); tapping a tile with more controls (AC, dimmable light) opens its panel.
 */
export default function HomeApp() {
  const t = useT();
  const labels = useTileLabels();
  const { can } = useAuth();
  const { ha } = useHaCommands();
  const control = can("control");
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);

  if (!ha) return <div className={styles.msg}>{t("loading")}</div>;
  if (!ha.configured || !ha.tokenSet) return <div className={styles.msg}>{t("haNotConfigured")}</div>;
  if (!ha.entities.length) return <div className={styles.msg}>{t("haNoDevices")}</div>;

  const tiles = haTiles(ha.entities, labels);
  return (
    <OverlayContext.Provider value={overlay}>
    <div className={styles.app}>
      <div className={styles.top}>
        {!control && <div className={styles.hint}>{t("readOnlyHint")}</div>}
        <span className={styles.mode} data-live={ha.mode === "live"}>
          <i />
          {ha.mode === "live" ? t("liveOn") : t("livePolling")}
        </span>
      </div>
      {ha.error && <div className={styles.error}>{ha.error}</div>}
      <div className={styles.grid}>
        <HomeTiles tiles={tiles} live purifier={ha.purifier} variant="app" />
      </div>
      <div ref={setOverlay} className={styles.overlay} />
    </div>
    </OverlayContext.Provider>
  );
}
