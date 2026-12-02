import { useState } from "react";
import { z } from "zod";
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
    lastMonthToDateKwh: 158,
    acTodayKwh: 3.1,
    acMonthKwh: scenario === "degraded" ? null : 96,
    daily: [],
    hourly: Array.from({ length: 24 }, (_, i) => ({ key: new Date(now - (23 - i) * HOUR + 7 * HOUR).toISOString().slice(0, 13), totalKwh: 0.15 + ((i * 7) % 5) * 0.08, acKwh: i > 10 && i < 22 ? 0.1 + (i % 3) * 0.05 : 0.02 })),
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

export const EnergyOptions = z.object({ chart: z.enum(["day", "hour"]).default("day") });

/** This month vs last month, AC today, and a house/AC chart (days or hours) with a tap-to-read value line. */
export function EnergyView({ data, options }: WidgetViewProps<EnergyPayload>) {
  const t = useT();
  const c = useClockMinute();
  const { chart } = EnergyOptions.catch({ chart: "day" }).parse(options ?? {});
  const [pick, setPick] = useState<number | null>(null);
  const money = (v: number | null | undefined) => (v != null ? moneyText(v, data.currency, c.lang) : null);
  // Against last month up to the same day and time (the whole of last month would always look like a big drop early on).
  const ref = data.lastMonthToDateKwh;
  const delta = data.monthKwh != null && ref ? Math.round(((data.monthKwh - ref) / ref) * 100) : null;
  const has = (d: { totalKwh: number | null; acKwh: number | null }) => d.totalKwh != null || d.acKwh != null;
  const rows =
    chart === "hour"
      ? (data.hourly ?? []).filter(has).slice(-24).map((d) => ({ label: `${d.key.slice(11)}h`, when: `${d.key.slice(11)}:00`, total: d.totalKwh, ac: d.acKwh }))
      : (data.history ?? []).filter(has).slice(-14).map((d) => ({ label: d.day.slice(8), when: `${d.day.slice(8)}/${d.day.slice(5, 7)}`, total: d.totalKwh, ac: d.acKwh }));
  const sel = pick != null && pick < rows.length ? pick : rows.length - 1; // the latest bar until one is tapped
  const r = rows[sel];
  const short = (v: number | null) => (v == null ? "—" : v >= 10 ? Math.round(v) : v.toFixed(v >= 1 ? 1 : 2));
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
              <em className={s.delta} data-up={delta > 0} title={t("energyVsLastMonth", { kwh: `${data.lastMonthToDateEstimated ? "≈ " : ""}${kwhText(ref!)}` })}>
                {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}%
              </em>
            )
          }
        />
        <Stat label={t("energyLastMonth")} kwh={data.lastMonthKwh} cost={money(data.lastMonthCost)} tone="var(--md-text-2)" />
        {data.acTodayKwh !== undefined && <Stat label={t("acToday")} kwh={data.acTodayKwh} tone="#5aa8f2" />}
      </div>
      {rows.length > 0 && r && (
        <div className={s.chartBox} data-noswipe>
          <div className={s.readout}>
            <span>{r.when}</span>
            <b>{short(r.total)} kWh</b>
            {r.ac != null && (
              <span className={s.ac}>
                <i /> {short(r.ac)}
              </span>
            )}
          </div>
          <div className={s.chart}>
            <StackedBars items={rows.map((d) => ({ label: d.label, ...splitDay(d.total, d.ac) }))} colors={["#5aa8f2", "#b9a4f0"]} height="100%" labels={false} selected={sel} onSelect={setPick} />
          </div>
        </div>
      )}
    </div>
  );
}
