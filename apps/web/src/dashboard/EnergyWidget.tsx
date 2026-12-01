import type { EnergyPayload } from "@chrono-desk/shared";
import { Zap } from "lucide-react";
import { useT } from "../i18n";
import { useClockMinute } from "../faces/useClock";
import { kwhText, moneyText } from "../core/units";
import { useEnergy } from "../settings/useEnergy";
import type { MockScenario, WidgetState } from "./model";
import type { WidgetViewProps } from "./widgets";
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
    daily: Array.from({ length: 14 }, (_, i) => ({ day: day(13 - i), kwh: 4 + ((i * 7) % 5) + (i % 3) * 0.8 })),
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

/** Header badge: today's total. */
export function EnergyBadge({ data }: WidgetViewProps<EnergyPayload>) {
  const t = useT();
  if (data.todayKwh == null) return null;
  return (
    <span className={s.badge}>
      {t("today")} {kwhText(data.todayKwh)}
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

/** This month vs last month, and the air conditioner's share; daily bars when there is room. */
export function EnergyView({ data }: WidgetViewProps<EnergyPayload>) {
  const t = useT();
  const c = useClockMinute();
  const money = (v: number | null | undefined) => (v != null ? moneyText(v, data.currency, c.lang) : null);
  const delta = data.monthKwh != null && data.lastMonthKwh ? Math.round(((data.monthKwh - data.lastMonthKwh) / data.lastMonthKwh) * 100) : null;
  const acShare = data.acMonthKwh != null && data.monthKwh ? Math.round((data.acMonthKwh / data.monthKwh) * 100) : null;
  const days = data.daily.slice(-14);
  const max = Math.max(0.001, ...days.map((d) => d.kwh));
  const hasAc = data.acTodayKwh !== undefined || data.acMonthKwh !== undefined;
  return (
    <div className={s.energy}>
      <div className={s.grid}>
        <Stat
          big
          label={t("energyMonth")}
          kwh={data.monthKwh}
          cost={money(data.monthCost)}
          tone="var(--md-energy, #b9a4f0)"
          sub={
            delta != null && (
              <em className={s.delta} data-up={delta > 0}>
                {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}% {t("vsLastMonth")}
              </em>
            )
          }
        />
        <Stat label={t("energyLastMonth")} kwh={data.lastMonthKwh} cost={money(data.lastMonthCost)} tone="var(--md-text-2)" />
        {hasAc && (
          <>
            <Stat label={t("acToday")} kwh={data.acTodayKwh} tone="var(--md-primary)" />
            <Stat label={t("acMonth")} kwh={data.acMonthKwh} tone="var(--md-primary)" sub={acShare != null && <em>{t("shareOfMonth", { n: acShare })}</em>} />
          </>
        )}
      </div>
      {days.length > 1 && (
        <div className={s.bars} aria-hidden>
          {days.map((d, i) => (
            <i key={d.day} style={{ height: `${Math.max(6, (d.kwh / max) * 100)}%` }} data-last={i === days.length - 1} />
          ))}
        </div>
      )}
      {data.monthCost != null && (
        <span className={s.note}>
          <Zap size={14} />
          {t("estimatedTag")}
        </span>
      )}
    </div>
  );
}
