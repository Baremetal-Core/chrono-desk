import { timeWords } from "../../core/timeWords";
import { DateLine, LunarLines, WeatherLine, ymdOf } from "../parts";
import { useClockMinute } from "../useClock";
import styles from "./Words.module.css";

/** Typography face: the time in words, set large like an editorial page ("tám giờ / bốn mươi tám phút / sáng"). */
export default function WordsFace() {
  const c = useClockMinute();
  const w = timeWords(c.parts.hour, c.parts.minute, c.lang);
  const date = ymdOf(c);
  const long = w.minute.length > 16;
  return (
    <div className={styles.face} style={{ "--a": c.palette.top, "--b": c.palette.bottom } as React.CSSProperties}>
      <div className={styles.words} key={`${c.parts.hour}:${c.parts.minute}`} data-long={long}>
        <span className={styles.hour}>{w.hour}</span>
        <span className={styles.minute}>{w.minute}</span>
        <span className={styles.period}>{w.period}</span>
      </div>
      <div className={styles.rule} />
      <DateLine date={date} lang={c.lang} />
      <LunarLines date={date} lang={c.lang} />
      <WeatherLine night={c.night} />
    </div>
  );
}
