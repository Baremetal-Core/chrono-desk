import { useRef, useState, useEffect } from "react";
import { FlipClockView } from "../../faces/flip/FlipClock";
import { FlipCalendarView } from "../../faces/calendar/FlipCalendar";
import { paletteForMinute } from "../../core/palette";
import { addDays, type YMD } from "../../core/calendarPlan";
import type { HM } from "../../core/flipPlan";
import { useT, useLang, type Key } from "../../i18n";
import { Button, Segmented } from "../../ui/controls";
import { useDevice } from "../../settings/device";
import styles from "./Settings.module.css";

type Mode = "clock" | "calendar";

const CLOCK_SCENARIOS: { key: Key; steps: HM[] }[] = [
  { key: "scenarioMinute", steps: [{ hour: 12, minute: 34 }, { hour: 12, minute: 35 }] },
  { key: "scenarioHour", steps: [{ hour: 12, minute: 59 }, { hour: 13, minute: 0 }] },
  { key: "scenarioMidnight", steps: [{ hour: 23, minute: 59 }, { hour: 0, minute: 0 }] },
];

const d = (year: number, month: number, day: number): YMD => ({ year, month, day });
const CAL_SCENARIOS: { key: Key; steps: YMD[] }[] = [
  { key: "scenarioMonthEnd", steps: [d(2026, 4, 30), d(2026, 5, 1)] },
  { key: "scenarioYearEnd", steps: [d(2026, 12, 31), d(2027, 1, 1)] },
  { key: "scenarioLeap", steps: [d(2024, 2, 28), d(2024, 2, 29), d(2024, 3, 1)] },
  { key: "scenarioBack", steps: [d(2026, 11, 16), d(2026, 11, 15)] },
];

/** Demonstrates transitions with a virtual time/date; the system clock is never touched. */
export function AnimationPreview() {
  const t = useT();
  const lang = useLang();
  const dev = useDevice();
  const [mode, setMode] = useState<Mode>("clock");
  const [time, setTime] = useState<HM>({ hour: 12, minute: 34 });
  const [date, setDate] = useState<YMD>(d(2026, 11, 16));
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clear, []);

  const play = <T,>(steps: T[], set: (v: T) => void) => {
    clear();
    set(steps[0]!);
    steps.slice(1).forEach((s, i) => timers.current.push(setTimeout(() => set(s), 1400 + i * 2600)));
  };

  const palette = paletteForMinute(mode === "clock" ? time.hour * 60 + time.minute : 12 * 60);
  return (
    <div className={styles.preview}>
      <div className={styles.previewBar}>
        <Segmented<Mode> value={mode} onChange={setMode} options={[{ value: "clock", label: t("previewClock") }, { value: "calendar", label: t("previewCalendar") }]} />
        <div className={styles.scenarios}>
          {mode === "clock"
            ? CLOCK_SCENARIOS.map((s) => (
                <Button key={s.key} onClick={() => play(s.steps, setTime)}>
                  {t(s.key)}
                </Button>
              ))
            : CAL_SCENARIOS.map((s) => (
                <Button key={s.key} onClick={() => play(s.steps, setDate)}>
                  {t(s.key)}
                </Button>
              ))}
          {mode === "calendar" && <Button onClick={() => (clear(), setDate((x) => addDays(x, 1)))}>+1</Button>}
        </div>
      </div>
      <div className={styles.stageBox}>
        {mode === "clock" ? (
          <div className={styles.scaleClock}>
            <FlipClockView time={time} format={dev.timeFormat} palette={palette} tint={dev.tintDigits} />
          </div>
        ) : (
          <div className={styles.scaleCal}>
            <FlipCalendarView date={date} lang={lang} palette={palette} />
          </div>
        )}
      </div>
    </div>
  );
}
