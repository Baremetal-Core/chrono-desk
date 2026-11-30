import { useEffect, useState } from "react";
import type { InfraDeviceState, InfraHistory } from "@chrono-desk/shared";
import { Cpu, ExternalLink, Gauge, Monitor, Power, RefreshCw, RotateCcw, Server, type LucideIcon } from "lucide-react";
import { useT, type Key } from "../../i18n";
import { clockText } from "../../core/eventText";
import { durationText, pctText, rateText } from "../../core/units";
import { useClockMinute } from "../../faces/useClock";
import { api } from "../../settings/api";
import { useAuth } from "../../settings/auth";
import { useLive } from "../../settings/live";
import { Spark } from "../../ui/Chart";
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

function useHistory(id: string | null) {
  const [h, setH] = useState<InfraHistory | null>(null);
  useEffect(() => {
    setH(null);
    if (!id) return;
    let stop = false;
    const load = () => void api<InfraHistory>(`/api/infra/${id}/history?hours=6`).then((x) => !stop && setH(x)).catch(() => undefined);
    load();
    const t = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [id]);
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
  const history = useHistory(sel?.id ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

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
  const netValues = pts.flatMap((p) => [p.rx, p.tx]).filter((v): v is number => v != null);
  const netMax = Math.max(1, ...netValues);
  const Icon = KIND[sel.kind];

  return (
    <div className={styles.app}>
      <nav className={`${styles.list} scroll`}>
        {devices.map((d) => {
          const I = KIND[d.kind];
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
              ["CPU", pctText(sel.cpu)],
              ["RAM", pctText(sel.mem)],
              [t("swap"), pctText(sel.swap)],
              ["Disk", pctText(sel.disk)],
              [t("temperature"), sel.tempC == null ? "—" : `${Math.round(sel.tempC)}°C`],
              [t("load"), sel.load == null ? "—" : sel.load.toFixed(2)],
              [t("uptime"), durationText(sel.uptimeSec)],
              [`${t("network")} ↓`, rateText(sel.netRxBps)],
              [`${t("network")} ↑`, rateText(sel.netTxBps)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className={styles.stat}>
              <span>{k}</span>
              <b>{up ? v : "—"}</b>
            </div>
          ))}
        </div>

        <h3>{t("history6h")}</h3>
        <div className={styles.charts}>
          <div className={styles.chart}>
            <span>CPU · RAM</span>
            <Spark values={pts.map((p) => p.cpu)} color="#8ab9ec" height={130} />
            <div className={styles.overlay}>
              <Spark values={pts.map((p) => p.mem)} color="#d7a9c1" height={130} fill={false} />
            </div>
          </div>
          <div className={styles.chart}>
            <span>{t("temperature")}</span>
            <Spark values={pts.map((p) => p.tempC)} max={100} color="#f5cd7c" height={130} />
          </div>
          <div className={styles.chart}>
            <span>
              {t("network")} · {netValues.length ? rateText(netMax) : "—"}
            </span>
            <Spark values={pts.map((p) => p.rx)} max={netMax} color="#83c6a0" height={130} />
            <div className={styles.overlay}>
              <Spark values={pts.map((p) => p.tx)} max={netMax} color="#e6ad65" height={130} fill={false} />
            </div>
          </div>
        </div>

        {sel.services.length > 0 && (
          <>
            <h3>{t("services")}</h3>
            <div className={styles.services}>
              {sel.services.map((s) => (
                <span key={s.name} data-ok={s.ok}>
                  <i />
                  {s.name}
                </span>
              ))}
            </div>
          </>
        )}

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
          {can("admin") &&
            up &&
            sel.actions.restart.map((s) => (
              <button key={s} disabled={!!busy} onClick={() => setConfirm(s)}>
                <RotateCcw size={30} />
                {t("infraRestart", { s })}
              </button>
            ))}
        </div>
        {msg && <div className={styles.error}>{msg}</div>}
      </section>

      {confirm && (
        <div className={styles.modal} onClick={() => setConfirm(null)}>
          <div className={styles.dialog} onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
            <p>{t("infraRestartConfirm", { s: confirm, d: sel.name })}</p>
            <div>
              <button onClick={() => setConfirm(null)}>{t("cancel")}</button>
              <button
                className={styles.danger}
                onClick={() => {
                  const s = confirm;
                  setConfirm(null);
                  void act(`restart:${s}`, () => api(`/api/infra/${sel.id}/restart`, { method: "POST", body: { service: s } }));
                }}
              >
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
