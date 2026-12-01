import { useClockMinute } from "../useClock";
import { monthLong, weekdayLong } from "../../core/format";
import { lunarInfo } from "../../core/lunarText";
import { yearName } from "../../core/lunar";
import { MoonChip, WeatherLine, ymdOf } from "../parts";
import { useT } from "../../i18n";
import { useEffective } from "../../settings/effective";
import { WatchDial } from "../../ui/WatchDial";
import styles from "./Analog.module.css";

export default function AnalogFace() {
  const c = useClockMinute();
  const t = useT();
  const eff = useEffective();
  const date = ymdOf(c);
  const { hour, minute } = c.parts;
  const info = eff.showLunar ? lunarInfo(date, c.lang, t) : null;

  return (
    <div className={styles.face}>
      <WatchDial className={styles.dial} hour={hour} minute={minute} ms={c.ms} palette={c.palette} day={date.day} />
      <div className={styles.side}>
        <div className={styles.weekday}>{weekdayLong(date, c.lang)}</div>
        <div className={styles.day}>{date.day}</div>
        <div className={styles.month}>
          {monthLong(date, c.lang)} {date.year}
        </div>
        {info && (
          <div className={styles.lunar}>
            <div>
              {t("lunarShort")} {info.lunar.day}/{info.lunar.month}
              {info.lunar.leap ? ` ${t("leap")}` : ""}
            </div>
            <div className={styles.dim}>{yearName(info.lunar.year)}</div>
            {eff.showHolidays && info.extras.map((e) => <div key={e} className={styles.extra}>{e}</div>)}
          </div>
        )}
        <div className={styles.chips}>
          <MoonChip ms={c.ms} />
        </div>
      </div>
      <div className={styles.bottom}>
        <WeatherLine night={c.night} />
      </div>
    </div>
  );
}
