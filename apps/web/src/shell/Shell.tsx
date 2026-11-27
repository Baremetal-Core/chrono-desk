import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useAnimation } from "../animation/profiles";
import { APPS, type AppId } from "../apps/registry";
import { useT } from "../i18n";
import { useDevice } from "../settings/device";
import { IconBack, IconGrid } from "../ui/icons";
import { Launcher } from "./Launcher";
import { useActivity } from "./useActivity";
import { useWakeLock } from "./useWakeLock";
import styles from "./Shell.module.css";

type View = "launcher" | AppId;

/**
 * Navigation shell: the clock is always the home screen. Swipe up (or the discreet button) opens the launcher,
 * swipe down returns. Apps unmount when closed, so hidden apps never keep rendering or polling.
 */
export function Shell() {
  const dev = useDevice();
  const anim = useAnimation();
  const t = useT();
  const [view, setView] = useState<View>("clock");
  const [sleeping, setSleeping] = useState(false);
  const [hint, setHint] = useState(true);
  const viewRef = useRef(view);
  viewRef.current = view;

  const idleFor = useActivity(() => setHint(true));

  useWakeLock(dev.wakeLock !== "system" && !sleeping);

  // Idle policy: auto-return to the clock and (in Auto Sleep mode) sleep. One cheap 1 s check.
  useEffect(() => {
    const id = setInterval(() => {
      const idle = idleFor();
      if (dev.returnToClockSec > 0 && viewRef.current !== "clock" && idle > dev.returnToClockSec) setView("clock");
      if (dev.wakeLock === "auto" && idle > dev.idleSleepSec) setSleeping(true);
      if (idle > 6) setHint(false);
    }, 1000);
    return () => clearInterval(id);
  }, [dev.returnToClockSec, dev.wakeLock, dev.idleSleepSec, idleFor]);

  useEffect(() => {
    if (dev.wakeLock !== "auto") setSleeping(false);
  }, [dev.wakeLock]);

  // Fullscreen needs a user gesture: try on the first touches until it succeeds or is refused.
  useEffect(() => {
    if (!dev.fullscreenOnTouch) return;
    let tries = 0;
    const go = () => {
      if (document.fullscreenElement || tries++ > 2) return;
      document.documentElement.requestFullscreen?.().catch(() => undefined);
    };
    window.addEventListener("pointerup", go);
    return () => window.removeEventListener("pointerup", go);
  }, [dev.fullscreenOnTouch]);

  const start = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = useCallback((e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dy) < 110 || Math.abs(dx) > Math.abs(dy) * 0.7) return;
    const v = viewRef.current;
    if (dy < 0 && v === "clock") setView("launcher");
    else if (dy > 0 && v === "launcher") setView("clock");
    else if (dy > 0 && v !== "clock" && s.y < innerHeight * 0.14) setView("launcher");
  }, []);

  const app = view !== "launcher" ? APPS[view] : null;
  const d = anim.transitionMs / 1000;

  return (
    <div className={styles.shell} onPointerDown={onDown} onPointerUp={onUp}>
      <AnimatePresence initial={false}>
        {view === "clock" && (
          <motion.div
            key="clock"
            className={styles.layer}
            initial={{ opacity: 0, scale: 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={{ duration: d }}
          >
            <Suspense fallback={null}>
              <APPS.clock.component />
            </Suspense>
            <button className={`${styles.navBtn} ${hint ? styles.navOn : ""}`} onClick={() => setView("launcher")} aria-label={t("openLauncher")}>
              <IconGrid size={44} />
            </button>
          </motion.div>
        )}
        {view === "launcher" && (
          <motion.div key="launcher" className={styles.layer} exit={{ opacity: 0 }} transition={{ duration: d }}>
            <Launcher onOpen={setView} />
          </motion.div>
        )}
        {app && view !== "clock" && (
          <motion.div
            key={view}
            className={styles.layer}
            initial={{ opacity: 0, y: 60, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.97 }}
            transition={{ ...anim.spring }}
          >
            <header className={styles.header}>
              <button className={styles.back} onClick={() => setView("launcher")} aria-label={t("back")}>
                <IconBack size={44} />
              </button>
              <motion.span layoutId={`icon-${view}`} className={styles.headIcon} style={{ backgroundImage: `linear-gradient(145deg, ${app.accent[0]}, ${app.accent[1]})` }}>
                <app.Icon size={46} />
              </motion.span>
              <h1>{t(app.nameKey)}</h1>
              <button className={styles.home} onClick={() => setView("clock")} aria-label={t("appClock")}>
                {t("appClock")}
              </button>
            </header>
            <div className={styles.body}>
              <Suspense fallback={null}>
                <app.component />
              </Suspense>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {sleeping && (
        <div
          className={styles.sleep}
          onPointerDown={(e) => {
            e.stopPropagation();
            setSleeping(false);
          }}
        />
      )}
    </div>
  );
}
