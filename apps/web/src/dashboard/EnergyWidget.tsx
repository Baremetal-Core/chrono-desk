import type { EnergyPayload } from "@chrono-desk/shared";
import { Zap } from "lucide-react";
import { useT } from "../i18n";
import { useClockMinute } from "../faces/useClock";
import { kwhText, moneyText } from "../core/units";
import { useEnergy } from "../settings/useEnergy";
import type { MockScenario, WidgetState } from "./model";
import type { WidgetViewProps } from "./widgets";
import { StackedBars, splitDay } from "../ui/Chart";
import s from "./EnergyWidget.module.css";

const HOUR = 3600_000;

/** Sample figures for ?mock=… (clearly mock data, like the other widgets). */
function mockEnergy(now: number, scenario: MockScenario): EnergyPayload {
  const day = (n: number) => new Date(now - n * 24 * HOUR).toISOString().slice(0, 10);
  return {
    configured: true,
    error: scenario === "degraded" ? "AC month sensor unavailable" : null,
    powerW: null,
    todayKwh: 6.4,
    monthKwh: 182,
    lastMonthKwh: 214,
    acTodayKwh: 3.1,
    acMonthKwh: scenario === "degraded" ? null : 96,
    daily: [],
    history: Array.from({ length: 14 }, (_, i) => ({ day: day(13 - i), totalKwh: 5 + ((i * 7) % 5) + (i % 3) * 0.8, acKwh: 2 + ((i * 5) % 4) * 0.7 })),
    currency: "VND",
    todayCost: 14_800,
    monthCost: 452_000,
    lastMonthCost: 541_000,
    fetchedAt: now,
  };
}

export function useEnergyData(mock: MockScenario | null): WidgetState<EnergyPayload> {
  const t = useT();
  const now = useClockMinute().ms;
  const { energy, offline } = useEnergy(!mock);
  if (mock === "offline") return { status: "error", message: t("integrationsDown") };
  if (mock) return { status: "ready", data: mockEnergy(now, mock) };
  if (!energy) return offline ? { status: "error", message: t("offline") } : { status: "loading" };
  if (!energy.configured) return { status: "empty", message: t("energyNone"), action: { label: "appSettings", app: "settings" } };
  return { status: "ready", data: energy, stale: !!energy.error, updatedAt: energy.fetchedAt };
}

/** Header badge: what the bars show. */
export function EnergyBadge({ data }: WidgetViewProps<EnergyPayload>) {
  const t = useT();
  if (!data.history?.some((d) => d.acKwh != null)) return null;
  return (
    <span className={s.legend}>
      <i style={{ background: "#5aa8f2" }} />
      {t("acLabel")}
      <i style={{ background: "#b9a4f0" }} />
      {t("restOfHouse")}
    </span>
  );
}

function Stat({ label, kwh, cost, sub, tone, big }: { label: string; kwh: number | null | undefined; cost?: string | null; sub?: React.ReactNode; tone: string; big?: boolean }) {
  return (
    <div className={s.stat} data-big={big} style={{ "--tone": tone } as React.CSSProperties}>
      <span className={s.label}>{label}</span>
      <b className={s.value}>{kwhText(kwh ?? null)}</b>
      {(cost || sub) && (
        <span className={s.sub}>
          {cost && <span>~{cost}</span>}
          {sub}
        </span>
      )}
    </div>
  );
}

/** This month vs last month, AC today, and the daily house/AC chart when there is room. */
export function EnergyView({ data }: WidgetViewProps<EnergyPayload>) {
  const t = useT();
  const c = useClockMinute();
  const money = (v: number | null | undefined) => (v != null ? moneyText(v, data.currency, c.lang) : null);
  const delta = data.monthKwh != null && data.lastMonthKwh ? Math.round(((data.monthKwh - data.lastMonthKwh) / data.lastMonthKwh) * 100) : null;
  const days = (data.history ?? []).filter((d) => d.totalKwh != null || d.acKwh != null).slice(-14);
  return (
    <div className={s.energy}>
      <div className={s.grid}>
        <Stat big label={t("today")} kwh={data.todayKwh} cost={money(data.todayCost)} tone="#e8c27a" />
        <Stat
          big
          label={t("energyMonth")}
          kwh={data.monthKwh}
          cost={money(data.monthCost)}
          tone="var(--md-energy, #b9a4f0)"
          sub={
            delta != null && (
              <em className={s.delta} data-up={delta > 0}>
                {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}%
              </em>
            )
          }
        />
        <Stat label={t("energyLastMonth")} kwh={data.lastMonthKwh} cost={money(data.lastMonthCost)} tone="var(--md-text-2)" />
        {data.acTodayKwh !== undefined && <Stat label={t("acToday")} kwh={data.acTodayKwh} tone="#5aa8f2" />}
      </div>
      {days.length > 0 && (
        <div className={s.chart} aria-hidden>
          <StackedBars items={days.map((d) => ({ label: d.day.slice(8), ...splitDay(d.totalKwh, d.acKwh) }))} colors={["#5aa8f2", "#b9a4f0"]} height="100%" labels values valueClass={s.val} fontSize={11} />
        </div>
      )}
    </div>
  );
}
