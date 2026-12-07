import { useEffect, useState } from "react";
import type { InfraDeviceState, InfraHistory } from "@chrono-desk/shared";
import { Cpu, ExternalLink, Gauge, Laptop, Monitor, Power, RefreshCw, Server, type LucideIcon } from "lucide-react";
import { useT, type Key } from "../../i18n";
import { clockText } from "../../core/eventText";
import { bytesText, durationText, pctText, rateText } from "../../core/units";
import { useClockMinute } from "../../faces/useClock";
import { api } from "../../settings/api";
import { useAuth } from "../../settings/auth";
import { useLive } from "../../settings/live";
import { MetricChart, niceMax } from "./MetricChart";
import styles from "./Infra.module.css";

const KIND: Record<InfraDeviceState["kind"], LucideIcon> = { pi: Cpu, board: Gauge, server: Server, workstation: Monitor };
const STATUS: Record<InfraDeviceState["status"], Key> = {
  online: "statusOnline",
  degraded: "statusDegraded",
  sleeping: "statusSleeping",
  offline: "statusOffline",
  unreachable: "statusUnreachable",
  unknown: "statusUnknown",
};

function useHistory(id: string | null, hours: number) {
  const [h, setH] = useState<InfraHistory | null>(null);
  useEffect(() => {
    setH(null);
    if (!id) return;
    let stop = false;
    const load = () => void api<InfraHistory>(`/api/infra/${id}/history?hours=${hours}`).then((x) => !stop && setH(x)).catch(() => undefined);
    load();
    const t = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [id, hours]);
  return h;
}

/** Monitored machines: list, details with 6 h history, and the explicitly allowed actions. */
export default function InfraApp() {
  const t = useT();
  const c = useClockMinute();
  const { infra } = useLive();
  const { can } = useAuth();
  const devices = infra?.devices ?? [];
  const [selId, setSelId] = useState<string | null>(null);
  const sel = devices.find((d) => d.id === selId) ?? devices[0] ?? null;
  const [hours, setHours] = useState<1 | 6 | 24>(6);
  const history = useHistory(sel?.id ?? null, hours);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (!infra) return <div className={styles.msg}>{t("loading")}</div>;
  if (!devices.length || !sel) return <div className={styles.msg}>{t("infraNone")}</div>;

  const up = sel.status === "online" || sel.status === "degraded";
  const waking = !up && sel.wakingUntil != null && sel.wakingUntil > Date.now();
  const pts = history?.points ?? [];
  const series = (k: "cpu" | "mem" | "tempC" | "rx" | "tx") => pts.map((p) => ({ t: p.t, v: p[k] }));
  const maxOf = (k: "rx" | "tx") => niceMax(Math.max(1, ...pts.map((p) => p[k] ?? 0)));
  const temps = pts.map((p) => p.tempC).filter((v): v is number => v != null);
  const tempAxis = temps.length ? { min: Math.max(0, Math.floor((Math.min(...temps) - 5) / 10) * 10), max: Math.ceil((Math.max(...temps) + 5) / 10) * 10 } : { min: 20, max: 80 };
  const to = c.ms;
  const from = to - hours * 3_600_000;
  const pct = (v: number) => `${Math.round(v)}%`;
  const chartProps = { from, to, tz: c.tz, format: c.format };
  // A machine with a battery is a laptop, whatever kind it was given.
  const iconOf = (d: InfraDeviceState) => (d.battery ? Laptop : KIND[d.kind]);
  const Icon = iconOf(sel);

  return (
    <div className={styles.app}>
      <nav className={`${styles.list} scroll`}>
        {devices.map((d) => {
          const I = iconOf(d);
          return (
            <button key={d.id} className={`${styles.item} ${d.id === sel.id ? styles.itemOn : ""}`} data-status={d.status} onClick={() => setSelId(d.id)}>
              <I size={34} />
              <span className={styles.itemName}>{d.name}</span>
              <span className={styles.dot} title={t(STATUS[d.status])} />
              <span className={styles.itemMeta}>
                CPU {pctText(d.cpu)} · RAM {pctText(d.mem)}
              </span>
            </button>
          );
        })}
      </nav>

      <section className={`${styles.detail} scroll`} data-status={sel.status}>
        <header className={styles.head}>
          <Icon size={56} />
          <div>
            <h2>{sel.name}</h2>
            <div className={styles.status}>
              <i />
              {waking ? t("infraWaking") : t(STATUS[sel.status])}
              {sel.reason && <span className={styles.reason}>{sel.reason}</span>}
            </div>
          </div>
          <div className={styles.checked}>{sel.checkedAt ? t("lastCheck", { t: clockText(sel.checkedAt, c.tz, c.format) }) : ""}</div>
        </header>

        <div className={styles.stats}>
          {(
            [
              ["CPU", pctText(sel.cpu), null],
              ["RAM", pctText(sel.mem), bytesText(sel.bytes?.mem)],
              [t("swap"), sel.bytes?.swap === null && sel.bytes?.mem ? t("noSwap") : pctText(sel.swap), bytesText(sel.bytes?.swap)],
              ["Disk", pctText(sel.disk), bytesText(sel.bytes?.disk)],
              [t("temperature"), sel.tempC == null ? "—" : `${Math.round(sel.tempC)}°C`, null],
              [t("load"), sel.load == null ? "—" : sel.load.toFixed(2), null],
              [t("uptime"), durationText(sel.uptimeSec), null],
              [`${t("network")} ↓`, rateText(sel.netRxBps), null],
              [`${t("network")} ↑`, rateText(sel.netTxBps), null],
              ...(sel.battery ? ([[t("battery"), `${sel.battery.pct}%`, sel.battery.charging ? t("charging") : sel.battery.onAc ? t("onAc") : null]] as const) : []),
            ] as const
          ).map(([k, v, sub]) => (
            <div key={k} className={styles.stat}>
              <span>{k}</span>
              <b>{up ? v : "—"}</b>
              {up && sub && <em>{sub}</em>}
            </div>
          ))}
        </div>

        <div className={styles.histHead}>
          <h3>{t("history")}</h3>
          <div className={styles.ranges} role="tablist">
            {([1, 6, 24] as const).map((h) => (
              <button key={h} role="tab" aria-selected={hours === h} data-on={hours === h} onClick={() => setHours(h)}>
                {h} h
              </button>
            ))}
          </div>
        </div>
        <div className={styles.charts}>
          <MetricChart title="CPU" color="#8ab9ec" points={series("cpu")} fmt={pct} axis={{ min: 0, max: 100 }} {...chartProps} />
          <MetricChart title="RAM" color="#b4a0ff" points={series("mem")} fmt={pct} axis={{ min: 0, max: 100 }} {...chartProps} />
          <MetricChart title={t("temperature")} color="#f5cd7c" points={series("tempC")} fmt={(v) => `${Math.round(v)}°C`} axis={tempAxis} {...chartProps} />
          <MetricChart title={`${t("network")} ↓`} color="#83c6a0" points={series("rx")} fmt={rateText} axis={{ min: 0, max: maxOf("rx") }} {...chartProps} />
          <MetricChart title={`${t("network")} ↑`} color="#e6ad65" points={series("tx")} fmt={rateText} axis={{ min: 0, max: maxOf("tx") }} {...chartProps} />
        </div>

        <div className={styles.actions}>
          {!can("control") && <span className={styles.hint}>{t("readOnlyHint")}</span>}
          {can("control") && (
            <button disabled={!!busy} onClick={() => void act("refresh", () => api("/api/infra/refresh", { method: "POST", body: { id: sel.id } }))}>
              <RefreshCw size={30} className={busy === "refresh" ? styles.spin : ""} />
              {t("infraRefresh")}
            </button>
          )}
          {can("control") && sel.actions.wake && !up && (
            <button disabled={!!busy || waking} onClick={() => void act("wake", () => api(`/api/infra/${sel.id}/wake`, { method: "POST" }))}>
              <Power size={30} />
              {waking ? t("infraWaking") : t("infraWake")}
            </button>
          )}
          {sel.actions.managementUrl && (
            <a href={sel.actions.managementUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={30} />
              {t("infraManage")}
            </a>
          )}
        </div>
        {msg && <div className={styles.error}>{msg}</div>}
      </section>

    </div>
  );
}
