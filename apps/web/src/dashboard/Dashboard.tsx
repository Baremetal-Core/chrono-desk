import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { AlertTriangle, Clock3, Command, Grid2x2, House, Inbox, LayoutDashboard, Music, Wifi, WifiOff, type LucideIcon } from "lucide-react";
import type { DashboardWidget } from "@chrono-desk/shared";
import { APPS, type AppId } from "../apps/registry";
import { useT } from "../i18n";
import { clockText } from "../core/eventText";
import { useClockMinute } from "../faces/useClock";
import { useDevice } from "../settings/device";
import { useShared } from "../settings/shared";
import { useEffective } from "../settings/effective";
import { useLive } from "../settings/live";
import { usePixelShift } from "../shell/Stage";
import { mockScenario, placeEnergy, resolveLayout, rowSpecs, withEnergy, type MockScenario } from "./model";
import { WIDGETS, type WidgetDef } from "./widgets";
import { OverlayContext } from "./HomeControls";
import { FullscreenButton } from "../shell/FullscreenButton";
import { QuoteBar } from "./QuoteBar";
import { cycleRound, gradientOf, gradientVars, mixGradients } from "../core/gradients";
import styles from "./Dashboard.module.css";

// The other apps open from their cards or the launcher.
const DOCK: { id: AppId; Icon: LucideIcon; color: string }[] = [
  { id: "clock", Icon: Clock3, color: "var(--md-warm)" },
  { id: "media", Icon: Music, color: "var(--md-media)" },
  { id: "home", Icon: House, color: "var(--md-primary)" },
];

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  return online;
}

function WidgetCard({ def, widget, mock, onOpen }: { def: WidgetDef<unknown>; widget: DashboardWidget; mock: MockScenario | null; onOpen: (id: AppId) => void }) {
  const t = useT();
  const clock = useClockMinute();
  const state = def.useData(mock);
  const app = def.app;
  const [popup, setPopup] = useState(false);
  // A widget with a popup (Now playing) opens it in place; the popup itself can open the full app.
  const open = def.Popup && state.status === "ready" ? () => setPopup(true) : app ? () => onOpen(app) : undefined;
  const onKey = (e: KeyboardEvent) => {
    if (open && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      open();
    }
  };
  const gradient = gradientOf(widget);
  const style = { "--span": widget.width, "--min-h": `${def.minHeight}px`, "--label": def.accent, ...gradientVars(gradient) } as CSSProperties;
  return (
    <section
      className={styles.card}
      style={style}
      data-widget={def.type}
      data-gradient={gradient ?? undefined}
      data-state={state.status}
      role={open ? "button" : undefined}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? `${t("dashboardOpen")} ${t(APPS[app!].nameKey)}` : undefined}
      onClick={open}
      onKeyDown={onKey}
    >
      <header className={styles.cardHead}>
        <span className={styles.cardTitle}>
          {def.titleIcon && <def.Icon size={22} strokeWidth={1.8} />}
          <span className={styles.titleText}>{state.status === "ready" && def.Title ? <def.Title data={state.data} mock={mock} options={widget.options} onOpen={onOpen} /> : t(def.nameKey)}</span>
        </span>
        {state.status === "ready" && state.stale && (
          <span className={styles.stale}>
            {t("stale")}
            {state.updatedAt ? ` · ${t("updatedAt", { t: clockText(state.updatedAt, clock.tz, clock.format) })}` : ""}
          </span>
        )}
        {state.status === "ready" && def.Badge && (
          <span className={styles.badge}>
            <def.Badge data={state.data} mock={mock} options={widget.options} onOpen={onOpen} />
          </span>
        )}
      </header>
      <div className={styles.cardBody}>
        {state.status === "ready" && <def.View data={state.data} mock={mock} options={widget.options} onOpen={onOpen} />}
        {state.status === "loading" && (
          <div className={styles.placeholder}>
            <span className={styles.skeleton} />
            <span className={styles.skeleton} />
            <span>{t("loading")}</span>
          </div>
        )}
        {state.status === "empty" && (
          <div className={styles.placeholder}>
            <Inbox size={26} />
            <span>{state.message}</span>
            {state.action && (
              <button
                className={styles.action}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(state.action!.app);
                }}
              >
                {t(state.action.label)}
              </button>
            )}
          </div>
        )}
        {state.status === "error" && (
          <div className={`${styles.placeholder} ${styles.error}`}>
            <AlertTriangle size={26} />
            <span>{state.message}</span>
          </div>
        )}
      </div>
      {popup && def.Popup && state.status === "ready" && <def.Popup data={state.data} mock={mock} options={widget.options} onOpen={onOpen} onClose={() => setPopup(false)} />}
    </section>
  );
}

