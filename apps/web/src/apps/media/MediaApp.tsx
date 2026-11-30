import { useState } from "react";
import type { MediaState } from "@chrono-desk/shared";
import { Music2, Pause, Play, SkipBack, SkipForward, Volume2 } from "lucide-react";
import { useT } from "../../i18n";
import { useAuth } from "../../settings/auth";
import { useLive } from "../../settings/live";
import { useArtAccent, useMediaCommand, usePosition } from "../../settings/useMedia";
import styles from "./Media.module.css";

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
  const accent = useArtAccent(m?.artUrl ?? null) ?? ["#d7a9c1", "#3b2a4a"];
  if (!media) return <div className={styles.msg}>{t("loading")}</div>;
  if (!m) return <div className={styles.msg}>{media.sources.length ? t("mediaIdle") : t("dashboardNoMedia")}</div>;
  const c = m.capabilities;
  const control = can("control");
  const cmd = (action: "previous" | "toggle" | "next") => void send({ sourceId: m.id, action });

  return (
    <div className={styles.app} style={{ "--a": accent[0], "--b": accent[1] } as React.CSSProperties}>
      {m.artUrl && <img className={styles.backdrop} src={m.artUrl} alt="" />}
      <div className={styles.art}>{m.artUrl ? <img src={m.artUrl} alt="" /> : <Music2 size={200} strokeWidth={1.2} />}</div>
      <div className={styles.info}>
        <span className={styles.source}>{m.source}</span>
        <h2 className={styles.title}>{m.title ?? "—"}</h2>
        <div className={styles.artist}>{m.artist ?? ""}</div>
        <div className={styles.album}>{m.album ?? ""}</div>
        <Seek m={m} onSeek={control && c.seek ? (sec) => void send({ sourceId: m.id, action: "seek", value: sec }) : null} />
        {control ? (
          <div className={styles.controls}>
            <button disabled={!c.previous || busy} onClick={() => cmd("previous")} aria-label={t("mediaPrev")}>
              <SkipBack size={56} />
            </button>
            <button className={styles.play} disabled={busy || !(m.status === "playing" ? c.pause : c.play)} onClick={() => cmd("toggle")} aria-label={t("mediaPlayPause")}>
              {m.status === "playing" ? <Pause size={64} /> : <Play size={64} />}
            </button>
            <button disabled={!c.next || busy} onClick={() => cmd("next")} aria-label={t("mediaNext")}>
              <SkipForward size={56} />
            </button>
            {c.volume && m.volume != null && (
              <label className={styles.volume} data-noswipe>
                <Volume2 size={36} />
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
        {sources.length > 1 && (
          <div className={styles.sources}>
            {sources.map((s) => (
              <button key={s.id} className={s.id === m.id ? styles.sourceOn : ""} onClick={() => setPick(s.id)}>
                {s.status === "playing" && <i />}
                {s.source}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
