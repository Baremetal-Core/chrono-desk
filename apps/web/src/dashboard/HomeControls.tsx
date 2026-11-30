import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { HaAction, HaEntity } from "@chrono-desk/shared";
import { Droplets, Fan, Flame, Lightbulb, Lock, Minus, Plus, Power, Snowflake, Sparkles, Thermometer, X, type LucideIcon } from "lucide-react";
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
const R = 112;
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
const TICKS = Array.from({ length: 55 }, (_, i) => i);

const polar = (deg: number, r = R) => {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
};
function arc(from: number, to: number) {
  const [x1, y1] = polar(from);
  const [x2, y2] = polar(to);
  return `M ${x1} ${y1} A ${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

/** Dial position (0–1) of a pointer, measured in the SVG's own coordinates so CSS scaling cannot distort it. */
export function dialFraction(px: number, py: number): number {
  let deg = (Math.atan2(py - C, px - C) * 180) / Math.PI;
  let rel = (((deg - START) % 360) + 360) % 360;
  if (rel > SWEEP) rel = rel > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP; // the gap at the bottom snaps to the nearer end
  deg = rel;
  return deg / SWEEP;
}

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
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const send = (v: number, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => run({ entityId: entity.id, action: "set_temperature", value: v }), delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const fromPointer = (e: RPointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const f = dialFraction(((e.clientX - r.left) / r.width) * 300, ((e.clientY - r.top) / r.height) * 300);
    return clamp(snap(lo + f * (hi - lo), step), lo, hi);
  };
  const canSet = !off && target != null;
  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (!canSet) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft(fromPointer(e));
  };
  const onMove = (e: RPointerEvent) => dragging.current && setDraft(fromPointer(e));
  const onUp = (e: RPointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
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
  const knob = polar(START + frac * SWEEP);
  const cur = entity.currentTemp != null ? polar(START + ((clamp(entity.currentTemp, lo, hi) - lo) / (hi - lo)) * SWEEP, R) : null;
  const modes = (entity.hvacModes ?? []).filter((m) => m in MODE_COLOR);
  const fmt = (v: number) => (step < 1 ? v.toFixed(1).replace(/\.0$/, "") : String(Math.round(v)));

  const tick = (i: number) => {
    const deg = START + (i / (TICKS.length - 1)) * SWEEP;
    const major = i % 9 === 0;
    const [x1, y1] = polar(deg, R + 24);
    const [x2, y2] = polar(deg, R + (major ? 36 : 31));
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={major ? s.tickMajor : s.tick} data-lit={canSet && i / (TICKS.length - 1) <= frac + 0.001} />;
  };
  const [minX, minY] = polar(START, R + 52);
  const [maxX, maxY] = polar(START + SWEEP, R + 52);
  const ModeIcon = MODE_ICON[entity.state] ?? Thermometer;

  return (
    <Sheet title={entity.name} icon={<ModeIcon size={26} color={color} />} onClose={onClose} size="large">
      <div className={s.thermo} style={{ "--mode": color } as React.CSSProperties}>
        <div className={s.dialWrap}>
          <svg
            ref={svg}
            className={s.dial}
            viewBox="0 0 300 300"
            data-off={off}
            role="slider"
            aria-label={t("targetTemp")}
            aria-valuemin={lo}
            aria-valuemax={hi}
            aria-valuenow={target ?? undefined}
            tabIndex={0}
            onKeyDown={(e) => (e.key === "ArrowUp" || e.key === "ArrowRight" ? nudge(1) : e.key === "ArrowDown" || e.key === "ArrowLeft" ? nudge(-1) : undefined)}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => (dragging.current = false)}
          >
            <defs>
              <linearGradient id="dialGrad" x1="0" y1="0.8" x2="1" y2="0.8">
                <stop offset="0" stopColor="#3b82f6" />
                <stop offset="0.45" stopColor="#2dd4bf" />
                <stop offset="0.75" stopColor="#fbbf24" />
                <stop offset="1" stopColor="#fb923c" />
              </linearGradient>
              <radialGradient id="discGrad" cx="0.4" cy="0.3" r="0.8">
                <stop offset="0" stopColor="#3a4150" />
                <stop offset="1" stopColor="#161a22" />
              </radialGradient>
            </defs>
            {TICKS.map(tick)}
            <text x={minX} y={minY} className={s.scale} textAnchor="middle">
              {fmt(lo)}°
            </text>
            <text x={maxX} y={maxY} className={s.scale} textAnchor="middle">
              {fmt(hi)}°
            </text>
            <path d={arc(START, START + SWEEP)} className={s.track} />
            {canSet && frac > 0.001 && <path d={arc(START, START + frac * SWEEP)} className={s.value} stroke="url(#dialGrad)" />}
            <circle cx={C} cy={C} r={R - 26} fill="url(#discGrad)" className={s.disc} />
            {cur && <circle cx={cur[0]} cy={cur[1]} r={4.5} className={s.current} />}
            {canSet && <circle cx={knob[0]} cy={knob[1]} r={15} className={s.knob} />}
          </svg>
          <div className={s.center}>
            <span className={s.big}>{canSet ? `${fmt(target!)}°` : off ? t("off") : "—"}</span>
            <span className={s.mode}>{labels.hvac(entity.state)}</span>
          </div>
        </div>
        <div className={s.side}>
          <div className={s.stats}>
            <div>
              <b>{entity.currentTemp != null ? `${fmt(entity.currentTemp)}°` : "—"}</b>
              <span>{t("tempIndoor")}</span>
            </div>
            <div>
              <b>{canSet ? `${fmt(target!)}°` : "—"}</b>
              <span>{t("targetTemp")}</span>
            </div>
          </div>
          <div className={s.steppers}>
            <button onClick={() => nudge(-1)} disabled={!canSet} aria-label="−">
              <Minus size={34} />
            </button>
            <button onClick={() => nudge(1)} disabled={!canSet} aria-label="+">
              <Plus size={34} />
            </button>
          </div>
          {modes.length > 0 && (
            <div className={s.modes}>
              {modes.map((m) => {
                const Icon = MODE_ICON[m] ?? Thermometer;
                return (
                  <button key={m} data-active={entity.state === m} style={{ "--c": modeColor(m) } as React.CSSProperties} onClick={() => run({ entityId: entity.id, action: "hvac_mode", value: m })}>
                    <Icon size={26} />
                    {labels.hvac(m)}
                  </button>
                );
              })}
            </div>
          )}
          {!modes.includes("off") && (
            <button className={s.power} data-on={!off} onClick={() => run({ entityId: entity.id, action: "toggle" })}>
              <Power size={22} />
              {off ? t("turnOn") : t("turnOff")}
            </button>
          )}
          <CmdNote cmd={cmd} />
        </div>
      </div>
    </Sheet>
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

export function PairSheet({ onClose, onSettings }: { onClose: () => void; onSettings: () => void }) {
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
        <button className={s.primary} onClick={onSettings}>
          {t("appSettings")}
        </button>
      </div>
    </Sheet>
  );
}
