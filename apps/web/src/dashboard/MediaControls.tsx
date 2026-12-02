import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Music2, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from "lucide-react";
import { useT } from "../i18n";
import { pad2 } from "../core/format";
import { FullPanel } from "./HomeControls";
import type { Track } from "./widgets";
import s from "./MediaControls.module.css";

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${pad2(Math.floor(sec % 60))}`;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/**
 * Progress bar that can be dragged or tapped to seek (when the source supports it). After a seek the bar stays at
 * the new position (moving on while playing) until the player reports it, instead of jumping back to the old one
 * for the second or two the player needs to confirm.
 */
export function SeekBar({ pos, dur, playing = true, onSeek }: { pos: number; dur: number; playing?: boolean; onSeek: ((sec: number) => void) | null }) {
  const t = useT();
  const bar = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const [pending, setPending] = useState<{ sec: number; at: number } | null>(null);
  const [, tick] = useState(0);
  const expected = pending ? Math.min(dur, pending.sec + (playing ? (performance.now() - pending.at) / 1000 : 0)) : null;
  useEffect(() => {
    if (!pending) return;
    if (expected != null && Math.abs(pos - expected) < 2.5) return setPending(null);
    const left = 5000 - (performance.now() - pending.at);
    if (left <= 0) return setPending(null);
    const timer = setTimeout(() => tick((n) => n + 1), Math.min(left, 500));
    return () => clearTimeout(timer);
  });
  const frac = (e: RPointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return clamp01((e.clientX - r.left) / r.width);
  };
  const shown = draft != null ? draft * dur : (expected ?? pos);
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
          const sec = Math.round(frac(e) * dur);
          setPending({ sec, at: performance.now() });
          onSeek(sec);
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

/**
 * Horizontal volume slider. The bar follows the finger at once; the player gets the latest value with one request in
 * flight at a time (never a queue of stale ones), and the dragged value stays shown until the player catches up
 * (at most 1.5 s after release).
 */
function VolumeSlider({ volume, onVolume }: { volume: number; onVolume: (v: number) => void | Promise<void> }) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const dragging = useRef(false);
  const holdUntil = useRef(0);
  const want = useRef<number | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    if (draft == null || dragging.current) return;
    const left = holdUntil.current - performance.now();
    if (Math.abs(draft - volume) < 0.02 || left <= 0) return setDraft(null);
    const timer = setTimeout(() => setDraft(null), left);
    return () => clearTimeout(timer);
  }, [volume, draft]);
  const level = draft ?? volume;
  const fromPointer = (e: RPointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(clamp01((e.clientX - r.left) / r.width) * 100) / 100;
  };
  const flush = async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (want.current != null) {
        const v = want.current;
        want.current = null;
        await Promise.resolve(onVolume(v)).catch(() => undefined);
      }
    } finally {
      sending.current = false;
    }
  };
  const set = (v: number) => {
    setDraft(v);
    want.current = v;
    void flush();
  };
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;
  return (
    <div className={s.volume}>
      <Icon size={30} />
      <div
        ref={track}
        className={s.volTrack}
        role="slider"
        data-noswipe
        aria-label={t("volume")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(level * 100)}
        onClick={stop}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          set(fromPointer(e));
        }}
        onPointerMove={(e) => dragging.current && set(fromPointer(e))}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          e.stopPropagation();
          dragging.current = false;
          holdUntil.current = performance.now() + 1500;
          set(fromPointer(e));
        }}
        onPointerCancel={() => {
          dragging.current = false;
          holdUntil.current = performance.now() + 1500;
        }}
      >
        <span className={s.volBar}>
          <i style={{ width: `${level * 100}%` }} />
        </span>
        <b className={s.volKnob} style={{ left: `${level * 100}%` }} />
      </div>
      <span className={s.volValue}>{Math.round(level * 100)}</span>
    </div>
  );
}

export function MediaPlayerSheet({ tr, control, busy, onCmd, onSeek, onVolume, onClose, onOpenApp }: Track & { onClose: () => void; onOpenApp?: () => void }) {
  const t = useT();
  const len = tr.title.length > 60 ? "xl" : tr.title.length > 36 ? "l" : tr.title.length > 20 ? "m" : "s";
  return (
    <FullPanel title={tr.title} onClose={onClose} onBackdrop={onClose} tone={tr.accent[0]}>
      {tr.art && <img className={s.backdrop} src={tr.art} alt="" />}
      <div className={s.player} data-dismiss>
        <div className={s.playerTop} data-dismiss>
          <div className={s.bigArt} style={{ "--art-a": tr.accent[0], "--art-b": tr.accent[1] } as React.CSSProperties}>
            {tr.art ? <img src={tr.art} alt="" /> : <Music2 size={120} strokeWidth={1.2} />}
          </div>
          <div className={s.playerInfo} data-dismiss>
            <span className={s.sourceChip}>
              {tr.playing && <i />}
              {tr.source}
            </span>
            <h2 className={s.playerTitle} data-len={len}>
              {tr.title}
            </h2>
            {tr.subtitle && <div className={s.playerArtist}>{tr.subtitle}</div>}
          </div>
        </div>
        {tr.pos != null && tr.dur ? (
          <div className={s.playerSeek}>
            <SeekBar pos={tr.pos} dur={tr.dur} playing={tr.playing} onSeek={control && tr.can.seek ? onSeek : null} />
          </div>
        ) : null}
        <div className={s.playerControls} data-dismiss>
          {control ? (
            <>
              <button className={s.round} disabled={!tr.can.previous || busy} onClick={() => onCmd("previous")} aria-label={t("mediaPrev")}>
                <SkipBack size={38} fill="currentColor" />
              </button>
              <button className={`${s.round} ${s.bigPlay}`} disabled={!tr.can.toggle || busy} onClick={() => onCmd("toggle")} aria-label={t("mediaPlayPause")}>
                {tr.playing ? <Pause size={52} fill="currentColor" /> : <Play size={52} fill="currentColor" />}
              </button>
              <button className={s.round} disabled={!tr.can.next || busy} onClick={() => onCmd("next")} aria-label={t("mediaNext")}>
                <SkipForward size={38} fill="currentColor" />
              </button>
              {tr.can.volume && tr.volume != null && <VolumeSlider volume={tr.volume} onVolume={onVolume} />}
            </>
          ) : (
            <span className={s.readOnly}>{t("readOnlyHint")}</span>
          )}
        </div>
        {onOpenApp && (
          <button className={s.openApp} onClick={onOpenApp}>
            {t("openPlayer")}
          </button>
        )}
      </div>
    </FullPanel>
  );
}
