import { useEffect, useMemo, useRef } from "react";
import { clockDigits, flipDelayMs, meridiemChanged, planClockFlip, type HM, type Slot } from "../../core/flipPlan";
import { useAnimation, profileVars } from "../../animation/profiles";
import { Flap } from "../../animation/Flap";
import type { Palette } from "../../core/palette";
import { DateLine, LunarLines, MinuteBar, PhraseLine, SecondsText, WeatherLine, ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import { useSecond } from "../../core/ticker";
import { useDevice } from "../../settings/device";
import styles from "./FlipClock.module.css";

interface ViewProps {
  time: HM;
  format: "12" | "24";
  palette: Palette;
  tint: boolean;
  compact?: boolean;
}

/** The four flip cards plus colon and meridiem. Pure view: all sequencing comes from planClockFlip. */
export function FlipClockView({ time, format, palette, tint, compact = false }: ViewProps) {
  const anim = useAnimation();
  const prev = useRef<HM | null>(null);
  const plan = useMemo(() => planClockFlip(prev.current, time, format), [time.hour, time.minute, format]); // eslint-disable-line react-hooks/exhaustive-deps
  const pm = useMemo(() => meridiemChanged(prev.current, time), [time.hour, time.minute]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    prev.current = time;
  });

  const digits = clockDigits(time, format);
  const delay = (slot: Slot) => {
    const f = plan.flips.find((x) => x.slot === slot);
    return f ? flipDelayMs(plan.kind, f.order, anim.staggerMs) : 0;
  };
  const style = {
    ...profileVars(anim),
    "--tint-top": tint ? palette.top : "#f4f1ea",
    "--tint-bottom": tint ? palette.bottom : "#cfc9bb",
  } as React.CSSProperties;

  const card = (slot: Slot) => <Flap key={slot} value={digits[slot]} delayMs={delay(slot)} durationMs={anim.flipMs} />;
  return (
    <div className={`${styles.row} ${compact ? styles.compact : ""}`} style={style} data-kind={plan.kind}>
      <div className={styles.pair}>
        {card("h10")}
        {card("h1")}
      </div>
      <div className={styles.colon} style={{ "--dot": palette.top } as React.CSSProperties}>
        <i />
        <i />
      </div>
      <div className={styles.pair}>
        {card("m10")}
        {card("m1")}
      </div>
      {format === "12" && (
        <div className={styles.meridiem} key={pm ? "x" : "y"}>
          {time.hour < 12 ? "AM" : "PM"}
        </div>
      )}
    </div>
  );
}

/** Two small flip cards for the seconds. Re-renders every second on its own; the rest of the face does not. */
function SecondsFlip({ palette, tint }: { palette: Palette; tint: boolean }) {
  const anim = useAnimation();
  const s = useSecond() % 60;
  const ms = Math.min(anim.flipMs, 700); // must finish well inside one second
  const style = {
    ...profileVars(anim),
    "--tint-top": tint ? palette.top : "#f4f1ea",
    "--tint-bottom": tint ? palette.bottom : "#cfc9bb",
  } as React.CSSProperties;
  return (
    <div className={styles.secs} style={style}>
      <Flap value={String(Math.floor(s / 10))} durationMs={ms} />
      <Flap value={String(s % 10)} durationMs={ms} />
    </div>
  );
}

export default function FlipClockFace() {
  const c = useClockMinute();
  const dev = useDevice();
  const date = ymdOf(c);
  return (
    <div className={styles.face}>
      <PhraseLine clock={c} />
      <FlipClockView time={{ hour: c.parts.hour, minute: c.parts.minute }} format={c.format} palette={c.palette} tint={dev.tintDigits} />
      {dev.showSeconds && dev.secondsStyle === "flip" && <SecondsFlip palette={c.palette} tint={dev.tintDigits} />}
      {dev.showSeconds && dev.secondsStyle === "bar" && (
        <div className={styles.barRow}>
          <MinuteBar clock={c} />
          <SecondsText palette={c.palette} />
        </div>
      )}
      <DateLine date={date} lang={c.lang} />
      <LunarLines date={date} lang={c.lang} />
      <WeatherLine night={c.night} />
    </div>
  );
}
