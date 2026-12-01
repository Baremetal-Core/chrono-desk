import { useState } from "react";
import type { HaPurifier } from "@chrono-desk/shared";
import { Baby, Bell, Filter, Hand, Moon, MonitorSmartphone, Power, Sparkles, Wind } from "lucide-react";
import { useT, type Key } from "../i18n";
import { useHaCommands } from "../settings/useHaCommands";
import { FullPanel } from "./HomeControls";
import s from "./Purifier.module.css";

/** US EPA PM2.5 bands (µg/m³), with the colour and the words shown on the display. */
const BANDS: { max: number; color: string; key: Key }[] = [
  { max: 12, color: "#4ade80", key: "pmGood" },
  { max: 35.4, color: "#facc15", key: "pmModerate" },
  { max: 55.4, color: "#fb923c", key: "pmSensitive" },
  { max: 150.4, color: "#f87171", key: "pmUnhealthy" },
  { max: 250.4, color: "#c084fc", key: "pmVeryUnhealthy" },
  { max: Infinity, color: "#be123c", key: "pmHazardous" },
];
export const pm25Band = (v: number) => BANDS.find((b) => v <= b.max)!;

const MODE_KEY: Record<string, Key> = { auto: "hvacAuto", sleep: "modeSleep", silent: "modeSleep", manual: "modeManual", favorite: "modeManual" };
const MODE_ICON: Record<string, typeof Sparkles> = { auto: Sparkles, sleep: Moon, silent: Moon, manual: Hand, favorite: Hand };
const SCREEN_KEY: Record<string, Key> = { off: "screenOff", dim: "screenDim", on: "screenOn", bright: "screenOn" };

function useModeLabel() {
  const t = useT();
  return (m: string) => (MODE_KEY[m.toLowerCase()] ? t(MODE_KEY[m.toLowerCase()]!) : m);
}

/** The purifier's tile in Smart home: PM2.5 large and coloured, mode, and the power switch. */
export function PurifierTile({ p, live, onOpen, onToggle, tileClass, variant }: { p: HaPurifier; live: boolean; onOpen: () => void; onToggle: () => void; tileClass: Record<string, string>; variant: "card" | "app" }) {
  const t = useT();
  const modeLabel = useModeLabel();
  const band = p.pm25 != null ? pm25Band(p.pm25) : null;
  const usable = live && p.available;
  const stop = (e: React.MouseEvent, f: () => void) => (e.stopPropagation(), f());
  return (
    <div className={`${tileClass.tile} ${s.tile}`} data-kind="air" data-active={!!p.power} data-switch="true" data-usable={usable} data-unavailable={!p.available} data-noswipe={usable || undefined} style={{ "--band": band?.color ?? "var(--md-text-2)" } as React.CSSProperties}>
      {usable && <button className={tileClass.hit} onClick={(e) => stop(e, onOpen)} aria-label={`${p.name}: PM2.5 ${p.pm25 ?? "—"}`} />}
      <div className={tileClass.inner}>
        {variant === "app" && (
          <span className={tileClass.top}>
            <b>{p.power ? t("on") : t("off")}</b>
            {usable ? <button className={tileClass.switch} data-on={!!p.power} onClick={(e) => stop(e, onToggle)} tabIndex={-1} aria-hidden /> : <i className={tileClass.switch} data-on={!!p.power} />}
          </span>
        )}
        {usable ? (
          <button className={tileClass.icon} onClick={(e) => stop(e, onToggle)} aria-label={`${p.power ? t("turnOff") : t("turnOn")} ${t("purifier")}`}>
            <Wind size={variant === "app" ? 34 : 30} strokeWidth={1.8} />
          </button>
        ) : (
          <span className={tileClass.icon}>
            <Wind size={variant === "app" ? 34 : 30} strokeWidth={1.8} />
          </span>
        )}
        <span className={tileClass.name}>{t("purifier")}</span>
        <span className={tileClass.line}>
          <b className={s.pm}>{p.pm25 ?? "—"}</b>
          <span className={s.unit}>µg/m³ PM2.5</span>
          {p.mode && <span className={tileClass.detail}>· {modeLabel(p.mode)}</span>}
        </span>
      </div>
    </div>
  );
}

