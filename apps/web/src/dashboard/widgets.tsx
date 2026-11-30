import { useMemo, useState, type ComponentType } from "react";
import type { EnergyPayload, MediaState, WeatherPayload, WidgetType } from "@chrono-desk/shared";
import { z } from "zod";
import {
  CalendarClock,
  Clock3,
  CloudSun,
  Cpu,
  Gauge,
  HardDrive,
  House,
  MemoryStick,
  Monitor,
  Music2,
  Pause,
  Play,
  PartyPopper,
  Server,
  SkipBack,
  SkipForward,
  Thermometer,
  type LucideIcon,
} from "lucide-react";
import type { AppId } from "../apps/registry";
import { FlipClockView } from "../faces/flip/FlipClock";
import { CompactAnalog, CompactDigital, CompactNixie } from "./compactFaces";
import { useClockMinute } from "../faces/useClock";
import { dayMonthYear, pad2, weekdayLong } from "../core/format";
import { lunarInfo } from "../core/lunarText";
import { addDays, type YMD } from "../core/calendarPlan";
import { nextHoliday, upcoming, whenOf, ymdKey } from "../core/events";
import { whenText } from "../core/eventText";
import { partsIn } from "../core/time";
import { useSecond } from "../core/ticker";
import { aqiColor, describeWeather, iconFor } from "../core/wmo";
import { useT, type Key } from "../i18n";
import { useDevice } from "../settings/device";
import { useEffective } from "../settings/effective";
import { useWeather } from "../settings/useWeather";
import { useCalendarEvents } from "../settings/useCalendar";
import { useEnergy } from "../settings/useEnergy";
import { useArtAccent, useMediaCommand, usePosition } from "../settings/useMedia";
import { kwhText, moneyText, wattText } from "../core/units";
import { WeatherGlyph } from "../ui/icons";
import { mockEvents, mockHome, mockMedia, mockServers, mockWeather, type MediaInfo } from "./mock";
import { haTiles, minutesSince, type DeviceStatus, type HomeTile, type InfraDevice, type MockScenario, type WidgetState } from "./model";
import { useTileLabels } from "./labels";
import { tileIcon } from "../ui/haIcons";
import { useAuth } from "../settings/auth";
import { useLive } from "../settings/live";
import { useHaCommands } from "../settings/useHaCommands";
import s from "./widgets.module.css";

export interface WidgetViewProps<T> {
  data: T;
  mock: MockScenario | null;
  /** This instance's options from the layout (validate with the widget's `options` schema). */
  options?: Record<string, unknown>;
}

/** Everything the dashboard needs to know about a widget type. */
export interface WidgetDef<T> {
  type: WidgetType;
  nameKey: Key;
  Icon: LucideIcon;
  /** Accent colour used for the card label. */
  accent: string;
  /** Column spans (of 12) the widget is designed for. */
  sizes: readonly number[];
  /** Relative row height in the landscape grid, and fixed height (px) when stacked on narrow screens. */
  rowWeight: number;
  minHeight: number;
  /** Expanded application opened by tapping the card. */
  app?: AppId;
  /** Per-instance options (validated; persisted with the layout in a later milestone). */
  options: z.ZodTypeAny;
  /** Data provider hook. Must call the same hooks on every render. */
  useData: (mock: MockScenario | null) => WidgetState<T>;
  View: ComponentType<WidgetViewProps<T>>;
}

const defineWidget = <T,>(d: WidgetDef<T>) => d as unknown as WidgetDef<unknown>;

/* ---------- Clock & calendar ---------- */

function Seconds() {
  return <span className={s.chip}>:{pad2(useSecond() % 60)}</span>;
}

