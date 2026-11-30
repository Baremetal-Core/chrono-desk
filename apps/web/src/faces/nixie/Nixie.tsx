import { NixieDigit } from "../../dashboard/compactFaces";
import { pad2 } from "../../core/format";
import { useSecond } from "../../core/ticker";
import { useDevice } from "../../settings/device";
import { DateLine, LunarLines, PhraseLine, WeatherLine, ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import styles from "./Nixie.module.css";

function Seconds() {
  const s = pad2(useSecond() % 60);
  return (
    <div className={styles.secs}>
      <NixieDigit value={s[0]!} />
      <NixieDigit value={s[1]!} />
    </div>
  );
}

/** Nixie-inspired face: glowing cathode digits in glass tubes over a warm, dark stage. */
export default function NixieFace() {
  const c = useClockMinute();
  const dev = useDevice();
  const hh = c.format === "12" ? String(c.parts.hour % 12 || 12).padStart(2, "0") : pad2(c.parts.hour);
  const mm = pad2(c.parts.minute);
  const date = ymdOf(c);
  return (
    <div className={styles.face}>
      <PhraseLine clock={c} />
      <div className={styles.row}>
        <NixieDigit value={hh[0]!} />
        <NixieDigit value={hh[1]!} />
        <div className={styles.colon}>
          <i />
          <i />
        </div>
        <NixieDigit value={mm[0]!} />
        <NixieDigit value={mm[1]!} />
        {dev.showSeconds && <Seconds />}
      </div>
      <DateLine date={date} lang={c.lang} />
      <LunarLines date={date} lang={c.lang} />
      <WeatherLine night={c.night} />
    </div>
  );
}
