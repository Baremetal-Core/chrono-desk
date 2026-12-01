import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { autoFullscreenAllowed } from "./fullscreen";
import { FullscreenButton } from "./FullscreenButton";
import { AnimatePresence, motion } from "motion/react";
import { useAnimation } from "../animation/profiles";
import { APPS, type AppId } from "../apps/registry";
import { useT } from "../i18n";
import { useDevice } from "../settings/device";
import { useEffective } from "../settings/effective";
import { IconBack, IconGrid } from "../ui/icons";
import { Dashboard } from "../dashboard/Dashboard";
import { Launcher } from "./Launcher";
import { ImmersiveStage } from "./Stage";
import { layerOff, layerOn, pickTransition, type Concrete, type Nav } from "./transitions";
import { useActivity } from "./useActivity";
import { useWakeLock } from "./useWakeLock";
import { autoMode } from "./modes";
import { useLive } from "../settings/live";
import styles from "./Shell.module.css";

type View = "dashboard" | "launcher" | AppId;

const variants = {
  enter: (n: Nav) => layerOff(n, true),
  center: layerOn,
  exit: (n: Nav) => layerOff(n, false),
};

/**
 * Navigation shell. The dashboard is home; the immersive clock is one swipe away.
 *  - launcher: grid button / dock, or swipe up on the clock; swipe down returns to the dashboard
 *  - swipe left: next screen (dashboard, then the app order); swipe right: back (previous screen in the history,
 *    or the previous screen in that order), so quick swipes cycle through every screen
 * Apps unmount when closed, so hidden apps never keep rendering or polling.
 */
