import { Suspense } from "react";
import { fxFor } from "../../core/wmo";
import { WeatherFx } from "../../apps/weather/WeatherFx";
import { useWeather } from "../../settings/useWeather";
import Digital from "../digital/Digital";
import styles from "./WeatherBackdrop.module.css";

const SKY: Record<string, string> = {
  none: "radial-gradient(ellipse at 50% 0%, #1b2a5c, #060816 70%)",
  rain: "linear-gradient(180deg, #1a2338, #0a0f1d)",
  storm: "linear-gradient(180deg, #14172b, #05060d)",
  snow: "linear-gradient(180deg, #2a3550, #0d1322)",
  fog: "linear-gradient(180deg, #3a4254, #151a26)",
};

/** The digital face over a sky that follows the current conditions (rain, snow and storms animate). */
export default function WeatherBackdropFace() {
  const { weather } = useWeather();
  const fx = weather ? fxFor(weather.current.code) : "none";
  return (
    <div className={styles.wrap} style={{ background: SKY[fx] }} data-fx={fx}>
      <WeatherFx kind={fx} height={1080} />
      {fx === "fog" && <div className={styles.fog} />}
      <Suspense fallback={null}>
        <Digital />
      </Suspense>
    </div>
  );
}