/** Full-screen purifier control: air quality gauge on the left, controls on the right. */
export function PurifierPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const modeLabel = useModeLabel();
  const { ha, runPurifier, purifierBusy, purifierError } = useHaCommands();
  const [level, setLevel] = useState<number | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const p = ha?.purifier;
  if (!p) return null;
  const band = p.pm25 != null ? pm25Band(p.pm25) : null;
  const frac = p.pm25 != null ? Math.min(1, p.pm25 / 150) : 0;
  const on = !!p.power;
  const shownLevel = level ?? p.level;
  const manual = (p.mode ?? "").toLowerCase() === "manual" || (p.mode ?? "").toLowerCase() === "favorite";
  const manualMode = p.modes.find((m) => /^(manual|favorite)$/i.test(m));
  const setFan = (v: number) => {
    if (!manual && manualMode) runPurifier({ action: "mode", value: manualMode }); // the level applies in manual mode
    runPurifier({ action: "level", value: v });
  };
  const fault = p.fault && !/no fault/i.test(p.fault) ? p.fault : null;

  return (
    <FullPanel title={p.name} onClose={onClose} onBackdrop={onClose} tone={band?.color ?? "#4ade80"}>
      <header className={s.head} data-dismiss>
        <h2>{p.name}</h2>
        <span data-err={!!purifierError || !!fault}>{purifierError ?? fault ?? (purifierBusy ? t("updating") : on ? (p.mode ? modeLabel(p.mode) : t("on")) : t("off"))}</span>
      </header>
      <div className={s.body} data-dismiss>
        <div className={s.gauge} style={{ "--band": band?.color ?? "#5d6573", "--deg": `${frac * 270}deg` } as React.CSSProperties}>
          <i className={s.track} />
          <i className={s.fill} />
          <div className={s.center}>
            <span className={s.lead}>PM2.5</span>
            <b className={s.value}>{p.pm25 ?? "—"}</b>
            <span className={s.unitBig}>µg/m³</span>
            {band && <span className={s.band}>{t(band.key)}</span>}
          </div>
        </div>
        <div className={s.controls}>
          <button className={s.power} data-on={on} onClick={() => runPurifier({ action: "power", value: !on })}>
            <Power size={30} />
            {on ? t("turnOff") : t("turnOn")}
          </button>
          {p.modes.length > 0 && (
            <div className={s.modes} role="radiogroup" aria-label={t("hvacMode")}>
              {p.modes.map((m) => {
                const Icon = MODE_ICON[m.toLowerCase()] ?? Sparkles;
                return (
                  <button key={m} role="radio" aria-checked={p.mode === m} data-active={p.mode === m} disabled={!on} onClick={() => runPurifier({ action: "mode", value: m })}>
                    <Icon size={30} />
                    {modeLabel(m)}
                  </button>
                );
              })}
            </div>
          )}
          {p.level != null && (
            <div className={s.level} data-dim={!manual}>
              <div className={s.levelHead}>
                <span>{t("fanLevel")}</span>
                <b>{shownLevel}</b>
              </div>
              <input
                type="range"
                min={p.levelMin}
                max={p.levelMax}
                step={1}
                value={shownLevel ?? p.levelMin}
                disabled={!on}
                aria-label={t("fanLevel")}
                onChange={(e) => setLevel(Number(e.target.value))}
                onPointerUp={() => level != null && (setFan(level), setLevel(null))}
                onKeyUp={() => level != null && (setFan(level), setLevel(null))}
              />
              {!manual && <small>{t("purifierManualHint")}</small>}
            </div>
          )}
          <div className={s.row}>
            {p.filterLife != null && (
              <div className={s.filter}>
                <span>
                  <Filter size={20} /> {t("filter")} · {p.filterLife}%{p.filterDays != null ? ` · ${t("filterLeft", { n: p.filterDays })}` : ""}
                </span>
                <div className={s.filterBar} data-low={p.filterLife <= 10}>
                  <i style={{ width: `${Math.max(2, Math.min(100, p.filterLife))}%` }} />
                </div>
                {p.canResetFilter && (
                  <button
                    className={s.small}
                    data-confirm={confirmReset}
                    onClick={() => {
                      if (!confirmReset) {
                        setConfirmReset(true);
                        setTimeout(() => setConfirmReset(false), 3500);
                        return;
                      }
                      setConfirmReset(false);
                      runPurifier({ action: "resetFilter" });
                    }}
                  >
                    {confirmReset ? t("tapAgain") : t("resetFilter")}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className={s.toggles}>
            {p.childLock != null && (
              <button data-on={p.childLock} onClick={() => runPurifier({ action: "childLock", value: !p.childLock })}>
                <Baby size={24} />
                {t("childLock")}
              </button>
            )}
            {p.buzzer != null && (
              <button data-on={p.buzzer} onClick={() => runPurifier({ action: "buzzer", value: !p.buzzer })}>
                <Bell size={24} />
                {t("beep")}
              </button>
            )}
            {p.brightnessOptions.length > 0 && (
              <div className={s.screen} role="radiogroup" aria-label={t("screen")}>
                <MonitorSmartphone size={22} />
                {p.brightnessOptions.map((o) => (
                  <button key={o} role="radio" aria-checked={p.brightness === o} data-active={p.brightness === o} onClick={() => runPurifier({ action: "brightness", value: o })}>
                    {SCREEN_KEY[o.toLowerCase()] ? t(SCREEN_KEY[o.toLowerCase()]!) : o}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </FullPanel>
  );
}