export function Shell() {
  const dev = useDevice();
  const eff = useEffective();
  const anim = useAnimation();
  const t = useT();
  const [view, setView] = useState<View>("dashboard");
  const [nav, setNav] = useState<Nav>({ axis: "y", dir: 1, kind: "fade" });
  const [sleeping, setSleeping] = useState(false);
  const [hint, setHint] = useState(true);
  const history = useRef<View[]>([]);
  const viewRef = useRef(view);
  viewRef.current = view;
  const orderRef = useRef(eff.visibleApps);
  orderRef.current = eff.visibleApps;
  const transitionRef = useRef(dev.transition);
  transitionRef.current = dev.transition;

  const idleFor = useActivity(() => setHint(true));
  useWakeLock(dev.wakeLock !== "system" && !sleeping);

  const navigate = useCallback((to: View, axis: Nav["axis"], dir: 1 | -1, push = true, kind?: Concrete) => {
    const from = viewRef.current;
    if (to === from) return;
    if (push) history.current = [...history.current.slice(-19), from];
    viewRef.current = to; // update now: a second swipe may arrive before React re-renders
    setNav({ axis, dir, kind: kind ?? pickTransition(transitionRef.current) });
    setView(to);
  }, []);

  const home = useCallback(
    (kind?: Concrete) => {
      history.current = [];
      navigate("dashboard", "y", -1, false, kind);
    },
    [navigate],
  );

  /** Previous screen: pop the history, or fall back to the previous app in the order. */
  const back = useCallback(() => {
    const prev = history.current.pop();
    if (prev) return navigate(prev, prev === "launcher" ? "y" : "x", -1, false);
    const v = viewRef.current;
    if (v === "launcher") return;
    const order: View[] = ["dashboard", ...orderRef.current];
    const i = order.indexOf(v);
    if (i >= 0) navigate(order[(i - 1 + order.length) % order.length]!, "x", -1);
  }, [navigate]);

  const forward = useCallback(() => {
    const v = viewRef.current;
    if (v === "launcher") return;
    const order: View[] = ["dashboard", ...orderRef.current];
    const i = order.indexOf(v);
    if (i >= 0) navigate(order[(i + 1) % order.length]!, "x", 1);
  }, [navigate]);

  // Automatic modes (all opt-in, see modes.ts) and, in Auto Sleep mode, sleep. One cheap 1 s check, plus a check
  // whenever the media state changes so "open Media mode on play" reacts at once.
  const { media } = useLive();
  const active = media?.active ?? null;
  const mediaRef = useRef<{ prev: typeof active | undefined; cur: typeof active | undefined }>({ prev: undefined, cur: undefined });
  const applyMode = useCallback(
    (target: ReturnType<typeof autoMode>) => {
      if (target === "dashboard") home("fade");
      else if (target === "clock") navigate("clock", "y", 1, true, "fade");
      else if (target === "media") navigate("media", "y", 1, true, "fade");
    },
    [home, navigate],
  );
  const modeInput = (idleSec: number) => ({
    view: viewRef.current,
    idleSec,
    returnAfterSec: dev.returnToClockSec,
    ambientAfterSec: dev.ambientAfterSec,
    mediaModeOnPlay: dev.mediaModeOnPlay,
    prevMedia: mediaRef.current.prev,
    media: mediaRef.current.cur,
  });
  const modeRef = useRef(modeInput);
  modeRef.current = modeInput;
  useEffect(() => {
    const m = mediaRef.current;
    if (media === null) return; // not loaded yet
    m.prev = m.cur;
    m.cur = active ? { ...active } : null;
    applyMode(autoMode({ ...modeRef.current(idleFor()), prevMedia: m.prev, media: m.cur }));
  }, [media, active?.id, active?.status, applyMode, idleFor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = setInterval(() => {
      const idle = idleFor();
      // Time-based rules only: a stale "playback started" must not fire again.
      applyMode(autoMode({ ...modeRef.current(idle), prevMedia: mediaRef.current.cur, media: mediaRef.current.cur }));
      if (dev.wakeLock === "auto" && idle > dev.idleSleepSec) setSleeping(true);
      if (idle > 6) setHint(false);
    }, 1000);
    return () => clearInterval(id);
  }, [dev.wakeLock, dev.idleSleepSec, idleFor, applyMode]);

  useEffect(() => {
    if (dev.wakeLock !== "auto") setSleeping(false);
  }, [dev.wakeLock]);

  // Fullscreen needs a user gesture: try on the first touches until it succeeds or is refused.
  useEffect(() => {
    if (!dev.fullscreenOnTouch) return;
    let tries = 0;
    const go = () => {
      if (document.fullscreenElement || !autoFullscreenAllowed() || tries++ > 2) return;
      document.documentElement.requestFullscreen?.().catch(() => undefined);
    };
    window.addEventListener("pointerup", go);
    return () => window.removeEventListener("pointerup", go);
  }, [dev.fullscreenOnTouch]);

  // Keyboard (handy on desktop): ← back, → next, ↑ launcher, ↓ dashboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,select,textarea")) return;
      if (e.key === "ArrowRight") forward();
      else if (e.key === "ArrowLeft") back();
      else if (e.key === "ArrowUp" && (viewRef.current === "clock" || viewRef.current === "dashboard")) navigate("launcher", "y", 1);
      else if (e.key === "ArrowDown") home();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [forward, back, home, navigate]);

  const start = useRef<{ x: number; y: number; t: number; upOnly?: boolean; dashUp?: boolean } | null>(null);
  // A drag that navigated must not also "click" whatever was under the finger (e.g. a dashboard card).
  const swipedAt = useRef(0);
  const onClickCapture = (e: React.MouseEvent) => {
    if (performance.now() - swipedAt.current < 400) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  const onDown = (e: React.PointerEvent) => {
    // Controls opt out of swipes, except from the bottom edge (the launcher gesture starts there).
    const edge = e.clientY > innerHeight * 0.82;
    const target = e.target as HTMLElement;
    const onControl = !!target.closest("input,select,textarea,[data-noswipe]");
    // On a dashboard that fits the screen (nothing to scroll) a swipe up anywhere opens the launcher, also over tiles
    // and cards; not from sliders or inputs, and not while a popup (thermostat, player…) is open.
    const frame = viewRef.current === "dashboard" ? document.querySelector<HTMLElement>("[data-dashboard-frame]") : null;
    const dashUp = !!frame && frame.scrollHeight <= frame.clientHeight + 1 && !target.closest("input,select,textarea") && !document.querySelector('[role="dialog"]');
    start.current = onControl && !edge && !dashUp ? null : { x: e.clientX, y: e.clientY, t: performance.now(), upOnly: onControl, dashUp };
  };
  const onUp = useCallback(
    (e: React.PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      const dt = Math.max(1, performance.now() - s.t);
      const v = viewRef.current;

      // Swipe up from the bottom edge opens the launcher from any full-screen view (anywhere on the clock and on a
      // dashboard that does not scroll). The edge start keeps scrolling lists working.
      const fromBottom = s.y > innerHeight * 0.82;
      if (dy < 0 && v !== "launcher" && ady > adx * 1.4 && (ady >= innerHeight * 0.1 || (ady >= innerHeight * 0.04 && ady / dt >= 0.5)) && (fromBottom || v === "clock" || s.dashUp)) {
        swipedAt.current = performance.now();
        navigate("launcher", "y", 1);
        return;
      }
      if (s.upOnly) return; // started on a control: only the launcher gesture applies
      // Sideways: a long drag, or a short quick flick (so fast successive swipes register).
      const longX = adx >= innerWidth * 0.09;
      const flickX = adx >= innerWidth * 0.035 && adx / dt >= 0.5;
      if (adx > ady * 1.4 && (longX || flickX)) {
        swipedAt.current = performance.now();
        if (dx < 0) forward();
        else back();
        return;
      }

      const longY = ady >= innerHeight * 0.1;
      const flickY = ady >= innerHeight * 0.04 && ady / dt >= 0.5;
      // The dashboard scrolls on small screens, so it ignores vertical swipes (launcher via header/dock).
      if (v !== "dashboard" && ady > adx * 1.4 && (longY || flickY)) {
        swipedAt.current = performance.now();
        if (dy < 0 && v === "clock") navigate("launcher", "y", 1);
        else if (dy > 0 && (v === "launcher" || v === "clock")) home();
        else if (dy > 0 && v !== "clock" && s.y < innerHeight * 0.14) navigate("launcher", "y", -1);
      }
    },
    [forward, back, home, navigate],
  );

  const app = view !== "launcher" && view !== "dashboard" ? APPS[view] : null;
  const d = anim.transitionMs / 1000;

  return (
    <div className={styles.shell} onPointerDown={onDown} onPointerUp={onUp} onClickCapture={onClickCapture}>
      <AnimatePresence initial={false} custom={nav}>
        <motion.div
          key={view}
          className={styles.layer}
          custom={nav}
          variants={variants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: d, ease: [0.22, 0.8, 0.2, 1] }}
        >
          {view === "dashboard" && <Dashboard onOpen={(id) => navigate(id, "y", 1)} onLauncher={() => navigate("launcher", "y", 1)} />}
          {view === "clock" && (
            <ImmersiveStage>
              <Suspense fallback={null}>
                <APPS.clock.component />
              </Suspense>
              <button className={`${styles.navBtn} ${styles.navLeft} ${hint ? styles.navOn : ""}`} onClick={() => home()} aria-label={t("dashboard")}>
                <IconBack size={44} />
              </button>
              <button className={`${styles.navBtn} ${hint ? styles.navOn : ""}`} onClick={() => navigate("launcher", "y", 1)} aria-label={t("openLauncher")}>
                <IconGrid size={44} />
              </button>
            </ImmersiveStage>
          )}
          {view === "launcher" && (
            <ImmersiveStage>
              <Launcher onOpen={(id) => navigate(id, "y", 1)} onDashboard={() => home()} />
            </ImmersiveStage>
          )}
          {app && view !== "clock" && (
            <ImmersiveStage>
              <header className={styles.header}>
                <button className={styles.back} onClick={() => (history.current.length ? back() : home())} aria-label={t("back")}>
                  <IconBack size={44} />
                </button>
                <motion.span layoutId={`icon-${view}`} className={styles.headIcon} style={{ backgroundImage: `linear-gradient(145deg, ${app.accent[0]}, ${app.accent[1]})` }}>
                  <app.Icon size={46} />
                </motion.span>
                <h1>{t(app.nameKey)}</h1>
                <FullscreenButton className={styles.fs} size={36} />
                <button className={styles.home} onClick={() => home()} aria-label={t("dashboard")}>
                  {t("dashboard")}
                </button>
              </header>
              <div className={styles.body}>
                <Suspense fallback={null}>
                  <app.component />
                </Suspense>
              </div>
            </ImmersiveStage>
          )}
        </motion.div>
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
