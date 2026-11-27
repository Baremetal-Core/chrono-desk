import { memo } from "react";
import { DateLine, LunarLines, MinuteBar, SecondsText, ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import { clockDigits } from "../../core/flipPlan";
import { useDevice } from "../../settings/device";
import styles from "./SevenSeg.module.css";

// Segments a..g (top, top-right, bottom-right, bottom, bottom-left, top-left, middle).
const MAP: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abdeg",
  "3": "abcdg",
  "4": "bcfg",
  "5": "acdfg",
  "6": "acdefg",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
  "": "",
};

const SEG: Record<string, string> = {
  a: "M14 8 L22 0 H78 L86 8 L78 16 H22Z",
  b: "M90 12 L98 20 V84 L90 92 L82 84 V20Z",
  c: "M90 108 L98 116 V180 L90 188 L82 180 V116Z",
  d: "M14 192 L22 184 H78 L86 192 L78 200 H22Z",
  e: "M10 108 L18 116 V180 L10 188 L2 180 V116Z",
  f: "M10 12 L18 20 V84 L10 92 L2 84 V20Z",
  g: "M14 100 L22 92 H78 L86 100 L78 108 H22Z",
};

const Digit = memo(function Digit({ ch }: { ch: string }) {
  const on = MAP[ch] ?? "";
  return (
    <svg viewBox="0 0 100 200" className={styles.digit}>
      {Object.entries(SEG).map(([k, d]) => (
        <path key={k} d={d} className={on.includes(k) ? styles.on : styles.off} />
      ))}
    </svg>
  );
});

/** Retro LED clock: unlit segments stay faintly visible, lit ones glow in the palette colour. */
export default function SevenSegFace() {
  const c = useClockMinute();
  const dev = useDevice();
  const d = clockDigits({ hour: c.parts.hour, minute: c.parts.minute }, c.format);
  const date = ymdOf(c);
  return (
    <div className={styles.face} style={{ "--led": c.palette.top, "--led2": c.palette.bottom } as React.CSSProperties}>
      <div className={styles.time}>
        <Digit ch={d.h10} />
        <Digit ch={d.h1} />
        <div className={styles.colon}>
          <i />
          <i />
        </div>
        <Digit ch={d.m10} />
        <Digit ch={d.m1} />
      </div>
      {dev.showSeconds && (
        <div className={styles.barRow}>
          <MinuteBar clock={c} />
          <SecondsText palette={c.palette} />
        </div>
      )}
      <DateLine date={date} lang={c.lang} />
      <LunarLines date={date} lang={c.lang} />
    </div>
  );
}
