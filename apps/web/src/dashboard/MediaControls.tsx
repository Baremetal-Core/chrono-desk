import { useContext, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { useT } from "../i18n";
import { pad2 } from "../core/format";
import { OverlayContext } from "./HomeControls";
import s from "./MediaControls.module.css";

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${pad2(Math.floor(sec % 60))}`;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Progress bar that can be dragged or tapped to seek (when the source supports it). */
export function SeekBar({ pos, dur, onSeek }: { pos: number; dur: number; onSeek: ((sec: number) => void) | null }) {
  const t = useT();
  const bar = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const frac = (e: RPointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return clamp01((e.clientX - r.left) / r.width);
  };
  const shown = draft != null ? draft * dur : pos;
  return (
    <div className={s.seekBlock}>
      <div
        ref={bar}
        className={s.seek}
        data-seekable={!!onSeek}
        data-noswipe={onSeek ? true : undefined}
        role={onSeek ? "slider" : undefined}
        aria-label={onSeek ? t("seek") : undefined}
        aria-valuemin={0}
        aria-valuemax={Math.round(dur)}
        aria-valuenow={Math.round(shown)}
        onClick={stop}
        onPointerDown={(e) => {
          if (!onSeek) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraft(frac(e));
        }}
        onPointerMove={(e) => draft != null && setDraft(frac(e))}
        onPointerUp={(e) => {
          if (draft == null || !onSeek) return;
          e.stopPropagation();
          onSeek(Math.round(frac(e) * dur));
          setDraft(null);
        }}
        onPointerCancel={() => setDraft(null)}
      >
        <i style={{ width: `${clamp01(shown / dur) * 100}%` }} />
        {onSeek && <b style={{ left: `${clamp01(shown / dur) * 100}%` }} />}
      </div>
      <div className={s.times}>
        <span>{mmss(shown)}</span>
        <span>{mmss(dur)}</span>
      </div>
    </div>
  );
}

/** Volume button with a vertical slider popup (over the dashboard, so the card's clipping does not cut it). */
export function VolumeButton({ volume, onVolume }: { volume: number; onVolume: (v: number) => void }) {
  const t = useT();
  const host = useContext(OverlayContext);
  const btn = useRef<HTMLButtonElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ left: number; top: number } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const lastSent = useRef(0);
  const level = draft ?? volume;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    if (draft != null && Math.abs(draft - volume) < 0.02) setDraft(null);
  }, [volume, draft]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (open || !host || !btn.current) return setOpen(null);
    // Position in the overlay's own coordinates (the whole app may be scaled by the display correction).
    const h = host.getBoundingClientRect();
    const b = btn.current.getBoundingClientRect();
    const sx = h.width / host.offsetWidth || 1;
    const sy = h.height / host.offsetHeight || 1;
    setOpen({ left: (b.left + b.width / 2 - h.left) / sx, top: (b.top - h.top) / sy });
  };
  const fromPointer = (e: RPointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(clamp01(1 - (e.clientY - r.top) / r.height) * 100) / 100;
  };
  const set = (v: number, final: boolean) => {
    setDraft(v);
    const now = performance.now();
    if (final || now - lastSent.current > 250) {
      lastSent.current = now;
      onVolume(v);
    }
  };
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;

  return (
    <>
      <button ref={btn} className={s.volBtn} data-open={!!open} onClick={toggle} onPointerDown={stop} aria-label={t("volume")} aria-expanded={!!open}>
        <Icon size={24} strokeWidth={1.8} />
      </button>
      {open &&
        host &&
        createPortal(
          <div className={s.scrim} data-noswipe onClick={(e) => (stop(e), setOpen(null))} onPointerDown={stop} onPointerUp={stop}>
            <div className={s.pop} style={{ left: open.left, top: open.top }} onClick={stop}>
              <div
                ref={track}
                className={s.track}
                role="slider"
                aria-label={t("volume")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(level * 100)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  set(fromPointer(e), false);
                }}
                onPointerMove={(e) => e.buttons && set(fromPointer(e), false)}
                onPointerUp={(e) => set(fromPointer(e), true)}
              >
                <i style={{ height: `${level * 100}%` }} />
              </div>
              <span>{Math.round(level * 100)}</span>
            </div>
          </div>,
          host,
        )}
    </>
  );
}
