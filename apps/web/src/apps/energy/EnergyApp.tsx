import { useT } from "../../i18n";
import { kwhText, moneyText, wattText } from "../../core/units";
import { useClockMinute } from "../../faces/useClock";
import { useEnergy } from "../../settings/useEnergy";
import { useShared } from "../../settings/shared";
import { Bars } from "../../ui/Chart";
import styles from "./Energy.module.css";

/**
 * Power is measured (instantaneous W); energy comes from Home Assistant's statistics (kWh); cost is always
 * labelled as an estimate from the configured tariff.
 */
export default function EnergyApp() {
  const t = useT();
  const c = useClockMinute();
  const { config } = useShared();
  const { energy, offline } = useEnergy();
  if (!energy) return <div className={styles.msg}>{offline ? t("offline") : t("loading")}</div>;
  if (!energy.configured) return <div className={styles.msg}>{t("energyNone")}</div>;
  const cur = energy.currency;
  const days = energy.daily.slice(-30).map((d) => ({ label: d.day.slice(8), value: d.kwh }));
  const tariff = config.energy;
  return (
    <div className={styles.app}>
      <div className={styles.cards}>
        <div className={styles.card}>
          <span className={styles.label}>
            {t("powerNow")} <em>{t("measuredTag")}</em>
          </span>
          <b className={styles.big}>{wattText(energy.powerW)}</b>
        </div>
        <div className={styles.card}>
          <span className={styles.label}>{t("energyToday")}</span>
          <b className={styles.big}>{kwhText(energy.todayKwh)}</b>
          {energy.todayCost != null && (
            <span className={styles.cost}>
              ~{moneyText(energy.todayCost, cur, c.lang)} <em>{t("estimatedTag")}</em>
            </span>
          )}
        </div>
        <div className={styles.card}>
          <span className={styles.label}>{t("energyMonth")}</span>
          <b className={styles.big}>{kwhText(energy.monthKwh)}</b>
          {energy.monthCost != null && (
            <span className={styles.cost}>
              ~{moneyText(energy.monthCost, cur, c.lang)} <em>{t("estimatedTag")}</em>
            </span>
          )}
        </div>
      </div>
      <section className={styles.chart}>
        <h3>{t("energyDaily")} · kWh</h3>
        {days.length ? <Bars items={days} color="var(--md-warm)" height={330} highlightLast /> : <div className={styles.none}>—</div>}
      </section>
      <footer className={styles.foot}>
        {tariff.tariff === "flat" && `${t("tariffFlat")}: ${moneyText(tariff.flatPrice, cur, c.lang)}/kWh`}
        {tariff.tariff === "tiered" &&
          `${t("tariffTiered")}: ${tariff.tiers
            .map((x, i) => {
              const lo = i ? (tariff.tiers[i - 1]!.upTo ?? 0) : 0;
              return `${x.upTo == null ? `>${lo}` : `${lo}–${x.upTo}`} kWh ${moneyText(x.price, cur, c.lang)}`;
            })
            .join(" · ")}`}
        {tariff.tariff !== "none" && tariff.vatPercent > 0 && ` · VAT ${tariff.vatPercent}%`}
        {energy.error && <span className={styles.error}>{energy.error}</span>}
      </footer>
    </div>
  );
}
