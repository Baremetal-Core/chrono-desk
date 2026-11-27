import { useEffect, useState } from "react";
import type { SystemStatus } from "@chrono-desk/shared";
import { useT } from "../../i18n";
import { usePolling } from "../../settings/usePolling";
import { useWakeStatus } from "../../shell/useWakeLock";
import { useDevice } from "../../settings/device";
import styles from "./System.module.css";

const GB = 1024 ** 3;
const fmtUp = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

/** Measures real frame rate; only runs while this app is mounted. */
function useFps() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let t0 = performance.now();
    const loop = (now: number) => {
      frames++;
      if (now - t0 >= 1000) {
        setFps(Math.round((frames * 1000) / (now - t0)));
        frames = 0;
        t0 = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}

function Meter({ label, value, text, warn }: { label: string; value: number; text: string; warn?: boolean }) {
  return (
    <div className={styles.meter}>
      <div className={styles.mhead}>
        <span>{label}</span>
        <b>{text}</b>
      </div>
      <div className={styles.track}>
        <i className={warn ? styles.warn : ""} style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
      </div>
    </div>
  );
}

export default function SystemApp() {
  const t = useT();
  const { data: s, error } = usePolling<SystemStatus>("/api/system", 5000);
  const fps = useFps();
  const wake = useWakeStatus();
  const dev = useDevice();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const a = () => setOnline(true);
    const b = () => setOnline(false);
    window.addEventListener("online", a);
    window.addEventListener("offline", b);
    return () => {
      window.removeEventListener("online", a);
      window.removeEventListener("offline", b);
    };
  }, []);
  const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const wakeText = { off: t("wakeStateOff"), active: t("wakeStateActive"), released: t("wakeStateReleased"), unsupported: t("wakeStateUnsupported"), error: `${t("wakeStateError")}${wake.error ? `: ${wake.error}` : ""}` }[wake.state];

  return (
    <div className={styles.app}>
      <section>
        <h3>{t("server")} {s ? `· ${s.hostname}` : ""}</h3>
        {s ? (
          <>
            <Meter label={t("cpuTemp")} value={(s.cpuTempC ?? 0) / 90} text={s.cpuTempC != null ? `${s.cpuTempC.toFixed(1)} °C` : "—"} warn={(s.cpuTempC ?? 0) > 75} />
            <Meter label={`${t("load")} (1/5/15)`} value={s.load[0] / 4} text={s.load.map((l) => l.toFixed(2)).join("  ")} warn={s.load[0] > 3} />
            <Meter label={t("memory")} value={s.memUsed / s.memTotal} text={`${(s.memUsed / GB).toFixed(1)} / ${(s.memTotal / GB).toFixed(1)} GB`} warn={s.memUsed / s.memTotal > 0.9} />
            {s.diskTotal != null && s.diskUsed != null && (
              <Meter label={t("disk")} value={s.diskUsed / s.diskTotal} text={`${(s.diskUsed / GB).toFixed(1)} / ${(s.diskTotal / GB).toFixed(1)} GB`} warn={s.diskUsed / s.diskTotal > 0.9} />
            )}
            <div className={styles.kv}>
              <span>{t("uptime")}</span>
              <b>{fmtUp(s.uptimeSec)}</b>
              <span>{t("version")}</span>
              <b>
                {s.appVersion} · Node {s.nodeVersion}
              </b>
            </div>
          </>
        ) : (
          <div className={styles.dim}>{error ?? t("loading")}</div>
        )}
      </section>
      <section>
        <h3>{t("client")}</h3>
        <Meter label={t("fps")} value={fps / 60} text={`${fps}`} warn={fps < 30} />
        {heap && <Meter label={t("jsHeap")} value={heap.usedJSHeapSize / (512 * 1024 * 1024)} text={`${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB`} />}
        <div className={styles.kv}>
          <span>{t("wakeLock")}</span>
          <b className={wake.state === "active" ? styles.ok : wake.state === "off" ? "" : styles.bad}>{wakeText}</b>
          <span>{t("network")}</span>
          <b className={online ? styles.ok : styles.bad}>{online ? t("online") : t("offline")}</b>
          <span>{t("deviceId")}</span>
          <b>{dev.deviceId}</b>
          <span>Screen</span>
          <b>
            {innerWidth}×{innerHeight} @{devicePixelRatio}
          </b>
        </div>
      </section>
    </div>
  );
}
