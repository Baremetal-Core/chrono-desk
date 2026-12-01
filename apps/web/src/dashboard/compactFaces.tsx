import { memo, type ReactNode } from "react";
import { pad2 } from "../core/format";
import { useSecond } from "../core/ticker";
import type { Palette } from "../core/palette";
import s from "./compactFaces.module.css";

interface P {
  hour: number;
  minute: number;
  format: "12" | "24";
  palette: Palette;
  /** Show seconds (digital and Nixie; the analog dial always has its second hand). */
  seconds?: boolean;
}

/** Ticks on its own so the rest of the face does not re-render every second. */
function Sec({ render }: { render: (ss: string) => ReactNode }) {
  return <>{render(pad2(useSecond() % 60))}</>;
}

const hourText = (h: number, format: "12" | "24") => (format === "12" ? String(h % 12 || 12) : pad2(h));

/** Large tabular digits with the time-of-day gradient (Chrono Node look). */
export const CompactDigital = memo(function CompactDigital({ hour, minute, format, palette, seconds }: P) {
  return (
    <div className={s.digital} data-seconds={!!seconds} style={{ backgroundImage: `linear-gradient(180deg, ${palette.top}, ${palette.bottom})` }}>
      {hourText(hour, format)}
      <span className={s.colon}>:</span>
      {pad2(minute)}
      {seconds && (
        <Sec
          render={(ss) => (
            <>
              <span className={s.colon}>:</span>
              {ss}
            </>
          )}
        />
      )}
    </div>
  );
});

/** Small dial; the second hand is a CSS rotation aligned to the real second (no per-frame JS). */
export function CompactAnalog({ hour, minute, palette }: P) {
  const sec = useSecond() % 60;
  const h = ((hour % 12) + minute / 60) * 30;
  const m = (minute + sec / 60) * 6;
  return (
    <svg className={s.analog} viewBox="-50 -50 100 100" role="img" aria-label={`${pad2(hour)}:${pad2(minute)}`}>
      <circle r="47" className={s.dial} stroke={palette.top} />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} y1={-41} y2={i % 3 ? -38 : -35} transform={`rotate(${i * 30})`} className={i % 3 ? s.tick : s.tickMajor} />
      ))}
      <line y2={-22} transform={`rotate(${h})`} className={s.hour} />
      <line y2={-33} transform={`rotate(${m})`} className={s.minute} />
      <line y1={6} y2={-38} transform={`rotate(${sec * 6})`} className={s.second} stroke={palette.bottom} />
      <circle r="2.4" fill={palette.bottom} />
    </svg>
  );
}

/** Glowing tube digits: the lit numeral in front, the other cathodes faintly stacked behind. */
export function NixieDigit({ value }: { value: string }) {
  return (
    <span className={s.tube}>
      {"0123456789".split("").map((d) => (
        <i key={d} className={d === value ? s.lit : s.cathode}>
          {d}
        </i>
      ))}
    </span>
  );
}

export const CompactNixie = memo(function CompactNixie({ hour, minute, format, seconds }: P) {
  const hh = hourText(hour, format).padStart(2, "0");
  const mm = pad2(minute);
  return (
    <div className={s.nixie}>
      <NixieDigit value={hh[0]!} />
      <NixieDigit value={hh[1]!} />
      <span className={s.nixieDot} />
      <NixieDigit value={mm[0]!} />
      <NixieDigit value={mm[1]!} />
      {seconds && (
        <Sec
          render={(ss) => (
            <>
              <span className={s.nixieDot} />
              <NixieDigit value={ss[0]!} />
              <NixieDigit value={ss[1]!} />
            </>
          )}
        />
      )}
    </div>
  );
});
