import { memo, useEffect, useState } from "react";
import { useAnimation } from "../../animation/profiles";
import { clockDigits } from "../../core/flipPlan";
import { DateLine, LunarLines, MinuteBar, MoonChip, PhraseLine, SecondsText, WeatherLine, ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import { useDevice } from "../../settings/device";
import styles from "./Digital.module.css";

/** One fixed-width digit cell: the old digit rolls up and out while the new one rolls in. */
const RollDigit = memo(function RollDigit({ value, ms }: { value: string; ms: number }) {
  const [s, setS] = useState({ cur: value, prev: null as string | null, id: 0 });
  if (value !== s.cur) setS({ cur: value, prev: s.cur, id: s.id + 1 });

  useEffect(() => {
    if (s.prev === null) return;
    const t = setTimeout(() => setS((x) => (x.id === s.id ? { ...x, prev: null } : x)), ms + 80);
    return () => clearTimeout(t);
  }, [s.prev, s.id, ms]);

  const dur = { animationDuration: `${ms}ms` };
  return (
    <span className={styles.cell}>
      <span key={`c${s.id}`} className={s.prev !== null ? styles.in : undefined} style={dur}>
        {s.cur || "\u00a0"}
      </span>
      {s.prev !== null && (
        <span key={`p${s.id}`} className={styles.out} style={dur} aria-hidden>
          {s.prev || "\u00a0"}
        </span>
      )}
    </span>
  );
});

export default function DigitalFace() {
  const c = useClockMinute();
  const dev = useDevice();
  const anim = useAnimation();
  const d = clockDigits({ hour: c.parts.hour, minute: c.parts.minute }, c.format);
  const date = ymdOf(c);
  const ms = Math.max(160, Math.round(anim.flipMs * 0.5));
  return (
    <div className={styles.face}>
      <PhraseLine clock={c} />
      <div className={styles.time} style={{ backgroundImage: `linear-gradient(180deg, ${c.palette.top}, ${c.palette.bottom})` }}>
        <RollDigit value={d.h10} ms={ms} />
        <RollDigit value={d.h1} ms={ms} />
        <span className={styles.colon}>:</span>
        <RollDigit value={d.m10} ms={ms} />
        <RollDigit value={d.m1} ms={ms} />
      </div>
      {dev.showSeconds && (
        <div className={styles.barRow}>
          <MinuteBar clock={c} />
          <SecondsText palette={c.palette} />
        </div>
      )}
      <DateLine date={date} lang={c.lang} />
      <LunarLines date={date} lang={c.lang} />
      <div className={styles.bottom}>
        <WeatherLine night={c.night} />
        <MoonChip ms={c.ms} />
      </div>
    </div>
  );
}