/** The next calendar event, or else the next holiday: something useful even without Home Assistant. */
function NextUp({ date, mock }: { date: YMD; mock: MockScenario | null }) {
  const c = useClockMinute();
  const eff = useEffective();
  const t = useT();
  const key = ymdKey(date);
  const range = useMemo(() => ({ from: date, to: addDays(date, 7) }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const { payload } = useCalendarEvents(range.from, range.to, "upcoming", !mock);
  const holiday = useMemo(() => nextHoliday(date, 45), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const events = mock ? mockEvents(c.ms, mock, c.lang) : (payload?.events ?? []);
  const next = upcoming(events, c.ms, c.tz, 1)[0];
  if (next) {
    return (
      <div className={s.next}>
        <CalendarClock size={16} />
        <span className={s.nextTitle}>{next.title}</span>
        <span className={s.nextWhen}>{whenText(whenOf(next, c.ms, c.tz), c.tz, c.format, t)}</span>
      </div>
    );
  }
  if (!holiday || !eff.showHolidays) return null;
  const name = holiday.holiday ? (c.lang === "vi" ? holiday.holiday.vi : holiday.holiday.en) : t("tetName");
  return (
    <div className={s.next}>
      <PartyPopper size={16} />
      <span className={s.nextTitle}>{t("holidayIn", { name, n: holiday.inDays })}</span>
    </div>
  );
}

const ClockOptions = z.object({ face: z.enum(["flip", "digital", "analog", "nixie"]).default("flip") });

function ClockView({ mock, options }: WidgetViewProps<null>) {
  const { face } = ClockOptions.catch({ face: "flip" }).parse(options ?? {});
  const c = useClockMinute();
  const dev = useDevice();
  const eff = useEffective();
  const t = useT();
  const date = { year: c.parts.year, month: c.parts.month, day: c.parts.day };
  const lunar = eff.showLunar ? lunarInfo(date, c.lang, t) : null;
  return (
    <div className={s.clock}>
      <div className={s.clockFace} data-face={face}>
        {face === "flip" && <FlipClockView time={{ hour: c.parts.hour, minute: c.parts.minute }} format={c.format} palette={c.palette} tint={dev.tintDigits} compact />}
        {face === "digital" && <CompactDigital hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} />}
        {face === "analog" && <CompactAnalog hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} />}
        {face === "nixie" && <CompactNixie hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} />}
      </div>
      <div className={s.clockMeta}>
        <div className={s.clockDay}>{weekdayLong(date, c.lang)}</div>
        <div className={s.clockDate}>{dayMonthYear(date, c.lang)}</div>
        {lunar && <div className={s.clockLunar}>{lunar.primary}</div>}
        {lunar && eff.showHolidays && lunar.extras[0] && <div className={s.clockHoliday}>{lunar.extras[0]}</div>}
        <div className={s.chips}>
          <span className={s.chip}>{c.tz}</span>
          {dev.showSeconds && <Seconds />}
        </div>
        <NextUp date={date} mock={mock} />
      </div>
    </div>
  );
}

/* ---------- Weather ---------- */

function useWeatherData(mock: MockScenario | null): WidgetState<WeatherPayload> {
  const { weather, offline, stale } = useWeather(!mock);
  const now = useClockMinute().ms;
  const t = useT();
  if (mock === "offline") return { status: "error", message: t("integrationsDown") };
  if (mock) {
    const w = mockWeather(now, mock);
    return { status: "ready", data: w, stale: w.stale, updatedAt: w.fetchedAt };
  }
  if (!weather) return offline ? { status: "error", message: `${t("offline")} · ${t("noWeather")}` } : { status: "loading" };
  return { status: "ready", data: weather, stale: stale || offline, updatedAt: weather.fetchedAt };
}

