import { memo, useMemo } from "react";
import { pad2 } from "../../core/format";
import { useSecond } from "../../core/ticker";
import { useDevice, type ScenicTheme } from "../../settings/device";
import { DateLine, LunarLines, WeatherLine, ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import styles from "./Scenic.module.css";

type Scene = Exclude<ScenicTheme, "auto">;

/** "auto": sky by day, synthwave in the evening, aurora at night. */
export function sceneFor(theme: ScenicTheme, hour: number): Scene {
  if (theme !== "auto") return theme;
  return hour >= 6 && hour < 18 ? "sky" : hour >= 18 && hour < 22 ? "synthwave" : "aurora";
}

/** Fixed pseudo-random star field (box-shadows of one 2 px dot), the same on every render. */
const Stars = memo(function Stars({ n, seed }: { n: number; seed: number }) {
  const shadow = useMemo(() => {
    let x = seed;
    const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;
    return Array.from({ length: n }, () => `${Math.round(r() * 1920)}px ${Math.round(r() * 720)}px rgba(255,255,255,${(0.35 + r() * 0.65).toFixed(2)})`).join(",");
  }, [n, seed]);
  return <i className={styles.stars} style={{ boxShadow: shadow }} />;
});

function Aurora() {
  return (
    <div className={styles.aurora}>
      <Stars n={160} seed={7} />
      <i className={styles.band1} />
      <i className={styles.band2} />
      <i className={styles.band3} />
    </div>
  );
}

/** Sky colours by the hour; the sun travels an arc from 6:00 to 18:00, the moon and stars come out at night. */
function Sky({ hour, minute }: { hour: number; minute: number }) {
  const h = hour + minute / 60;
  const day = h >= 6 && h < 18;
  const f = day ? (h - 6) / 12 : 0; // 0 sunrise … 1 sunset
  const golden = day && (f < 0.12 || f > 0.88);
  const x = 160 + f * 1600;
  const y = 760 - Math.sin(f * Math.PI) * 620;
  return (
    <div className={styles.sky} data-phase={!day ? "night" : golden ? "golden" : "day"}>
      {!day && <Stars n={120} seed={3} />}
      {day ? <i className={styles.sun} style={{ transform: `translate(${x}px, ${y}px)` }} /> : <i className={styles.moon} />}
      <i className={styles.cloud1} />
      <i className={styles.cloud2} />
      <i className={styles.cloud3} />
    </div>
  );
}

function Synthwave() {
  return (
    <div className={styles.synth}>
      <Stars n={70} seed={11} />
      <i className={styles.synthSun} />
      <i className={styles.mountains} />
      <div className={styles.floor}>
        <i />
      </div>
    </div>
  );
}

function Seconds() {
  return <span className={styles.secs}>{pad2(useSecond() % 60)}</span>;
}

/** Scenic face: a clean time over an animated scene (aurora, sky or synthwave). */
export default function ScenicFace() {
  const c = useClockMinute();
  const dev = useDevice();
  const scene = sceneFor(dev.scenicTheme, c.parts.hour);
  const hh = c.format === "12" ? String(c.parts.hour % 12 || 12) : pad2(c.parts.hour);
  const date = ymdOf(c);
  return (
    <div className={styles.face} data-scene={scene}>
      {scene === "aurora" && <Aurora />}
      {scene === "sky" && <Sky hour={c.parts.hour} minute={c.parts.minute} />}
      {scene === "synthwave" && <Synthwave />}
      <div className={styles.content}>
        <div className={styles.time}>
          {hh}
          <span className={styles.colon}>:</span>
          {pad2(c.parts.minute)}
          {dev.showSeconds && <Seconds />}
        </div>
        <DateLine date={date} lang={c.lang} />
        <LunarLines date={date} lang={c.lang} />
        <WeatherLine night={c.night} />
      </div>
    </div>
  );
}
