import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { HaAction, HaEntity } from "@chrono-desk/shared";
import { Check, ChevronsUpDown, Droplets, Fan, Flame, Lightbulb, Lock, Minus, Plus, Power, Snowflake, Sparkles, Thermometer, X, type LucideIcon } from "lucide-react";
import { useT } from "../i18n";
import { useTileLabels } from "./labels";
import type { CommandState as CommandView } from "../core/haCommand";
import s from "./HomeControls.module.css";

/** Element inside the dashboard that sheets render into (outside the cards' size containment). */
export const OverlayContext = createContext<HTMLElement | null>(null);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snap = (v: number, step: number) => Math.round(v / step) * step;

/** Modal panel over the dashboard. Events stop here so they never reach the card or the swipe navigation. */
export function Sheet({ title, icon, onClose, children, size = "normal" }: { title: string; icon?: ReactNode; onClose: () => void; children: ReactNode; size?: "normal" | "large" }) {
  const host = useContext(OverlayContext);
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!host) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div className={s.backdrop} data-noswipe onClick={(e) => (stop(e), onClose())} onPointerDown={stop} onPointerUp={stop}>
      <div className={s.sheet} data-size={size} role="dialog" aria-modal="true" aria-label={title} onClick={stop}>
        <header className={s.head}>
          {icon}
          <span className={s.title}>{title}</span>
          <button className={s.close} onClick={onClose} aria-label={t("close")}>
            <X size={24} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    host,
  );
}

/** Pending value shown while a command is in flight; dropped once the entity reports it (or after a while). */
function useDraft(confirmed: number | null) {
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => {
    if (draft != null && confirmed != null && Math.abs(confirmed - draft) < 0.01) setDraft(null);
  }, [confirmed, draft]);
  useEffect(() => {
    if (draft == null) return;
    const id = setTimeout(() => setDraft(null), 10_000);
    return () => clearTimeout(id);
  }, [draft]);
  return [draft, setDraft] as const;
}

function CmdNote({ cmd }: { cmd: CommandView }) {
  const t = useT();
  if (cmd.kind === "unconfirmed") return <div className={s.warn}>{t("cmdUnconfirmed")}</div>;
  if (cmd.kind === "failed") return <div className={s.warn}>{t("cmdFailed", { e: cmd.error })}</div>;
  return null;
}

/* ---------- Thermostat ---------- */

const SWEEP = 270;
const START = 135; // degrees clockwise from 3 o'clock: the dial opens at the bottom
const C = 150;

const MODE_COLOR: Record<string, string> = {
  cool: "#5fb4ff",
  heat: "#ff8a4c",
  heat_cool: "#b794f6",
  auto: "#b794f6",
  dry: "#4fd1c5",
  fan_only: "#9be15d",
  off: "#5d6573",
};
export const modeColor = (m: string) => MODE_COLOR[m] ?? "#8ab9ec";
const MODE_ICON: Record<string, LucideIcon> = { cool: Snowflake, heat: Flame, heat_cool: Sparkles, auto: Sparkles, dry: Droplets, fan_only: Fan, off: Power };

/** Dial position (0–1) of a pointer, measured in the SVG's own coordinates so CSS scaling cannot distort it. */
export function dialFraction(px: number, py: number): number {
  let deg = (Math.atan2(py - C, px - C) * 180) / Math.PI;
  let rel = (((deg - START) % 360) + 360) % 360;
  if (rel > SWEEP) rel = rel > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP; // the gap at the bottom snaps to the nearer end
  deg = rel;
  return deg / SWEEP;
}

/** Full-screen panel over the dashboard or app (Apple Home style): blurred backdrop, close button top-right. */
export function FullPanel({ title, onClose, onBackdrop, tone, children }: { title: string; onClose: () => void; onBackdrop: () => void; tone: string; children: ReactNode }) {
  const host = useContext(OverlayContext);
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!host) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      className={s.full}
      data-noswipe
      data-dismiss
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ "--mode": tone } as React.CSSProperties}
      // A tap on empty space (elements marked data-dismiss) closes the panel, like tapping outside a popup.
      onClick={(e) => (stop(e), (e.target as HTMLElement).hasAttribute("data-dismiss") && onBackdrop())}
      onPointerDown={stop}
      onPointerUp={stop}
    >
      <button className={s.fullClose} onClick={onClose} aria-label={t("close")}>
        <X size={30} />
      </button>
      {children}
    </div>,
    host,
  );
}