function WeatherView({ data }: WidgetViewProps<WeatherPayload>) {
  const c = useClockMinute();
  const t = useT();
  const cur = data.current;
  const today = data.daily[0];
  const hours = data.hourly.filter((h) => h.time >= c.ms - 3600_000).slice(0, 6);
  const aqi = data.air?.usAqi ?? null;
  return (
    <div className={s.weather}>
      <div className={s.weatherTop}>
        <div className={s.weatherNow}>
          <div className={s.place}>{data.place.name}</div>
          <div className={s.tempRow}>
            <span className={s.glyph}>
              <WeatherGlyph kind={iconFor(cur.code)} night={!cur.isDay} size={96} />
            </span>
            <span className={s.temp}>{Math.round(cur.temperature)}°</span>
          </div>
          <div className={s.cond}>{describeWeather(cur.code, c.lang)}</div>
          {today && <div className={s.muted}>{t("highLow", { h: Math.round(today.max), l: Math.round(today.min) })}</div>}
        </div>
        <dl className={s.facts}>
          <div>
            <dt>{t("feelsLike")}</dt>
            <dd>{Math.round(cur.apparent)}°</dd>
          </div>
          <div>
            <dt>{t("humidity")}</dt>
            <dd>{Math.round(cur.humidity)}%</dd>
          </div>
          {today && (
            <div>
              <dt>{t("rainChance")}</dt>
              <dd>{Math.round(today.precipProb)}%</dd>
            </div>
          )}
          {aqi != null && (
            <div>
              <dt>AQI</dt>
              <dd style={{ color: aqiColor(aqi) }}>{Math.round(aqi)}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className={s.hours}>
        {hours.map((h) => (
          <div key={h.time} className={s.hour}>
            <span>{pad2(partsIn(h.time, c.tz).hour)}:00</span>
            <span className={s.hourGlyph}>
              <WeatherGlyph kind={iconFor(h.code)} night={!h.isDay} size={40} />
            </span>
            <b>{Math.round(h.temperature)}°</b>
            <i>{Math.round(h.precipProb)}%</i>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Now playing ---------- */

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${pad2(Math.floor(sec % 60))}`;

type MediaData = { kind: "mock"; info: MediaInfo | null } | { kind: "live"; active: MediaState | null };

function useMediaData(mock: MockScenario | null): WidgetState<MediaData> {
  const t = useT();
  const { media } = useLive();
  if (mock === "offline") return { status: "error", message: t("mediaProviderDown") };
  if (mock) return { status: "ready", data: { kind: "mock", info: mockMedia(mock) } };
  if (!media) return { status: "loading" };
  if (!media.sources.length && !media.active) return { status: "empty", message: t("dashboardNoMedia"), action: { label: "appSettings", app: "settings" } };
  return { status: "ready", data: { kind: "live", active: media.active } };
}

function MediaIdle() {
  const t = useT();
  return (
    <div className={s.mediaIdle}>
      <Music2 size={28} />
      <span>{t("mediaIdle")}</span>
    </div>
  );
}

function Progress({ m }: { m: MediaState }) {
  const pos = usePosition(m);
  if (m.durationSec == null || pos == null) return null;
  return (
    <div className={s.progressRow}>
      <span>{mmss(pos)}</span>
      <div className={s.progress}>
        <i style={{ width: `${(pos / m.durationSec) * 100}%` }} />
      </div>
      <span>{mmss(m.durationSec)}</span>
    </div>
  );
}

function LiveMedia({ m }: { m: MediaState }) {
  const t = useT();
  const { can } = useAuth();
  const { send, busy } = useMediaCommand();
  const accent = useArtAccent(m.artUrl) ?? ["#D7A9C1", "#7C5C9E"];
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const control = can("control");
  const c = m.capabilities;
  return (
    <div className={s.media} style={{ "--art-a": accent[0], "--art-b": accent[1] } as React.CSSProperties}>
      <div className={s.art}>{m.artUrl ? <img src={m.artUrl} alt="" /> : <Music2 size={40} />}</div>
      <div className={s.mediaInfo}>
        <span className={s.source}>{m.source}</span>
        <div className={s.track}>{m.title ?? "—"}</div>
        <div className={s.muted}>{[m.artist, m.album].filter(Boolean).join(" · ")}</div>
        <Progress m={m} />
        {control && (
          <div className={s.controls} onClick={stop} onPointerDown={stop}>
            <button disabled={!c.previous || busy} onClick={() => void send({ sourceId: m.id, action: "previous" })} aria-label={t("mediaPrev")}>
              <SkipBack size={22} />
            </button>
            <button className={s.play} disabled={busy || !(m.status === "playing" ? c.pause : c.play)} onClick={() => void send({ sourceId: m.id, action: "toggle" })} aria-label={t("mediaPlayPause")}>
              {m.status === "playing" ? <Pause size={24} /> : <Play size={24} />}
            </button>
            <button disabled={!c.next || busy} onClick={() => void send({ sourceId: m.id, action: "next" })} aria-label={t("mediaNext")}>
              <SkipForward size={22} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function MediaView({ data }: WidgetViewProps<MediaData>) {
  if (data.kind === "live") return data.active ? <LiveMedia m={data.active} /> : <MediaIdle />;
  return <MockMedia data={data.info} />;
}

function MockMedia({ data }: { data: MediaInfo | null }) {
  const t = useT();
  const [playing, setPlaying] = useState(data?.playing ?? false);
  if (!data) return <MediaIdle />;
  const pos = data.positionSec ?? 0;
  const dur = data.durationSec;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className={s.media} style={{ "--art-a": data.accent[0], "--art-b": data.accent[1] } as React.CSSProperties}>
      <div className={s.art}>
        <Music2 size={40} />
      </div>
      <div className={s.mediaInfo}>
        <span className={s.source}>{data.source}</span>
        <div className={s.track}>{data.title}</div>
        <div className={s.muted}>{[data.artist, data.album].filter(Boolean).join(" · ")}</div>
        {dur != null && (
          <div className={s.progressRow}>
            <span>{mmss(pos)}</span>
            <div className={s.progress}>
              <i style={{ width: `${(pos / dur) * 100}%` }} />
            </div>
            <span>{mmss(dur)}</span>
          </div>
        )}
        <div className={s.controls} onClick={stop} onPointerDown={stop}>
          <button disabled={!data.canSkip} aria-label={t("mediaPrev")}>
            <SkipBack size={22} />
          </button>
          <button className={s.play} onClick={() => setPlaying((p) => !p)} aria-label={t("mediaPlayPause")}>
            {playing ? <Pause size={24} /> : <Play size={24} />}
          </button>
          <button disabled={!data.canSkip} aria-label={t("mediaNext")}>
            <SkipForward size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Infrastructure ---------- */

const STATUS_KEY: Record<DeviceStatus, Key> = {
  online: "statusOnline",
  degraded: "statusDegraded",
  sleeping: "statusSleeping",
  offline: "statusOffline",
  unreachable: "statusUnreachable",
  unknown: "statusUnknown",
};
const KIND_ICON: Record<InfraDevice["kind"], LucideIcon> = { pi: Cpu, board: Gauge, server: Server, workstation: Monitor };

function useInfraData(mock: MockScenario | null): WidgetState<InfraDevice[]> {
  const t = useT();
  const now = useClockMinute().ms;
  const { infra } = useLive();
  if (mock === "offline") return { status: "error", message: t("integrationsDown") };
  if (mock) return { status: "ready", data: mockServers(now, mock) };
  if (!infra) return { status: "loading" };
  if (!infra.devices.length) return { status: "empty", message: t("dashboardNoServers"), action: { label: "appSettings", app: "settings" } };
  return { status: "ready", data: infra.devices };
}

function Meter({ label, Icon, value, className = "" }: { label: string; Icon: LucideIcon; value: number | null; className?: string }) {
  const level = value == null ? "" : value >= 90 ? s.hot : value >= 75 ? s.warm : "";
  return (
    <div className={`${s.meter} ${className}`}>
      <span className={s.meterLabel}>
        <Icon size={14} />
        {label}
      </span>
      <div className={s.bar}>{value != null && <i className={level} style={{ width: `${Math.min(100, value)}%` }} />}</div>
      <b>{value == null ? "—" : `${Math.round(value)}%`}</b>
    </div>
  );
}

function InfraView({ data }: WidgetViewProps<InfraDevice[]>) {
  const t = useT();
  const now = useClockMinute().ms;
  return (
    <div className={s.servers} style={{ "--n": Math.min(data.length, 4), "--n2": Math.min(data.length, 2) } as React.CSSProperties}>
      {data.map((d) => {
        const Icon = KIND_ICON[d.kind];
        const live = d.status === "online" || d.status === "degraded";
        const mins = minutesSince(d.lastSeen, now);
        return (
          <div key={d.id} className={s.server} data-status={d.status}>
            <div className={s.serverHead}>
              <Icon size={18} />
              <span className={s.serverName}>{d.name}</span>
              <span className={s.pill} title={t(STATUS_KEY[d.status])} aria-label={t(STATUS_KEY[d.status])}>
                <i />
                <span className={s.pillText}>{t(STATUS_KEY[d.status])}</span>
              </span>
            </div>
            <Meter label="CPU" Icon={Cpu} value={live ? d.cpu : null} />
            <Meter label="RAM" Icon={MemoryStick} value={live ? d.mem : null} />
            <Meter label="Disk" Icon={HardDrive} value={live ? d.disk : null} className={s.meterDisk} />
            <div className={s.serverFoot}>
              {!live && <span className={s.footStatus}>{d.wakingUntil && d.wakingUntil > now ? t("infraWaking") : t(STATUS_KEY[d.status])}</span>}
              {live && (
                <span>
                  <Thermometer size={14} />
                  {d.tempC != null ? `${Math.round(d.tempC)}°C` : "—"}
                </span>
              )}
              {live && d.load != null && (
                <span className={s.loadAvg}>
                  {t("load")} {d.load.toFixed(2)}
                </span>
              )}
              <span className={s.updated}>{mins == null ? t("noDataYet") : mins === 0 ? t("updatedNow") : t("updatedAgo", { n: mins })}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Home Assistant · smart home · energy ---------- */

interface HomeData {
  tiles: HomeTile[];
  /** Real entities (absent for mock data, which is not interactive). */
  live: boolean;
}

function useHomeData(mock: MockScenario | null): WidgetState<HomeData> {
  const t = useT();
  const c = useClockMinute();
  const labels = useTileLabels();
  const { ha } = useLive();
  const { energy } = useEnergy(!mock);
  if (mock === "offline") return { status: "error", message: t("integrationsDown") };
  if (mock) return { status: "ready", data: { tiles: mockHome(mock, c.lang), live: false } };
  if (!ha) return { status: "loading" };
  if (!ha.configured) return { status: "empty", message: t("dashboardNoHome"), action: { label: "appSettings", app: "settings" } };
  if (ha.error) return { status: "error", message: ha.error.startsWith("Home Assistant") ? ha.error : t("haUnreachable", { e: ha.error }) };
  const extra = energyTiles(energy, t, c.lang);
  if (!ha.entities.length && !extra.length) return { status: "empty", message: t("haNoDevices") };
  return { status: "ready", data: { tiles: [...extra, ...haTiles(ha.entities, labels)], live: true } };
}

/** Summary tiles from the energy service: measured power, today's energy, the month's estimated cost. */
function energyTiles(e: EnergyPayload | null, t: ReturnType<typeof useT>, lang: "vi" | "en"): HomeTile[] {
  if (!e?.configured) return [];
  const base = { active: false, unavailable: false, toggleable: false, icon: null };
  const out: HomeTile[] = [];
  if (e.powerW != null) out.push({ ...base, id: "energy:power", name: t("powerNow"), kind: "power", value: wattText(e.powerW), detail: t("measuredTag") });
  if (e.todayKwh != null) out.push({ ...base, id: "energy:today", name: t("energyToday"), kind: "energy", value: kwhText(e.todayKwh), detail: e.todayCost != null ? `~${moneyText(e.todayCost, e.currency, lang)} · ${t("estimatedTag")}` : undefined, estimated: e.todayCost != null });
  if (e.monthCost != null) out.push({ ...base, id: "energy:month", name: t("energyCostMonth"), kind: "energy", value: `~${moneyText(e.monthCost, e.currency, lang)}`, detail: kwhText(e.monthKwh), estimated: true });
  return out;
}

function HomeView({ data }: WidgetViewProps<HomeData>) {
  const t = useT();
  const { can } = useAuth();
  const { ha, run, stateOf } = useHaCommands();
  const control = data.live && can("control");
  return (
    <div className={s.tiles}>
      {data.tiles.map((tile) => {
        const Icon = tileIcon(tile.kind, tile.icon);
        const cmd = stateOf(tile.id);
        const entity = ha?.entities.find((e) => e.id === tile.id);
        const tappable = control && tile.toggleable && !!entity;
        const onTap = (e: React.MouseEvent) => {
          if (!tappable) return; // let the tap open the Smart Home app instead
          e.stopPropagation();
          if (cmd.kind !== "pending") void run(entity!, { entityId: tile.id, action: "toggle" });
        };
        return (
          <div
            key={tile.id}
            className={s.tile}
            data-active={tile.active}
            data-unavailable={tile.unavailable}
            data-kind={tile.kind}
            data-cmd={cmd.kind}
            data-tappable={tappable}
            role={tappable ? "button" : undefined}
            aria-label={tappable ? `${tile.name}: ${tile.value}` : undefined}
            aria-busy={cmd.kind === "pending" || undefined}
            onClick={onTap}
          >
            <Icon size={20} />
            <span className={s.tileName}>{tile.name}</span>
            <b className={s.tileValue}>{tile.value}</b>
            {cmd.kind === "idle" && tile.detail && <span className={tile.estimated ? s.estimated : s.tileDetail}>{tile.detail}</span>}
            {cmd.kind === "pending" && <span className={s.tileDetail}>{t("cmdPending")}</span>}
            {cmd.kind === "unconfirmed" && <span className={s.tileWarn}>{t("cmdUnconfirmed")}</span>}
            {cmd.kind === "failed" && <span className={s.tileWarn}>{t("cmdFailed", { e: cmd.error })}</span>}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Registry ---------- */

const ready = <T,>(data: T) => (): WidgetState<T> => ({ status: "ready", data });

export const WIDGETS: Record<WidgetType, WidgetDef<unknown>> = {
  clock: defineWidget({
    type: "clock",
    nameKey: "dashboardClock",
    Icon: Clock3,
    accent: "var(--md-warm)",
    sizes: [5, 6, 7, 8, 12],
    rowWeight: 1.45,
    minHeight: 300,
    app: "clock",
    options: ClockOptions,
    useData: ready(null),
    View: ClockView,
  }),
  weather: defineWidget({
    type: "weather",
    nameKey: "dashboardWeather",
    Icon: CloudSun,
    accent: "var(--md-primary)",
    sizes: [4, 5, 6, 12],
    rowWeight: 1.45,
    minHeight: 320,
    app: "weather",
    options: z.object({}),
    useData: useWeatherData,
    View: WeatherView,
  }),
  "now-playing": defineWidget({
    type: "now-playing",
    nameKey: "dashboardMedia",
    Icon: Music2,
    accent: "var(--md-media)",
    sizes: [4, 5, 6, 12],
    rowWeight: 1,
    minHeight: 220,
    app: "media",
    options: z.object({ source: z.enum(["auto", "android-companion", "home-assistant", "browser", "mock"]).default("auto") }),
    useData: useMediaData,
    View: MediaView,
  }),
  infrastructure: defineWidget({
    type: "infrastructure",
    nameKey: "dashboardInfrastructure",
    Icon: Server,
    accent: "var(--md-healthy)",
    sizes: [6, 7, 8, 12],
    rowWeight: 1,
    minHeight: 260,
    app: "infra",
    options: z.object({}),
    useData: useInfraData,
    View: InfraView,
  }),
  "home-assistant": defineWidget({
    type: "home-assistant",
    nameKey: "dashboardHome",
    Icon: House,
    accent: "var(--md-warm)",
    sizes: [6, 12],
    rowWeight: 0.78,
    minHeight: 220,
    app: "home",
    options: z.object({}),
    useData: useHomeData,
    View: HomeView,
  }),
};
