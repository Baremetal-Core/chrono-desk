import { aqiColor, describeWeather, fxFor, iconFor } from "../../core/wmo";
import { useT } from "../../i18n";
import { useWeather } from "../../settings/useWeather";
import { useClockMinute } from "../../faces/useClock";
import { MoonChip } from "../../faces/parts";
import { WeatherGlyph } from "../../ui/icons";
import { WeatherFx } from "./WeatherFx";
import { partsIn } from "../../core/time";
import { clockText } from "../../core/eventText";
import styles from "./Weather.module.css";

const DAY = { vi: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
const COMPASS = { vi: ["B", "ĐB", "Đ", "ĐN", "N", "TN", "T", "TB"], en: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] };
/** 8-point compass name for the direction the wind comes from. */
export const compass = (deg: number, lang: "vi" | "en") => COMPASS[lang][Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
const uvLevel = (uv: number) => (uv < 3 ? "#83c6a0" : uv < 6 ? "#f5cd7c" : uv < 8 ? "#e6ad65" : "#e57373");

export default function WeatherApp() {
  const { weather, offline, stale } = useWeather();
  const c = useClockMinute();
  const t = useT();
  if (!weather) return <div className={styles.empty}>{offline ? t("offline") : t("loading")} · {t("noWeather")}</div>;

  const cur = weather.current;
  const fx = fxFor(cur.code);
  const hours = weather.hourly.filter((_, i) => i % 3 === 0).slice(0, 8);
  const aqi = weather.air?.usAqi ?? null;

  return (
    <div className={styles.app} data-fx={fx}>
      <WeatherFx kind={fx} />
      <section className={styles.now}>
        <div className={styles.place}>
          {weather.place.name}
          {(stale || offline) && <span className={styles.warn}>{stale ? t("stale") : t("offline")}</span>}
        </div>
        <div className={styles.hero}>
          <WeatherGlyph kind={iconFor(cur.code)} night={!cur.isDay} size={300} />
          <div className={styles.temp}>{Math.round(cur.temperature)}°</div>
        </div>
        <div className={styles.cond}>{describeWeather(cur.code, c.lang)}</div>
        <div className={styles.facts}>
          <div>
            <b>{Math.round(cur.apparent)}°</b>
            <span>{t("feelsLike")}</span>
          </div>
          <div>
            <b>{Math.round(cur.humidity)}%</b>
            <span>{t("humidity")}</span>
          </div>
          {weather.daily[0] && (
            <div>
              <b>{Math.round(weather.daily[0].precipProb)}%</b>
              <span>{t("rainChance")}</span>
            </div>
          )}
          {aqi != null && (
            <div>
              <b style={{ color: aqiColor(aqi) }}>{Math.round(aqi)}</b>
              <span>AQI</span>
            </div>
          )}
          {cur.uvIndex != null && (
            <div>
              <b style={{ color: uvLevel(cur.uvIndex) }}>{cur.uvIndex.toFixed(1)}</b>
              <span>{t("uvIndex")}</span>
            </div>
          )}
          {cur.windSpeed != null && (
            <div>
              <b>
                {Math.round(cur.windSpeed)}
                <small> km/h{cur.windDirection != null ? ` ${compass(cur.windDirection, c.lang)}` : ""}</small>
              </b>
              <span>
                {t("wind")}
                {cur.windGusts != null ? ` · ${t("gusts", { v: Math.round(cur.windGusts) })}` : ""}
              </span>
            </div>
          )}
          {weather.daily[0]?.sunrise != null && weather.daily[0]?.sunset != null && (
            <div>
              <b>
                {clockText(weather.daily[0].sunrise, c.tz, c.format)}
                <small> – {clockText(weather.daily[0].sunset, c.tz, c.format)}</small>
              </b>
              <span>
                {t("sunrise")} / {t("sunset")}
              </span>
            </div>
          )}
          <div>
            <MoonChip ms={c.ms} />
            <span>{t("moon")}</span>
          </div>
        </div>
      </section>
      <section className={styles.forecast}>
        <h3>{t("hourly")}</h3>
        <div className={styles.hours}>
          {hours.map((h) => (
            <div key={h.time} className={styles.hour}>
              <span>{String(partsIn(h.time, c.tz).hour).padStart(2, "0")}:00</span>
              <WeatherGlyph kind={iconFor(h.code)} night={!h.isDay} size={72} />
              <b>{Math.round(h.temperature)}°</b>
              <i>{Math.round(h.precipProb)}%</i>
            </div>
          ))}
        </div>
        <h3>{t("daily")}</h3>
        <div className={styles.days}>
          {weather.daily.map((d) => (
            <div key={d.time} className={styles.day}>
              <span className={styles.dname}>{DAY[c.lang][partsIn(d.time, c.tz).weekday]}</span>
              <WeatherGlyph kind={iconFor(d.code)} size={52} />
              <span className={styles.dcond}>{describeWeather(d.code, c.lang)}</span>
              <i>{Math.round(d.precipProb)}%</i>
              <b>
                {Math.round(d.max)}° <em>{Math.round(d.min)}°</em>
              </b>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
