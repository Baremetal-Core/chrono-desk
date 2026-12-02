import type { Lang } from "../i18n";
import { localeOf } from "../i18n";

/** 1234 -> "1.2 kB/s" (decimal units, like most network tools). */
export function rateText(bps: number | null): string {
  if (bps == null) return "—";
  const units = ["B/s", "kB/s", "MB/s", "GB/s"];
  let v = bps;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** Seconds -> "12d 3h" / "5h 20m" / "42m". */
export function durationText(sec: number | null): string {
  if (sec == null) return "—";
  const d = Math.floor(sec / 86_400);
  const h = Math.floor((sec % 86_400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

export const pctText = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);

export function moneyText(v: number | null, currency: string, lang: Lang): string {
  if (v == null) return "—";
  try {
    return new Intl.NumberFormat(localeOf(lang), { style: "currency", currency, maximumFractionDigits: currency === "VND" || currency === "JPY" ? 0 : 2 }).format(v);
  } catch {
    return `${Math.round(v)} ${currency}`;
  }
}

export const kwhText = (v: number | null) => (v == null ? "—" : `${v >= 100 ? Math.round(v) : v.toFixed(1)} kWh`);
export const wattText = (v: number | null) => (v == null ? "—" : v >= 10_000 ? `${(v / 1000).toFixed(1)} kW` : `${Math.round(v)} W`);

/** 3.4e9 of 8e9 bytes -> "3.2 / 7.5 GB" (binary units, like `free -h`); MB below 1 GB. */
export function bytesText(b: { used: number; total: number } | null | undefined): string | null {
  if (!b) return null;
  const GB = 1024 ** 3;
  const big = b.total >= GB;
  const f = (v: number) => (big ? (v / GB >= 100 ? Math.round(v / GB).toString() : (v / GB).toFixed(1)) : Math.round(v / 1024 ** 2).toString());
  return `${f(b.used)} / ${f(b.total)} ${big ? "GB" : "MB"}`;
}
