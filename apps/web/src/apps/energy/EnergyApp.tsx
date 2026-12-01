import { useT } from "../../i18n";
import { kwhText, moneyText, wattText } from "../../core/units";
import { useClockMinute } from "../../faces/useClock";
import { useEnergy } from "../../settings/useEnergy";
import { useShared } from "../../settings/shared";
import { Bars, StackedBars, splitDay } from "../../ui/Chart";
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
  // Prefer the server's own sampled history (house + AC); fall back to Home Assistant statistics.
  const sampled = (energy.history ?? []).filter((d) => d.totalKwh != null || d.acKwh != null).slice(-30);
  const tariff = config.energy;
  const money = (v: number | null | undefined) => (v != null ? moneyText(v, cur, c.lang) : null);
  const Card = ({ label, value, cost }: { label: React.ReactNode; value: string; cost?: string | null }) => (
    <div className={styles.card}>
      <span className={styles.label}>{label}</span>
      <b className={styles.big}>{value}</b>
      {cost && (
        <span className={styles.cost}>
          ~{cost} <em>{t("estimatedTag")}</em>
        </span>
      )}
    </div>
  );
  return (
    <div className={styles.app}>
      <div className={styles.cards}>
        {energy.powerW != null && (
          <Card label={<>{t("powerNow")} <em>{t("measuredTag")}</em></>} value={wattText(energy.powerW)} />
        )}
        <Card label={t("energyToday")} value={kwhText(energy.todayKwh)} cost={money(energy.todayCost)} />
        <Card label={t("energyMonth")} value={kwhText(energy.monthKwh)} cost={money(energy.monthCost)} />
        {energy.lastMonthKwh !== undefined && <Card label={t("energyLastMonth")} value={kwhText(energy.lastMonthKwh)} cost={money(energy.lastMonthCost)} />}
        {energy.acTodayKwh !== undefined && <Card label={t("acToday")} value={kwhText(energy.acTodayKwh)} />}
        {energy.acMonthKwh !== undefined && <Card label={t("acMonth")} value={kwhText(energy.acMonthKwh)} />}
      </div>
      <section className={styles.chart}>
        <h3>{t("energyDaily")} · kWh</h3>
        {sampled.length ? (
          <>
            <StackedBars items={sampled.map((d) => ({ label: d.day.slice(8), ...splitDay(d.totalKwh, d.acKwh) }))} colors={["#5aa8f2", "#b9a4f0"]} height={300} />
            <div className={styles.legend}>
              <span>
                <i style={{ background: "#5aa8f2" }} />
                {t("acLabel")}
              </span>
              <span>
                <i style={{ background: "#b9a4f0" }} />
                {t("restOfHouse")}
              </span>
            </div>
          </>
        ) : days.length ? (
          <Bars items={days} color="var(--md-warm)" height={330} highlightLast />
        ) : (
          <div className={styles.none}>{t("historyCollecting")}</div>
        )}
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
