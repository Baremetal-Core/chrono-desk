import type { EnergyConfig, EnergyPayload } from "@chrono-desk/shared";
import type { ConfigStore } from "./config.js";
import type { HaService } from "./ha.js";
import type { HaLive } from "./ha-live.js";
import type { EnergyHistory } from "./energyHistory.js";

const STATS_TTL_MS = 5 * 60_000;

/**
 * Estimated cost (incl. VAT) of `kwh` in a billing month. Tiered tariffs use cumulative monthly blocks
 * (`upTo` in kWh, last block `upTo: null`), like EVN's residential prices. null without a tariff.
 */
export function energyCost(kwh: number, cfg: Pick<EnergyConfig, "tariff" | "flatPrice" | "tiers" | "vatPercent">): number | null {
  if (cfg.tariff === "none" || kwh < 0) return null;
  let cost = 0;
  if (cfg.tariff === "flat") cost = kwh * cfg.flatPrice;
  else {
    if (!cfg.tiers.length) return null;
    let rest = kwh;
    let lower = 0;
    for (const t of cfg.tiers) {
      const cap = t.upTo == null ? Infinity : Math.max(0, t.upTo - lower);
      const use = Math.min(rest, cap);
      cost += use * t.price;
      rest -= use;
      if (t.upTo != null) lower = t.upTo;
      if (rest <= 0) break;
    }
    if (rest > 0) cost += rest * cfg.tiers[cfg.tiers.length - 1]!.price; // beyond the last block
  }
  return cost * (1 + cfg.vatPercent / 100);
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function dayKey(ms: number, tz: string): string {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f.format(ms); // YYYY-MM-DD
}

const hourFmt = new Map<string, Intl.DateTimeFormat>();
/** Local hour "YYYY-MM-DDTHH" of `ms` in `tz`. */
export function hourKey(ms: number, tz: string): string {
  let f = hourFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
    hourFmt.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}`;
}

/** Sum statistics rows into buckets (hour or month keys); `change` in kWh, negative changes ignored. */
export function bucketStatistics(rows: unknown, key: (ms: number) => string): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as { start?: number | string; change?: number | null }[]) {
    const start = typeof r.start === "number" ? r.start : typeof r.start === "string" ? Date.parse(r.start) : NaN;
    if (!Number.isFinite(start) || typeof r.change !== "number" || !Number.isFinite(r.change)) continue;
    const k = key(start);
    out.set(k, (out.get(k) ?? 0) + Math.max(0, r.change));
  }
  return out;
}

/** Instant of local midnight of the day containing `ms` in `tz`. */
/**
 * Last month's consumption up to the same point: days 1 … d−1 in full plus the elapsed share of day d (d = today's
 * day of the month); all of last month if it is shorter than d. Days missing from the history are filled from
 * last month's total when it is known (total − recorded days, spread evenly over the missing ones: exact in sum,
 * approximate per day) and the result is then marked estimated. Null when that is not possible either.
 */
export function lastMonthToDate(kwhOf: (day: string) => number | null | undefined, now: number, tz: string, lastMonthTotal?: number | null): { kwh: number; estimated: boolean } | null {
  const today = dayKey(now, tz);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const ym = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const len = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const share = Math.min(1, Math.max(0, (now - localMidnight(now, tz)) / 86_400_000));
  const days = Array.from({ length: len }, (_, i) => kwhOf(`${ym}-${String(i + 1).padStart(2, "0")}`));
  const missing = days.filter((v) => v == null).length;
  let fill = 0;
  if (missing) {
    if (lastMonthTotal == null) return null;
    const rest = lastMonthTotal - days.reduce<number>((a, v) => a + (v ?? 0), 0);
    if (rest < 0) return null;
    fill = rest / missing;
  }
  let sum = 0;
  let estimated = false;
  for (let day = 1; day <= Math.min(d, len); day++) {
    const v = days[day - 1];
    if (v == null) estimated = true;
    sum += (v ?? fill) * (day < d ? 1 : share);
  }
  return { kwh: Math.round(sum * 100) / 100, estimated };
}

export function localMidnight(ms: number, tz: string): number {
  const [y, mo, d] = dayKey(ms, tz).split("-").map(Number);
  const guess = Date.UTC(y!, mo! - 1, d!);
  const offset = (at: number) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(at);
    const o: Record<string, number> = {};
    for (const x of p) if (x.type !== "literal") o[x.type] = Number(x.value);
    return Date.UTC(o.year!, o.month! - 1, o.day!, o.hour! % 24, o.minute!, o.second!) - (at - (at % 1000));
  };
  return guess - offset(guess - offset(guess));
}

/** Daily totals from `recorder/statistics_during_period` rows (start in ms or ISO; `change` in kWh). */
export function dailyFromStatistics(rows: unknown, tz: string): { day: string; kwh: number }[] {
  if (!Array.isArray(rows)) return [];
  const byDay = new Map<string, number>();
  for (const r of rows as { start?: number | string; change?: number | null }[]) {
    const start = typeof r.start === "number" ? r.start : typeof r.start === "string" ? Date.parse(r.start) : NaN;
    if (!Number.isFinite(start) || typeof r.change !== "number" || !Number.isFinite(r.change)) continue;
    const k = dayKey(start, tz);
    byDay.set(k, (byDay.get(k) ?? 0) + Math.max(0, r.change));
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, kwh]) => ({ day, kwh }));
}

/**
 * Power (W, instantaneous, measured), energy today / this month / last 31 days (kWh, from Home Assistant's
 * long-term statistics, so meter resets and units are handled by HA) and the estimated cost.
 */
/** kWh from a sensor state in kWh, Wh or MWh; null when unavailable. */
export function kwhOf(s: { state: string; attributes?: Record<string, unknown> } | undefined): number | null {
  if (!s || s.state.trim() === "") return null;
  const v = Number(s.state);
  if (!Number.isFinite(v)) return null;
  const unit = String(s.attributes?.unit_of_measurement ?? "kWh").toLowerCase();
  return unit === "wh" ? v / 1000 : unit === "mwh" ? v * 1000 : v;
}

export class EnergyService {
  private stats = new Map<string, { at: number; daily: { day: string; kwh: number }[]; today: number | null }>();

  constructor(
    private readonly config: ConfigStore,
    private readonly ha: HaService,
    private readonly live: HaLive,
    private readonly now: () => number = Date.now,
    private readonly history?: EnergyHistory,
  ) {}

  private lastRecord = 0;

  /** Read the sensors so the local history keeps filling while no display is open. */
  async sample(): Promise<void> {
    if (this.config.get().energy.enabled) await this.get();
  }

  invalidate(): void {
    this.stats.clear();
    this.periodCache.clear();
  }

  private periodCache = new Map<string, { at: number; v: Map<string, number> }>();

  /** Hourly (last 48 h) or monthly (last 12 months) change of a sensor from Home Assistant statistics. */
  private async period(entity: string, tz: string, period: "hour" | "month"): Promise<Map<string, number>> {
    const ck = `${entity}|${tz}|${period}`;
    const c = this.periodCache.get(ck);
    if (c && this.now() - c.at < STATS_TTL_MS) return c.v;
    const t = this.now();
    let start: number;
    if (period === "hour") start = t - 48 * 3_600_000;
    else {
      const [y, m] = dayKey(t, tz).split("-").map(Number);
      start = localMidnight(Date.UTC(y!, m! - 12, 1, 12), tz); // first day of the month 11 months ago
    }
    const rows = await this.live.call<Record<string, unknown[]>>({ type: "recorder/statistics_during_period", statistic_ids: [entity], types: ["change"], units: { energy: "kWh" }, start_time: new Date(start).toISOString(), period });
    const v = bucketStatistics(rows?.[entity], period === "hour" ? (ms) => hourKey(ms, tz) : (ms) => dayKey(ms, tz).slice(0, 7));
    this.periodCache.set(ck, { at: t, v });
    return v;
  }

  private async statistics(entity: string, tz: string) {
    const key = `${entity}|${tz}`;
    const cached = this.stats.get(key);
    if (cached && this.now() - cached.at < STATS_TTL_MS) return cached;
    const t = this.now();
    const today0 = localMidnight(t, tz);
    // 62 days: always back to the 1st of last month (for the same-point-last-month comparison).
    const start = localMidnight(today0 - 62 * 86_400_000, tz);
    const base = { type: "recorder/statistics_during_period", statistic_ids: [entity], types: ["change"], units: { energy: "kWh" } };
    const [days, hours] = await Promise.all([
      this.live.call<Record<string, unknown[]>>({ ...base, start_time: new Date(start).toISOString(), period: "day" }),
      this.live.call<Record<string, unknown[]>>({ ...base, start_time: new Date(today0).toISOString(), period: "hour" }),
    ]);
    const todayKey = dayKey(t, tz);
    const daily = dailyFromStatistics(days?.[entity], tz).filter((d) => d.day !== todayKey);
    const hourly = dailyFromStatistics(hours?.[entity], tz).find((d) => d.day === todayKey);
    // No hourly bucket yet today: 0 if the sensor has statistics at all (just after midnight), else unknown.
    const hasStats = (days?.[entity]?.length ?? 0) > 0 || (hours?.[entity]?.length ?? 0) > 0;
    const today = hourly ? hourly.kwh : hasStats ? 0 : null;
    if (today != null) daily.push({ day: todayKey, kwh: today });
    const v = { at: t, daily, today };
    this.stats.set(key, v);
    return v;
  }

  async get(): Promise<EnergyPayload> {
    const cfg = this.config.get().energy;
    const tz = this.config.get().timezone;
    const t = this.now();
    const base: EnergyPayload = { configured: false, error: null, powerW: null, todayKwh: null, monthKwh: null, daily: [], currency: cfg.currency, todayCost: null, monthCost: null, fetchedAt: t };
    const direct = [cfg.todayEntity, cfg.monthEntity, cfg.lastMonthEntity, cfg.acTodayEntity, cfg.acMonthEntity].filter(Boolean);
    if (!cfg.powerEntity && !cfg.energyEntity && !direct.length) return base;
    const out: EnergyPayload = { ...base, configured: true };
    const errors: string[] = [];

    if (cfg.powerEntity) {
      try {
        const s = (await this.ha.statesFor([cfg.powerEntity])).get(cfg.powerEntity);
        const v = s ? Number(s.state) : NaN;
        const unit = String(s?.attributes?.unit_of_measurement ?? "W");
        if (Number.isFinite(v) && s?.state.trim() !== "") out.powerW = unit.toLowerCase() === "kw" ? v * 1000 : v;
        else errors.push("power sensor unavailable");
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }

    if (cfg.energyEntity) {
      try {
        const st = await this.statistics(cfg.energyEntity, tz);
        out.daily = st.daily.slice(-31);
        out.todayKwh = st.today;
        const month = dayKey(t, tz).slice(0, 7);
        const inMonth = st.daily.filter((d) => d.day.startsWith(month));
        out.monthKwh = inMonth.length ? inMonth.reduce((a, d) => a + d.kwh, 0) : null;
        if (out.monthKwh != null) {
          out.monthCost = energyCost(out.monthKwh, cfg);
          if (out.todayKwh != null) {
            const before = energyCost(out.monthKwh - out.todayKwh, cfg);
            out.todayCost = out.monthCost != null && before != null ? out.monthCost - before : null;
          }
        }
        if (!st.daily.length) errors.push("no statistics for the energy sensor (it needs state_class total or total_increasing)");
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    // Sensors that report today's / this month's total directly win over values derived from the meter.
    if (direct.length) {
      try {
        const states = await this.ha.statesFor(direct);
        const read = (id: string, label: string) => {
          const v = kwhOf(states.get(id));
          if (v == null) errors.push(`${label} sensor unavailable`);
          return v;
        };
        if (cfg.todayEntity) out.todayKwh = read(cfg.todayEntity, "today");
        if (cfg.monthEntity) out.monthKwh = read(cfg.monthEntity, "month");
        if (cfg.lastMonthEntity) {
          out.lastMonthKwh = read(cfg.lastMonthEntity, "last month");
          out.lastMonthCost = out.lastMonthKwh != null ? energyCost(out.lastMonthKwh, cfg) : null;
        }
        if (cfg.acTodayEntity) out.acTodayKwh = read(cfg.acTodayEntity, "AC today");
        if (cfg.acMonthEntity) out.acMonthKwh = read(cfg.acMonthEntity, "AC month");
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
      // History from the daily sensor's long-term statistics when there is no meter (HA handles the daily reset).
      if (!cfg.energyEntity && cfg.todayEntity) {
        try {
          out.daily = (await this.statistics(cfg.todayEntity, tz)).daily.slice(-31);
        } catch {
          /* no statistics: the history chart stays empty */
        }
      }
      // Keep the day's latest readings (at most once a minute) for the locally sampled history.
      if (this.history && t - this.lastRecord >= 60_000 && (out.todayKwh != null || out.monthKwh != null || out.acTodayKwh != null || out.acMonthKwh != null)) {
        this.lastRecord = t;
        await this.history
          .record(dayKey(t, tz), t, { today: cfg.todayEntity ? out.todayKwh : null, month: cfg.monthEntity ? out.monthKwh : null, acToday: out.acTodayKwh ?? null, acMonth: out.acMonthKwh ?? null }, hourKey(t, tz))
          .catch(() => undefined);
      }
      out.monthCost = out.monthKwh != null ? energyCost(out.monthKwh, cfg) : null;
      if (out.monthKwh != null && out.todayKwh != null) {
        const before = energyCost(Math.max(0, out.monthKwh - out.todayKwh), cfg);
        out.todayCost = out.monthCost != null && before != null ? out.monthCost - before : null;
      } else if (out.todayKwh != null) out.todayCost = energyCost(out.todayKwh, cfg);
    }
    const localDays = this.history ? await this.history.daily(62).catch(() => []) : [];
    if (this.history) out.history = localDays.slice(-31);
    // Home Assistant's own statistics of the month / AC sensors (when it keeps them) fill the days before local
    // sampling started, and give today's house total when there is no "today" sensor. Local samples win.
    if (direct.length && !cfg.energyEntity) {
      const stat = async (id: string) => (id ? await this.statistics(id, tz).catch(() => null) : null);
      const [house, ac] = await Promise.all([stat(cfg.monthEntity), stat(cfg.acTodayEntity || cfg.acMonthEntity)]);
      const local = new Map(localDays.map((d) => [d.day, d]));
      const days = new Set([...(house?.daily ?? []).map((d) => d.day), ...(ac?.daily ?? []).map((d) => d.day), ...local.keys()]);
      const houseBy = new Map((house?.daily ?? []).map((d) => [d.day, d.kwh]));
      const acBy = new Map((ac?.daily ?? []).map((d) => [d.day, d.kwh]));
      const r2 = (v: number | null | undefined) => (v == null ? null : Math.round(v * 100) / 100);
      const all = [...days].sort().map((day) => ({ day, totalKwh: local.get(day)?.totalKwh ?? r2(houseBy.get(day)), acKwh: local.get(day)?.acKwh ?? r2(acBy.get(day)) }));
      out.history = all.slice(-31);
      const totals = new Map(all.map((d) => [d.day, d.totalKwh]));
      const ref = lastMonthToDate((day) => totals.get(day), t, tz, out.lastMonthKwh);
      out.lastMonthToDateKwh = ref?.kwh ?? null;
      out.lastMonthToDateEstimated = ref?.estimated ?? false;
      // Hourly and monthly views: Home Assistant statistics, overridden by local samples where they exist.
      const merge = (stats: [Map<string, number> | null, Map<string, number> | null], local: { key: string; totalKwh: number | null; acKwh: number | null }[], n: number) => {
        const lm = new Map(local.map((x) => [x.key, x]));
        const keys = new Set([...(stats[0]?.keys() ?? []), ...(stats[1]?.keys() ?? []), ...lm.keys()]);
        return [...keys]
          .sort()
          .slice(-n)
          .map((key) => ({ key, totalKwh: lm.get(key)?.totalKwh ?? r2(stats[0]?.get(key)), acKwh: lm.get(key)?.acKwh ?? r2(stats[1]?.get(key)) }));
      };
      const per = async (id: string, p: "hour" | "month") => (id ? await this.period(id, tz, p).catch(() => null) : null);
      const acId = cfg.acTodayEntity || cfg.acMonthEntity;
      const [hH, hA, mH, mA] = await Promise.all([per(cfg.monthEntity, "hour"), per(acId, "hour"), per(cfg.monthEntity, "month"), per(acId, "month")]);
      out.hourly = merge([hH, hA], this.history ? await this.history.hourly().catch(() => []) : [], 48);
      out.monthly = merge([mH, mA], this.history ? await this.history.monthly().catch(() => []) : [], 12);
      // The month sensors are authoritative for this month and the last one.
      const thisMonth = dayKey(t, tz).slice(0, 7);
      const [y, m] = thisMonth.split("-").map(Number);
      const lastMonth = new Date(Date.UTC(y!, m! - 2, 1)).toISOString().slice(0, 7);
      for (const [key, kwh] of [[lastMonth, out.lastMonthKwh], [thisMonth, out.monthKwh]] as const) {
        if (kwh == null) continue;
        const row = out.monthly.find((r) => r.key === key);
        if (row) row.totalKwh = r2(kwh);
        else out.monthly.push({ key, totalKwh: r2(kwh), acKwh: null });
      }
      out.monthly.sort((a, b) => a.key.localeCompare(b.key));
      const todayKey = dayKey(t, tz);
      const today = out.history.find((d) => d.day === todayKey);
      if (out.todayKwh == null && today?.totalKwh != null) {
        out.todayKwh = today.totalKwh;
        if (out.monthKwh != null) {
          const before = energyCost(Math.max(0, out.monthKwh - out.todayKwh), cfg);
          out.todayCost = out.monthCost != null && before != null ? out.monthCost - before : null;
        }
      }
    }
    out.error = errors.length ? errors.join("; ") : null;
    return out;
  }
}