/** Ring position (fractions of the dial box) of a point on the arc's centre line. */
const ringPos = (f: number) => {
  const a = ((START + f * SWEEP) * Math.PI) / 180;
  return { left: `${50 + 45.75 * Math.cos(a)}%`, top: `${50 + 45.75 * Math.sin(a)}%` };
};

export function ThermostatSheet({ entity, cmd, run, onClose }: { entity: HaEntity; cmd: CommandView; run: (a: HaAction) => void; onClose: () => void }) {
  const t = useT();
  const labels = useTileLabels();
  const lo = entity.minTemp ?? 16;
  const hi = entity.maxTemp ?? 30;
  const step = entity.tempStep ?? 0.5;
  const off = entity.state === "off";
  const [draft, setDraft] = useDraft(entity.targetTemp ?? null);
  const target = draft ?? entity.targetTemp ?? null;
  const color = modeColor(entity.state);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [menu, setMenu] = useState(false);
  const dragEnd = useRef(0);
  // Outside tap: close the mode menu first; ignore the click that ends a dial drag outside the ring.
  const backdrop = () => (menu ? setMenu(false) : performance.now() - dragEnd.current > 350 && onClose());

  const send = (v: number, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => run({ entityId: entity.id, action: "set_temperature", value: v }), delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const fromPointer = (e: RPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const f = dialFraction(((e.clientX - r.left) / r.width) * 300, ((e.clientY - r.top) / r.height) * 300);
    return clamp(snap(lo + f * (hi - lo), step), lo, hi);
  };
  const canSet = !off && target != null;
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (!canSet) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft(fromPointer(e));
  };
  const onMove = (e: RPointerEvent) => dragging.current && setDraft(fromPointer(e));
  const onUp = (e: RPointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    dragEnd.current = performance.now();
    const v = fromPointer(e);
    setDraft(v);
    send(v, 0);
  };
  const nudge = (dir: 1 | -1) => {
    if (!canSet) return;
    const v = clamp(snap(target! + dir * step, step), lo, hi);
    setDraft(v);
    send(v, 700); // several taps collapse into one command
  };

  const frac = target != null ? (clamp(target, lo, hi) - lo) / (hi - lo) : 0;
  const curFrac = entity.currentTemp != null ? (clamp(entity.currentTemp, lo, hi) - lo) / (hi - lo) : null;
  const modes = (entity.hvacModes ?? []).filter((m) => m in MODE_COLOR);
  const fmt = (v: number) => (step < 1 ? v.toFixed(1) : String(Math.round(v)));
  const status =
    cmd.kind === "pending" ? t("updating") : cmd.kind === "failed" ? t("cmdFailed", { e: cmd.error }) : cmd.kind === "unconfirmed" ? t("cmdUnconfirmed") : labels.hvac(entity.state);
  const lead = entity.state === "cool" ? t("coolTo") : entity.state === "heat" ? t("heatTo") : t("keepAt");
  const ModeIcon = MODE_ICON[entity.state] ?? Thermometer;

  return (
    <FullPanel title={entity.name} onClose={onClose} onBackdrop={backdrop} tone={color}>
      <header className={s.fullHead} data-dismiss>
        <h2>{entity.name}</h2>
        <span data-kind={cmd.kind}>{status}</span>
      </header>
      <div className={s.ringStage} data-dismiss>
        <div
          ref={box}
          className={s.ring}
          data-off={off}
          role="slider"
          tabIndex={0}
          aria-label={t("targetTemp")}
          aria-valuemin={lo}
          aria-valuemax={hi}
          aria-valuenow={target ?? undefined}
          style={{ "--deg": `${frac * SWEEP}deg` } as React.CSSProperties}
          onKeyDown={(e) => (e.key === "ArrowUp" || e.key === "ArrowRight" ? nudge(1) : e.key === "ArrowDown" || e.key === "ArrowLeft" ? nudge(-1) : undefined)}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => (dragging.current = false)}
        >
          <i className={s.ringTrack} />
          <i className={s.cap} style={ringPos(1)} data-end />
          {canSet && (
            <>
              <i className={s.ringFill} />
              <i className={s.cap} style={ringPos(0)} />
            </>
          )}
          {curFrac != null && <i className={s.curDot} style={ringPos(curFrac)} />}
          {canSet && <i className={s.ringKnob} style={ringPos(frac)} />}
          <div className={s.ringCenter}>
            <span className={s.lead}>{off ? labels.hvac("off") : lead}</span>
            <span className={s.temp}>{canSet ? fmt(target!) : "—"}</span>
            {entity.currentTemp != null && (
              <span className={s.indoor}>
                <Thermometer size={26} />
                {fmt(entity.currentTemp)}°
              </span>
            )}
          </div>
        </div>
      </div>
      <footer className={s.fullFoot}>
        <button className={s.round} onClick={() => nudge(-1)} disabled={!canSet} aria-label="−">
          <Minus size={34} />
        </button>
        <div className={s.pickWrap}>
          {modes.length > 0 ? (
            <button className={s.modePill} onClick={() => setMenu((v) => !v)} aria-haspopup="listbox" aria-expanded={menu}>
              <ModeIcon size={26} color={color} />
              <span>{labels.hvac(entity.state)}</span>
              <ChevronsUpDown size={24} />
            </button>
          ) : (
            <button className={s.modePill} onClick={() => run({ entityId: entity.id, action: "toggle" })}>
              <Power size={24} />
              <span>{off ? t("turnOn") : t("turnOff")}</span>
            </button>
          )}
          {menu && (
            <div className={s.menu} role="listbox" aria-label={t("hvacMode")}>
              {modes.map((m) => {
                const Icon = MODE_ICON[m] ?? Thermometer;
                return (
                  <button
                    key={m}
                    role="option"
                    aria-selected={entity.state === m}
                    style={{ "--c": modeColor(m) } as React.CSSProperties}
                    onClick={() => {
                      setMenu(false);
                      if (m !== entity.state) run({ entityId: entity.id, action: "hvac_mode", value: m });
                    }}
                  >
                    <Icon size={28} />
                    <span>{labels.hvac(m)}</span>
                    {entity.state === m && <Check size={26} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button className={s.round} onClick={() => nudge(1)} disabled={!canSet} aria-label="+">
          <Plus size={34} />
        </button>
      </footer>
    </FullPanel>
  );
}

/* ---------- Light ---------- */

export function LightSheet({ entity, cmd, run, onClose }: { entity: HaEntity; cmd: CommandView; run: (a: HaAction) => void; onClose: () => void }) {
  const t = useT();
  const on = entity.state === "on";
  const [draft, setDraft] = useDraft(on ? (entity.brightness ?? null) : 0);
  const level = draft ?? (on ? (entity.brightness ?? 100) : 0);
  const bar = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const fromPointer = (e: RPointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return clamp(Math.round((1 - (e.clientY - r.top) / r.height) * 100), 1, 100);
  };
  const onUp = (e: RPointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    const v = fromPointer(e);
    setDraft(v);
    run({ entityId: entity.id, action: "brightness", value: v });
  };
  return (
    <Sheet title={entity.name} icon={<Lightbulb size={24} color="var(--md-warm)" />} onClose={onClose}>
      <div className={s.light}>
        {entity.dimmable ? (
          <div
            ref={bar}
            className={s.pill}
            role="slider"
            aria-label={t("brightness")}
            aria-valuemin={1}
            aria-valuemax={100}
            aria-valuenow={level}
            onPointerDown={(e) => {
              dragging.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDraft(fromPointer(e));
            }}
            onPointerMove={(e) => dragging.current && setDraft(fromPointer(e))}
            onPointerUp={onUp}
            onPointerCancel={() => (dragging.current = false)}
          >
            <i style={{ height: `${level}%` }} />
            <span>{level > 0 ? `${level}%` : t("off")}</span>
          </div>
        ) : null}
        <div className={s.side}>
          <button className={s.power} data-on={on} onClick={() => run({ entityId: entity.id, action: "toggle" })}>
            <Power size={22} />
            {on ? t("turnOff") : t("turnOn")}
          </button>
          <CmdNote cmd={cmd} />
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- Read-only display ---------- */

export function PairSheet({ onClose, onSettings }: { onClose: () => void; onSettings?: () => void }) {
  const t = useT();
  return (
    <Sheet title={t("viewOnlyTitle")} icon={<Lock size={22} color="var(--md-warning)" />} onClose={onClose}>
      <div className={s.pair}>
        <p>{t("viewOnlyBody")}</p>
        <ol>
          <li>
            {t("pairStep1")} <code>sudo ./scripts/pair.sh --role control</code>
          </li>
          <li>{t("pairStep2")}</li>
        </ol>
        {onSettings && (
          <button className={s.primary} onClick={onSettings}>
            {t("appSettings")}
          </button>
        )}
      </div>
    </Sheet>
  );
}
