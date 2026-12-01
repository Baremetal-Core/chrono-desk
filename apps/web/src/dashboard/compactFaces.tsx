import { memo, useState, type ReactNode } from "react";
import { useAnimation } from "../animation/profiles";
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

/**
 * One character that rolls upward when it changes: the old glyph leaves through the top while the new one enters
 * from below. Each glyph carries the gradient itself (an inline-block inside background-clip text would vanish).
 */
function Roll({ ch, ms }: { ch: string; ms: number }) {
  const [st, setSt] = useState({ cur: ch, prev: "", id: 0 });
  if (ch !== st.cur) setSt({ cur: ch, prev: st.cur, id: st.id + 1 });
  const rolling = ms > 0 && st.id > 0 && st.prev !== "";
  return (
    <span className={s.roll} style={{ "--roll": `${ms}ms` } as React.CSSProperties}>
      {rolling && (
        <span key={`o${st.id}`} className={s.rollOut} aria-hidden>
          {st.prev}
        </span>
      )}
      <span key={`i${st.id}`} className={rolling ? s.rollIn : s.rollStill}>
        {st.cur}
      </span>
    </span>
  );
}

function RollText({ text, ms }: { text: string; ms: number }) {
  return (
    <>
      {text.split("").map((ch, i) => (
        <Roll key={i} ch={ch} ms={ms} />
      ))}
    </>
  );
}

/** Large tabular digits with the time-of-day gradient (Chrono Node look); changed digits roll up. */
export const CompactDigital = memo(function CompactDigital({ hour, minute, format, palette, seconds }: P) {
  const ms = useAnimation().flipMs > 0 ? 420 : 0;
  return (
    <div className={s.digital} data-seconds={!!seconds} style={{ "--grad": `linear-gradient(180deg, ${palette.top}, ${palette.bottom})` } as React.CSSProperties}>
      <RollText text={hourText(hour, format)} ms={ms} />
      <span className={s.colon}>:</span>
      <RollText text={pad2(minute)} ms={ms} />
      {seconds && (
        <Sec
          render={(ss) => (
            <>
              <span className={s.colon}>:</span>
              <RollText text={ss} ms={ms} />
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