/** The home screen: a 12-column Bento grid of widgets, a status header and a navigation dock. */
export function Dashboard({ onOpen, onLauncher }: { onOpen: (id: AppId) => void; onLauncher: () => void }) {
  const t = useT();
  const dev = useDevice();
  const { status } = useShared();
  const online = useOnline();
  const shift = usePixelShift(dev.pixelShift);
  const eff = useEffective();
  const { night } = useClockMinute();
  const theme = dev.theme === "auto" ? (night ? "midnight" : "light") : dev.theme;
  const mock = useMemo(() => mockScenario(location.search), []);
  // Demo data (?mock=…) adds the energy card; otherwise it is shown when in the layout and switched on.
  const widgets = useMemo(() => {
    const layout = resolveLayout({ widgets: eff.layout }, WIDGETS);
    return mock ? placeEnergy(layout, "energy-mock") : withEnergy(layout, eff.energyEnabled);
  }, [eff.layout, eff.energyEnabled, mock]);
  // Optional: a new gradient mix every N minutes on this display (the saved layout keeps its colours).
  const { parts } = useClockMinute();
  const round = dev.gradientCycleMin > 0 ? cycleRound(parts, dev.gradientCycleMin) : null;
  const shown = useMemo(() => (round == null ? widgets : mixGradients(widgets, round)), [widgets, round]);
  const rows = rowSpecs(widgets.map((w) => ({ width: w.width, weight: WIDGETS[w.type].rowWeight, min: WIDGETS[w.type].rowMin })));
  // The live event stream is the honest signal: it drops within seconds when the server goes away (the shared
  // config is only re-read every few minutes). Without EventSource support, fall back to the config status.
  const { streaming } = useLive();
  const connected = online && (typeof EventSource === "undefined" ? status === "ok" : streaming);
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);

  return (
    <main className={styles.dashboard} data-theme={theme}>
      <OverlayContext.Provider value={overlay}>
        <div className={styles.frame} data-dashboard-frame style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}>
          <header className={styles.header}>
            <div className={styles.brand}>
              <Command size={30} strokeWidth={1.8} className={styles.mark} />
              <span>
                chronodesk<i>.</i>
              </span>
            </div>
            {dev.showQuote && <QuoteBar />}
            <div className={styles.status} data-compact={dev.showQuote || undefined}>
              {mock && <span className={styles.mock}>{t("dashboardMock")} · {mock}</span>}
              <span className={styles.net} data-ok={connected}>
                {connected ? <Wifi size={22} /> : <WifiOff size={22} />}
                <span>{connected ? t("homeNetwork") : !online ? t("offline") : status === "loading" ? t("loading") : t("reconnecting")}</span>
              </span>
            </div>
            <FullscreenButton className={styles.iconBtn} size={24} />
          <button className={styles.iconBtn} onClick={onLauncher} aria-label={t("openLauncher")}>
              <Grid2x2 size={26} strokeWidth={1.7} />
            </button>
          </header>

          {/* Row minimums are sized for a 1080 px tall screen; shorter screens scale them down instead of scrolling. */}
          <div className={styles.grid} style={{ "--rows": rows.map((r) => `minmax(min(${r.min}px, ${((r.min / 1080) * 100).toFixed(1)}vh), ${r.weight}fr)`).join(" ") } as CSSProperties}>
            {shown.map((w) => (
              <WidgetCard key={w.id} def={WIDGETS[w.type]} widget={w} mock={mock} onOpen={onOpen} />
            ))}
          </div>

          <nav className={styles.dock} aria-label={t("openLauncher")}>
            <button className={styles.dockItem} data-active aria-current="page" aria-label={t("dashboard")} title={t("dashboard")}>
              <LayoutDashboard size={28} strokeWidth={1.7} />
            </button>
            {DOCK.map(({ id, Icon, color }) => (
              <button key={id} className={styles.dockItem} style={{ "--c": color } as CSSProperties} onClick={() => onOpen(id)} aria-label={t(APPS[id].nameKey)} title={t(APPS[id].nameKey)}>
                <Icon size={28} strokeWidth={1.7} />
              </button>
            ))}
            <button className={styles.dockItem} onClick={onLauncher} aria-label={t("openLauncher")} title={t("openLauncher")}>
              <Grid2x2 size={28} strokeWidth={1.7} />
            </button>
          </nav>
        </div>
      </OverlayContext.Provider>
      <div ref={setOverlay} className={styles.overlay} />
    </main>
  );
}
