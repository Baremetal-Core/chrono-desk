import { useState } from "react";
import type { MediaState } from "@chrono-desk/shared";
import { Music2, Pause, Play, SkipBack, SkipForward, Volume2 } from "lucide-react";
import { useT } from "../../i18n";
import { useAuth } from "../../settings/auth";
import { useLive } from "../../settings/live";
import { useArtAccent, useMediaCommand, usePosition } from "../../settings/useMedia";
import styles from "./Media.module.css";

/** Long titles get a smaller size so they are read whole (up to three lines) instead of ending in "…". */
const titleSize = (t: string) => (t.length > 60 ? "xl" : t.length > 36 ? "l" : t.length > 20 ? "m" : "s");

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function Seek({ m, onSeek }: { m: MediaState; onSeek: ((sec: number) => void) | null }) {
  const pos = usePosition(m);
  if (m.durationSec == null || pos == null) return <div className={styles.seekSpacer} />;
  const dur = m.durationSec;
  return (
    <div className={styles.seek}>
      <span>{mmss(pos)}</span>
      <div
        className={`${styles.bar} ${onSeek ? styles.seekable : ""}`}
        data-noswipe
        onClick={(e) => {
          if (!onSeek) return;
          const r = e.currentTarget.getBoundingClientRect();
          onSeek(Math.round(((e.clientX - r.left) / r.width) * dur));
        }}
      >
        <i style={{ width: `${(pos / dur) * 100}%` }} />
      </div>
      <span>{mmss(dur)}</span>
    </div>
  );
}

/** Media mode: large artwork, playback information and the controls the source supports. */
export default function MediaApp() {
  const t = useT();
  const { media } = useLive();
  const { can } = useAuth();
  const { send, busy, error } = useMediaCommand();
  const [pick, setPick] = useState<string | null>(null);
  const sources = media?.sources.filter((s) => s.status !== "off") ?? [];
  const m = sources.find((s) => s.id === pick) ?? media?.active ?? sources[0] ?? null;
  const accent = useArtAccent(m?.artUrl ?? null) ?? ["#b4a0ff", "#3b2a4a"];
  if (!media) return <div className={styles.msg}>{t("loading")}</div>;
  if (!m) return <div className={styles.msg}>{media.sources.length ? t("mediaIdle") : t("dashboardNoMedia")}</div>;
  const c = m.capabilities;
  const control = can("control");
  const cmd = (action: "previous" | "toggle" | "next") => void send({ sourceId: m.id, action });

  return (
    <div className={styles.app} style={{ "--a": accent[0], "--b": accent[1] } as React.CSSProperties}>
      {m.artUrl && <img className={styles.backdrop} src={m.artUrl} alt="" />}
      <div className={styles.shade} />
      <div className={styles.top}>
        <div className={styles.art}>{m.artUrl ? <img src={m.artUrl} alt="" /> : <Music2 size={180} strokeWidth={1.2} />}</div>
        <div className={styles.info}>
          <span className={styles.source}>
            {m.status === "playing" && <i />}
            {m.source}
          </span>
          <h2 className={styles.title} data-len={titleSize(m.title ?? "")} title={m.title ?? undefined}>
            {m.title ?? "—"}
          </h2>
          <div className={styles.artist}>{[m.artist, m.album].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      {sources.length > 1 && (
        <nav className={styles.rail} aria-label={t("mediaSources")}>
          {sources.map((s) => (
            <button key={s.id} data-on={s.id === m.id} onClick={() => setPick(s.id)}>
              {s.artUrl ? <img src={s.artUrl} alt="" /> : <Music2 size={28} />}
              <span>{s.source}</span>
              {s.status === "playing" && <i />}
            </button>
          ))}
        </nav>
      )}
      <div className={styles.bottom}>
        <Seek m={m} onSeek={control && c.seek ? (sec) => void send({ sourceId: m.id, action: "seek", value: sec }) : null} />
        {control ? (
          <div className={styles.controls}>
            <button disabled={!c.previous || busy} onClick={() => cmd("previous")} aria-label={t("mediaPrev")}>
              <SkipBack size={40} fill="currentColor" />
            </button>
            <button className={styles.play} disabled={busy || !(m.status === "playing" ? c.pause : c.play)} onClick={() => cmd("toggle")} aria-label={t("mediaPlayPause")}>
              {m.status === "playing" ? <Pause size={56} fill="currentColor" /> : <Play size={56} fill="currentColor" />}
            </button>
            <button disabled={!c.next || busy} onClick={() => cmd("next")} aria-label={t("mediaNext")}>
              <SkipForward size={40} fill="currentColor" />
            </button>
            {c.volume && m.volume != null && (
              <label className={styles.volume} data-noswipe>
                <Volume2 size={32} />
                <input
                  type="range"
                  min={0}
                  max={100}
                  defaultValue={Math.round(m.volume * 100)}
                  key={m.id}
                  aria-label={t("volume")}
                  onChange={(e) => void send({ sourceId: m.id, action: "volume", value: Number(e.target.value) / 100 })}
                />
              </label>
            )}
          </div>
        ) : (
          <div className={styles.hint}>{t("readOnlyHint")}</div>
        )}
        {error && <div className={styles.error}>{error}</div>}
      </div>
    </div>
  );
}
