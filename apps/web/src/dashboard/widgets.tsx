import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode, type SyntheticEvent } from "react";
import type { CalendarEvent, EnergyPayload, HaPurifier, MediaState, WeatherPayload, WidgetType } from "@chrono-desk/shared";
import { z } from "zod";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Clock3,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudMoonRain,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudSunRain,
  House,
  Lock,
  Moon,
  Music2,
  Pause,
  PartyPopper,
  Play,
  Server,
  SkipBack,
  SkipForward,
  Sun,
  Thermometer,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { AppId } from "../apps/registry";
import { CompactAnalog, CompactDigital, CompactNixie } from "./compactFaces";
import { PairFlip } from "./PairFlip";
import { useClockMinute } from "../faces/useClock";
import { pad2 } from "../core/format";
import { mixIndex } from "../core/palette";
import type { FaceId } from "../settings/device";
import { lunarInfo } from "../core/lunarText";
import { addDays, type YMD } from "../core/calendarPlan";
import { nextHoliday, upcoming, whenOf, ymdKey } from "../core/events";
import { clockText, whenText } from "../core/eventText";
import { gmtOffset, partsIn, zoneLabel } from "../core/time";
import { aqiColor, describeWeather, iconFor, type IconKind } from "../core/wmo";
import { localeOf, useT, type Key } from "../i18n";
import { useDevice } from "../settings/device";
import { useEffective } from "../settings/effective";
import { useWeather } from "../settings/useWeather";
import { useCalendarEvents } from "../settings/useCalendar";
import { useEnergy } from "../settings/useEnergy";
import { useArtAccent, useMediaCommand, usePosition } from "../settings/useMedia";
import { bytesText, durationText, kwhText, moneyText, rateText, wattText } from "../core/units";
import { mockEvents, mockHome, mockMedia, mockPurifier, mockServers, mockWeather, type MediaInfo } from "./mock";
import { haTiles, minutesSince, type DeviceStatus, type HomeTile, type InfraDevice, type MockScenario, type WidgetState } from "./model";
import { useTileLabels } from "./labels";
import { tileIcon } from "../ui/haIcons";
import { useAuth } from "../settings/auth";
import { BatteryBadge } from "../ui/BatteryBadge";
import { useShared } from "../settings/shared";
import { calendarColor } from "../core/calendarLayout";
import { useLive } from "../settings/live";
import { useHaCommands } from "../settings/useHaCommands";
import { HomeTiles, isHomeTile } from "./HomeTiles";
import { MediaPlayerSheet, SeekBar } from "./MediaControls";
import { EnergyBadge, EnergyOptions, EnergyView, useEnergyData } from "./EnergyWidget";
import s from "./widgets.module.css";

export interface WidgetViewProps<T> {
  data: T;
  mock: MockScenario | null;
  /** This instance's options from the layout (validate with the widget's `options` schema). */
  options?: Record<string, unknown>;
  /** Open an expanded application. */
  onOpen?: (app: AppId) => void;
}

/** Everything the dashboard needs to know about a widget type. */
export interface WidgetDef<T> {
  type: WidgetType;
  nameKey: Key;
  Icon: LucideIcon;
  /** Show the icon next to the card title (the design keeps most titles text-only). */
  titleIcon?: boolean;
  /** Accent colour used for the card label. */
  accent: string;
  /** Column spans (of 12) the widget is designed for. */
  sizes: readonly number[];
  /** Relative row height in the landscape grid, and fixed height (px) when stacked on narrow screens. */
  rowWeight: number;
  /** Smallest row height (px) in the landscape grid, so a short viewport cannot squash the card. */
  rowMin: number;
  minHeight: number;
  /** Expanded application opened by tapping the card. */
  app?: AppId;
  /** Per-instance options (validated; persisted with the layout in a later milestone). */
  options: z.ZodTypeAny;
  /** Data provider hook. Must call the same hooks on every render. */
  useData: (mock: MockScenario | null) => WidgetState<T>;
  View: ComponentType<WidgetViewProps<T>>;
  /** Card title from the data (replaces the widget name once data is ready). */
  Title?: ComponentType<WidgetViewProps<T>>;
  /** Compact status shown at the right of the card header once data is ready. */
  Badge?: ComponentType<WidgetViewProps<T>>;
  /** Popup opened by tapping the card (instead of opening the app); it can still open the app itself. */
  Popup?: ComponentType<WidgetViewProps<T> & { onClose: () => void }>;
}

const defineWidget = <T,>(d: WidgetDef<T>) => d as unknown as WidgetDef<unknown>;

/* ---------- Clock & calendar ---------- */

/** "MONDAY, NOVEMBER 30" in the display language and time zone. */
/** The date as a small calendar page (month strip and day number) beside the weekday and month. */
function ClockTitle({ onOpen }: WidgetViewProps<null>) {
  const c = useClockMinute();
  const loc = localeOf(c.lang);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(loc, { ...o, timeZone: c.tz }).format(c.ms);
  const weekday = f({ weekday: "long" });
  return (
    <span
      className={s.date}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onOpen?.("calendar");
      }}
    >
      <span className={s.datePage} aria-hidden>
        <i>{c.lang === "vi" ? `TH${f({ month: "numeric" })}` : f({ month: "short" })}</i>
        <b>{f({ day: "numeric" })}</b>
      </span>
      <span className={s.dateText}>
        <b>{weekday.charAt(0).toLocaleUpperCase(loc) + weekday.slice(1)}</b>
        <span>{f({ month: "long", year: "numeric" })}</span>
      </span>
    </span>
  );
}

/** The next calendar event, or else the next holiday: something useful even without Home Assistant. */
/** "in 25 min" / "in 2 h 10 min" for an event starting within 3 hours, else null. */
function soonText(start: number, now: number, t: ReturnType<typeof useT>): string | null {
  const mins = Math.ceil((start - now) / 60_000);
  if (mins <= 0 || mins > 180) return null;
  return mins < 60 ? t("inMinutes", { n: mins }) : mins % 60 ? t("inHoursMinutes", { h: Math.floor(mins / 60), m: mins % 60 }) : t("inHours", { n: mins / 60 });
}

/**
 * Soonest first by day; within the same day a timed event comes before an all-day one (a meeting later today matters
 * more than an all-day item already running), but never before an earlier day.
 */
export function nextFirst(events: CalendarEvent[], now: number, tz: string): CalendarEvent[] {
  const day = (e: CalendarEvent) => {
    const w = whenOf(e, now, tz);
    return w.kind === "now" ? 0 : w.offset;
  };
  return [...events].sort((a, b) => day(a) - day(b) || Number(a.allDay) - Number(b.allDay));
}

/** The next appointment (or holiday) as a small card in the clock card's header; tapping it opens the calendar. */
function NextUp({ mock, onOpen }: WidgetViewProps<null>) {
  const c = useClockMinute();
  const eff = useEffective();
  const t = useT();
  const order = useShared().config.calendar.entities;
  const date: YMD = {
    year: c.parts.year,
    month: c.parts.month,
    day: c.parts.day,
  };
  const key = ymdKey(date);
  // Look 60 days ahead, so an appointment weeks away is shown instead of a later holiday.
  const range = useMemo(() => ({ from: date, to: addDays(date, 60) }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const { payload } = useCalendarEvents(range.from, range.to, "upcoming", !mock);
  const holiday = useMemo(() => nextHoliday(date, 45), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const events = mock ? mockEvents(c.ms, mock, c.lang) : (payload?.events ?? []);
  const [next, ...later] = nextFirst(upcoming(events, c.ms, c.tz, 12), c.ms, c.tz);
  const open = (e: SyntheticEvent) => {
    e.stopPropagation();
    onOpen?.("calendar");
  };
  if (next) {
    const when = whenOf(next, c.ms, c.tz);
    const soon = when.kind === "day" && when.time != null ? soonText(when.time, c.ms, t) : null;
    const label = soon && when.kind === "day" && when.time != null ? `${soon} · ${clockText(when.time, c.tz, c.format)}` : whenText(when, c.tz, c.format, t);
    const moreToday = later.filter((e) => {
      const w = whenOf(e, c.ms, c.tz);
      return w.kind === "now" || w.offset === 0;
    }).length;
    return (
      <button className={s.nextCard} data-now={when.kind === "now"} data-soon={!!soon} style={{ "--c": calendarColor(next.calendarId, order) } as CSSProperties} onClick={open} aria-label={`${t("appCalendar")}: ${next.title}, ${label}`}>
        <i className={s.nextBar} />
        <span className={s.nextBody}>
          <span className={s.nextWhen}>{label}</span>
          <b className={s.nextTitle}>{next.title}</b>
        </span>
        {moreToday > 0 && <em className={s.nextMore}>{t("calMore", { n: moreToday })}</em>}
      </button>
    );
  }
  if (!holiday || !eff.showHolidays) return null;
  const name = holiday.holiday ? (c.lang === "vi" ? holiday.holiday.vi : holiday.holiday.en) : t("tetName");
  return (
    <button className={s.nextCard} style={{ "--c": "var(--md-warm)" } as CSSProperties} onClick={open}>
      <PartyPopper size={20} className={s.nextIcon} />
      <span className={s.nextBody}>
        <span className={s.nextWhen}>{t("holidayInDays", { n: holiday.inDays })}</span>
        <b className={s.nextTitle}>{name}</b>
      </span>
    </button>
  );
}

const ClockOptions = z.object({
  face: z.enum(["flip", "digital", "analog", "nixie", "mix"]).default("flip"),
  seconds: z.boolean().default(false),
});
type CompactFace = "flip" | "digital" | "analog" | "nixie";
/** Clock-screen faces mapped to the dashboard's compact faces (for "mix"). */
const COMPACT_OF: Partial<Record<FaceId, CompactFace>> = {
  flip: "flip",
  digital: "digital",
  sevenSeg: "digital",
  weatherBackdrop: "digital",
  analog: "analog",
  nixie: "nixie",
  board: "flip",
  words: "digital",
  scenic: "digital",
};
/** "mix" takes turns through the clock screen's mix faces, at its rotation period. */
export function compactMix(mixFaces: readonly FaceId[], mixMinutes: number, epochMinute: number): CompactFace {
  const list = [...new Set(mixFaces.map((f) => COMPACT_OF[f]).filter((f): f is CompactFace => !!f))];
  const faces = list.length ? list : (["flip", "digital", "analog", "nixie"] as CompactFace[]);
  return faces[mixIndex(epochMinute, mixMinutes, faces.length)]!;
}

function ClockView({ options }: WidgetViewProps<null>) {
  const opts = ClockOptions.catch({ face: "flip", seconds: false }).parse(options ?? {});
  const seconds = opts.seconds;
  const c = useClockMinute();
  const dev = useDevice();
  const eff = useEffective();
  const t = useT();
  const date = { year: c.parts.year, month: c.parts.month, day: c.parts.day };
  const face = opts.face === "mix" ? compactMix(dev.mixFaces, dev.mixMinutes, Math.floor(c.ms / 60_000)) : opts.face;
  const lunar = eff.showLunar ? lunarInfo(date, c.lang, t) : null;
  const meridiem = c.format === "12" ? (c.parts.hour < 12 ? "AM" : "PM") : null;
  return (
    <div className={s.clock}>
      <div className={s.clockStage} data-face={face}>
        {face === "flip" && <PairFlip hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} seconds={seconds} />}
        {face === "digital" && <CompactDigital hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} seconds={seconds} />}
        {face === "analog" && <CompactAnalog hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} />}
        {face === "nixie" && <CompactNixie hour={c.parts.hour} minute={c.parts.minute} format={c.format} palette={c.palette} seconds={seconds} />}
      </div>
      <div className={s.clockFoot}>
        <span className={s.zone}>{zoneLabel(c.tz)}</span>
        {lunar && (
          <span className={s.lunar}>
            {lunar.primary}
            {eff.showHolidays && lunar.extras[0] ? ` · ${lunar.extras[0]}` : ""}
          </span>
        )}
        <span className={s.offset}>
          {meridiem && <b>{meridiem}</b>}
          {gmtOffset(c.tz, c.ms)}
        </span>
      </div>
    </div>
  );
}

/* ---------- Weather ---------- */

const DAY_ICON: Record<IconKind, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  showers: CloudSunRain,
  snow: CloudSnow,
  thunder: CloudLightning,
};
const NIGHT_ICON: Partial<Record<IconKind, LucideIcon>> = {
  clear: Moon,
  partly: CloudMoon,
  showers: CloudMoonRain,
};

/** Thin outline weather icon, as in the dashboard design. */
export function WeatherIcon({ code, day, size, className }: { code: number; day: boolean; size: number; className?: string }) {
  const kind = iconFor(code);
  const Icon = (!day && NIGHT_ICON[kind]) || DAY_ICON[kind];
  return <Icon size={size} strokeWidth={1.6} className={className} data-kind={kind} />;
}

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
  return {
    status: "ready",
    data: weather,
    stale: stale || offline,
    updatedAt: weather.fetchedAt,
  };
}

/** Card colour family for the current sky. */
export function skyOf(code: number, day: boolean): string {
  const k = iconFor(code);
  if (k === "clear") return day ? "clear-day" : "night";
  if (k === "partly") return day ? "partly-day" : "night";
  if (k === "cloudy" || k === "fog") return "cloudy";
  if (k === "thunder") return "storm";
  if (k === "snow") return "snow";
  return "rain";
}

function WeatherTitle({ data }: WidgetViewProps<WeatherPayload>) {
  return <>{data.place.name}</>;
}

function WeatherView({ data }: WidgetViewProps<WeatherPayload>) {
  const c = useClockMinute();
  const t = useT();
  const cur = data.current;
  const today = data.daily[0];
  // Every other hour from the next full hour: 15:00, 17:00, 19:00 …
  const hours = data.hourly.filter((h) => h.time > c.ms).filter((_, i) => i % 2 === 0).slice(0, 5);
  const aqi = data.air?.usAqi ?? null;
  return (
    <div className={s.weather} data-sky={skyOf(cur.code, cur.isDay)}>
      <div className={s.weatherNow}>
        <div className={s.tempLine}>
          <span className={s.temp}>{Math.round(cur.temperature)}°</span>
          <WeatherIcon code={cur.code} day={cur.isDay} size={72} className={s.nowIcon} />
        </div>
        <div className={s.cond}>{describeWeather(cur.code, c.lang)}</div>
        {today && (
          <div className={s.hiLo}>
            {t("highLow", {
              h: Math.round(today.max),
              l: Math.round(today.min),
            })}
          </div>
        )}
        <div className={s.facts}>
          <span>
            {t("feelsLike")} {Math.round(cur.apparent)}°
          </span>
          <span>
            {t("humidity")} {Math.round(cur.humidity)}%
          </span>
          {today && (
            <span>
              {t("rainChance")} {Math.round(today.precipProb)}%
            </span>
          )}
          {aqi != null && (
            <span>
              AQI <b style={{ color: aqiColor(aqi) }}>{Math.round(aqi)}</b>
            </span>
          )}
        </div>
      </div>
      {hours.length > 0 && (
        <div className={s.hours}>
          {hours.map((h) => (
            <div key={h.time} className={s.hour}>
              <span>{pad2(partsIn(h.time, c.tz).hour)}:00</span>
              <WeatherIcon code={h.code} day={h.isDay} size={30} />
              <b>{Math.round(h.temperature)}°</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Now playing ---------- */


type MediaData = { kind: "mock"; info: MediaInfo | null } | { kind: "live"; active: MediaState | null };

function useMediaData(mock: MockScenario | null): WidgetState<MediaData> {
  const t = useT();
  const { media } = useLive();
  if (mock === "offline") return { status: "error", message: t("mediaProviderDown") };
  if (mock) return { status: "ready", data: { kind: "mock", info: mockMedia(mock) } };
  if (!media) return { status: "loading" };
  if (!media.sources.length && !media.active)
    return {
      status: "empty",
      message: t("dashboardNoMedia"),
      action: { label: "appSettings", app: "settings" },
    };
  return { status: "ready", data: { kind: "live", active: media.active } };
}

/** Equalizer bars: moving while something plays, resting otherwise. */
function MediaBadge({ data }: WidgetViewProps<MediaData>) {
  const playing = data.kind === "live" ? data.active?.status === "playing" : !!data.info?.playing;
  return (
    <span className={s.eq} data-playing={playing} aria-hidden>
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

function MediaIdle() {
  const t = useT();
  return (
    <div className={s.mediaIdle}>
      <Music2 size={30} />
      <span>{t("mediaIdle")}</span>
    </div>
  );
}

/** A playing source and its commands, the same for the card and the popup player. */
export interface Track {
  tr: TrackView;
  control: boolean;
  busy: boolean;
  onCmd: (a: MediaAction) => void;
  onSeek: (sec: number) => void;
  onVolume: (v: number) => void | Promise<void>;
}

/** The artwork URL to show: the previous one stays until the next has loaded (no blank frame in between). */
function useLoadedSrc(url: string | null): string | null {
  const [shown, setShown] = useState(url);
  useEffect(() => {
    if (!url) return setShown(null);
    let stop = false;
    const img = new Image();
    img.onload = img.onerror = () => !stop && setShown(url);
    img.src = url;
    return () => {
      stop = true;
    };
  }, [url]);
  return shown;
}

/** Play/pause shows the new state at once; the player's own state takes over when it confirms (or after 5 s). */
function useOptimisticPlaying(actual: boolean, trackKey: string) {
  const [want, setWant] = useState<{
    v: boolean;
    at: number;
    key: string;
  } | null>(null);
  useEffect(() => {
    if (!want) return;
    if (want.v === actual || want.key !== trackKey) return setWant(null);
    const t = setTimeout(() => setWant(null), Math.max(0, 5000 - (Date.now() - want.at)));
    return () => clearTimeout(t);
  }, [want, actual, trackKey]);
  return [want ? want.v : actual, (v: boolean) => setWant({ v, at: Date.now(), key: trackKey })] as const;
}

function LiveTrack({ m, children }: { m: MediaState; children: (t: Track) => ReactNode }) {
  const { can } = useAuth();
  const { send, busy } = useMediaCommand();
  const accent = useArtAccent(m.artUrl) ?? (["#b4a0ff", "#5b4bc4"] as const);
  const art = useLoadedSrc(m.artUrl);
  const pos = usePosition(m);
  const c = m.capabilities;
  const [playing, setPlaying] = useOptimisticPlaying(m.status === "playing", `${m.id}:${m.title}`);
  // Taps while a command is on its way are ignored rather than greying out the buttons (that dimming read as the
  // whole card flashing).
  const busyRef = useRef(false);
  busyRef.current = busy;
  const cmd = (body: Parameters<typeof send>[0]) => {
    if (busyRef.current) return;
    busyRef.current = true;
    void send(body);
  };
  const tr: TrackView = {
    title: m.title ?? "—",
    subtitle: [m.artist, m.album].filter(Boolean).join(" · "),
    source: m.source,
    art,
    accent,
    pos: m.durationSec != null ? pos : null,
    dur: m.durationSec,
    playing,
    volume: m.volume ?? null,
    can: {
      previous: c.previous,
      next: c.next,
      toggle: playing ? c.pause : c.play,
      seek: c.seek,
      volume: c.volume,
    },
  };
  return (
    <>
      {children({
        tr,
        control: can("control"),
        busy: false,
        onCmd: (action) => {
          if (action === "toggle" && !busyRef.current) setPlaying(!playing);
          cmd({ sourceId: m.id, action });
        },
        onSeek: (value) => void send({ sourceId: m.id, action: "seek", value }),
        onVolume: (value) => send({ sourceId: m.id, action: "volume", value }),
      })}
    </>
  );
}

function MockTrack({ info, children }: { info: MediaInfo; children: (t: Track) => ReactNode }) {
  const [playing, setPlaying] = useState(info.playing);
  const [pos, setPos] = useState(info.positionSec ?? 0);
  const [volume, setVolume] = useState(0.4);
  const tr: TrackView = {
    title: info.title,
    subtitle: [info.artist, info.album].filter(Boolean).join(" · "),
    source: info.source,
    art: null,
    accent: info.accent,
    pos,
    dur: info.durationSec,
    playing,
    volume,
    can: {
      previous: info.canSkip,
      next: info.canSkip,
      toggle: true,
      seek: true,
      volume: true,
    },
  };
  return (
    <>
      {children({
        tr,
        control: true,
        busy: false,
        onCmd: (a) => a === "toggle" && setPlaying((p) => !p),
        onSeek: setPos,
        onVolume: setVolume,
      })}
    </>
  );
}

/** Calls `children` with the current track (live or sample), or shows the idle state. */
export function WithTrack({ data, children }: { data: MediaData; children: (t: Track) => ReactNode }) {
  const active = useHeld(data.kind === "live" ? data.active : null, 4000);
  if (data.kind === "live") return active ? <LiveTrack m={active}>{children}</LiveTrack> : <MediaIdle />;
  return data.info ? <MockTrack info={data.info}>{children}</MockTrack> : <MediaIdle />;
}

/** Keeps the last value for `ms` after it turns null: a player that drops out for a moment while it switches
 * tracks or pauses does not blink the card to "nothing playing". */
function useHeld<T>(value: T | null, ms: number): T | null {
  const [held, setHeld] = useState(value);
  useEffect(() => {
    if (value) return setHeld(value);
    const t = setTimeout(() => setHeld(null), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return value ?? held;
}

type MediaAction = "previous" | "toggle" | "next";

export interface TrackView {
  title: string;
  subtitle: string;
  source: string;
  art: string | null;
  accent: readonly [string, string];
  pos: number | null;
  dur: number | null;
  playing: boolean;
  volume: number | null;
  can: Record<MediaAction | "seek" | "volume", boolean>;
}

/** The card: artwork as tall as the card, track details, progress and transport controls. */
function MediaCard({ tr, control, busy, onCmd, onSeek }: Track) {
  const t = useT();
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  return (
    <div className={s.media} style={{ "--art-a": tr.accent[0], "--art-b": tr.accent[1] } as CSSProperties}>
      <div className={s.art}>{tr.art ? <img src={tr.art} alt="" /> : <Music2 size={40} />}</div>
      <div className={s.mediaMain}>
        <div className={s.mediaInfo}>
          <div className={s.track} title={tr.title}>
            {tr.title}
          </div>
          {tr.subtitle && <div className={s.artist}>{tr.subtitle}</div>}
          <div className={s.source}>{tr.source}</div>
        </div>
        {tr.pos != null && tr.dur ? <SeekBar pos={tr.pos} dur={tr.dur} playing={tr.playing} onSeek={control && tr.can.seek ? onSeek : null} /> : null}
        {control && (
          // Only the buttons themselves keep taps from opening the player; the rest of the card opens it.
          <div className={s.controls}>
            <button disabled={!tr.can.previous || busy} onClick={(e) => (stop(e), onCmd("previous"))} onPointerDown={stop} aria-label={t("mediaPrev")}>
              <SkipBack size={26} strokeWidth={1.8} />
            </button>
            <button className={s.play} disabled={!tr.can.toggle || busy} onClick={(e) => (stop(e), onCmd("toggle"))} onPointerDown={stop} aria-label={t("mediaPlayPause")}>
              {tr.playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
            </button>
            <button disabled={!tr.can.next || busy} onClick={(e) => (stop(e), onCmd("next"))} onPointerDown={stop} aria-label={t("mediaNext")}>
              <SkipForward size={26} strokeWidth={1.8} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function MediaView({ data }: WidgetViewProps<MediaData>) {
  return <WithTrack data={data}>{(track) => <MediaCard {...track} />}</WithTrack>;
}

function MediaPopupView({ data, onClose, onOpen }: WidgetViewProps<MediaData> & { onClose: () => void }) {
  return <WithTrack data={data}>{(track) => <MediaPlayerSheet {...track} onClose={onClose} onOpenApp={onOpen && (() => (onClose(), onOpen("media")))} />}</WithTrack>;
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
const isLive = (d: InfraDevice) => d.status === "online" || d.status === "degraded";

function useInfraData(mock: MockScenario | null): WidgetState<InfraDevice[]> {
  const t = useT();
  const now = useClockMinute().ms;
  const { infra } = useLive();
  if (mock === "offline") return { status: "error", message: t("integrationsDown") };
  if (mock) return { status: "ready", data: mockServers(now, mock) };
  if (!infra) return { status: "loading" };
  if (!infra.devices.length)
    return {
      status: "empty",
      message: t("dashboardNoServers"),
      action: { label: "appSettings", app: "settings" },
    };
  return { status: "ready", data: infra.devices };
}

function InfraBadge({ data }: WidgetViewProps<InfraDevice[]>) {
  const t = useT();
  const n = data.filter(isLive).length;
  return (
    <span className={s.badgeOk} data-none={n === 0}>
      {t("nOnline", { n })}
    </span>
  );
}

function Metric({ label, value, className = "" }: { label: string; value: number | null; className?: string }) {
  const level = value == null ? "" : value >= 90 ? s.hot : value >= 75 ? s.warm : "";
  return (
    <div className={`${s.metric} ${className}`}>
      <span>
        {value == null ? "—" : `${Math.round(value)}%`} {label}
      </span>
      <div className={s.mini}>{value != null && <i className={level} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />}</div>
    </div>
  );
}

const heatOf = (c: number | null) => (c == null ? undefined : c >= 70 ? "hot" : c >= 58 ? "warm" : "ok");

/** One or two machines: one tile each with every reading (CPU, RAM, disk, temperature, network, uptime, load). */
function InfraTiles({ data }: { data: InfraDevice[] }) {
  const t = useT();
  const now = useClockMinute().ms;
  return (
    <div className={s.infraTiles} data-n={data.length}>
      {data.map((d) => {
        const live = isLive(d);
        const metrics = live && (d.cpu != null || d.mem != null || d.disk != null || d.tempC != null);
        const mins = minutesSince(d.lastSeen, now);
        const seen = mins == null ? t("noDataYet") : mins === 0 ? t("updatedNow") : t("updatedAgo", { n: mins });
        return (
          <div key={d.id} className={s.infraTile} data-status={d.status} title={t(STATUS_KEY[d.status])}>
            <div className={s.itInner}>
              <div className={s.itHead}>
                <i className={s.itDot} />
                <div className={s.itName}>
                  <b>{d.name}</b>
                  <span>{d.note ?? seen}</span>
                </div>
                {d.battery && <BatteryBadge battery={d.battery} className={s.itBattery} />}
              </div>
              {metrics && d.tempC != null && (
                <span className={s.itTemp} data-heat={heatOf(d.tempC)}>
                  <Thermometer size={18} strokeWidth={2} />
                  {Math.round(d.tempC)}°
                </span>
              )}
              {metrics ? (
                <>
                  <div className={s.itBars}>
                    {(
                      [
                        [t("cpuShort"), d.cpu, null],
                        [t("ramShort"), d.mem, d.bytes?.mem],
                        ...(d.bytes?.swap ? ([[t("swap"), d.swap, d.bytes.swap]] as const) : []),
                        [t("diskShort"), d.disk, d.bytes?.disk],
                      ] as const
                    ).map(([label, v, b]) => (
                      <div key={label} className={s.itBar}>
                        <span>{label}</span>
                        <div className={s.mini}>{v != null && <i className={v >= 90 ? s.hot : v >= 75 ? s.warm : ""} style={{ width: `${Math.max(2, Math.min(100, v))}%` }} />}</div>
                        <b>
                          {b && <em className={s.itBytes}>{bytesText(b)}</em>}
                          {v == null ? "—" : `${Math.round(v)}%`}
                        </b>
                      </div>
                    ))}
                  </div>
                  <div className={s.itFoot}>
                    <span>
                      <ArrowDown size={16} strokeWidth={2.2} />
                      {rateText(d.netRxBps)}
                    </span>
                    <span>
                      <ArrowUp size={16} strokeWidth={2.2} />
                      {rateText(d.netTxBps)}
                    </span>
                    {d.uptimeSec != null && <span>{t("uptimeShort", { v: durationText(d.uptimeSec) })}</span>}
                    {d.load != null && (
                      <span>
                        {t("load")} {d.load.toFixed(2)}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className={s.itStatus}>{d.wakingUntil && d.wakingUntil > now ? t("infraWaking") : t(STATUS_KEY[d.status])}</div>
              )}
              {d.status === "degraded" && d.reason && <div className={s.itWarn}>{d.reason}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Three or more machines: one full-width row each, every reading in its own column. */
function InfraTable({ data }: { data: InfraDevice[] }) {
  const t = useT();
  const now = useClockMinute().ms;
  return (
    <div className={s.itTable}>
      {data.map((d) => {
        const live = isLive(d);
        const metrics = live && (d.cpu != null || d.mem != null || d.disk != null || d.tempC != null);
        const mins = minutesSince(d.lastSeen, now);
        const sub = d.note ?? (mins == null ? t("noDataYet") : mins === 0 ? t("updatedNow") : t("updatedAgo", { n: mins }));
        return (
          <div key={d.id} className={`${s.infraTile} ${s.itRow}`} data-status={d.status} title={t(STATUS_KEY[d.status])}>
            <div className={s.itHead}>
              <i className={s.itDot} />
              <div className={s.itName}>
                <b>{d.name}</b>
                <span>{sub}</span>
              </div>
              {d.battery && <BatteryBadge battery={d.battery} size={16} className={s.itBattery} />}
            </div>
            {metrics ? (
              <>
                {(
                  [
                    [t("cpuShort"), d.cpu, null],
                    [t("ramShort"), d.mem, d.bytes?.mem],
                    [t("diskShort"), d.disk, d.bytes?.disk],
                  ] as const
                ).map(([label, v, b]) => (
                  <div key={label} className={`${s.itBar} ${s.itCell}`} title={bytesText(b) ?? undefined}>
                    <span>{label}</span>
                    <b>{v == null ? "—" : `${Math.round(v)}%`}</b>
                    <div className={s.mini}>{v != null && <i className={v >= 90 ? s.hot : v >= 75 ? s.warm : ""} style={{ width: `${Math.max(2, Math.min(100, v))}%` }} />}</div>
                  </div>
                ))}
                <span className={s.itTemp} data-heat={heatOf(d.tempC)}>
                  <Thermometer size={16} strokeWidth={2} />
                  {d.tempC != null ? `${Math.round(d.tempC)}°` : "—"}
                </span>
                <span className={s.itNet}>
                  <span>
                    <ArrowDown size={14} strokeWidth={2.2} />
                    {rateText(d.netRxBps)}
                  </span>
                  <span>
                    <ArrowUp size={14} strokeWidth={2.2} />
                    {rateText(d.netTxBps)}
                  </span>
                </span>
                <span className={s.itUp}>{d.uptimeSec != null ? durationText(d.uptimeSec) : ""}</span>
              </>
            ) : (
              <span className={s.itRowStatus}>{d.wakingUntil && d.wakingUntil > now ? t("infraWaking") : t(STATUS_KEY[d.status])}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function InfraView({ data }: WidgetViewProps<InfraDevice[]>) {
  return data.length <= 2 ? <InfraTiles data={data} /> : <InfraTable data={data} />;
}

/* ---------- Home Assistant · smart home · energy ---------- */

interface HomeData {
  tiles: HomeTile[];
  purifier?: HaPurifier | null;
  /** Real entities (absent for mock data, which is not interactive). */
  live: boolean;
}

function useHomeData(mock: MockScenario | null): WidgetState<HomeData> {
  const t = useT();
  const c = useClockMinute();
  const labels = useTileLabels();
  const { ha } = useHaCommands(); // includes pending wishes, so tiles switch instantly
  if (mock === "offline") return { status: "error", message: t("integrationsDown") };
  if (mock)
    return {
      status: "ready",
      data: {
        tiles: mockHome(mock, c.lang).filter(isHomeTile),
        live: false,
        purifier: mockPurifier(mock),
      },
    };
  if (!ha) return { status: "loading" };
  if (!ha.configured)
    return {
      status: "empty",
      message: t("dashboardNoHome"),
      action: { label: "appSettings", app: "settings" },
    };
  if (ha.error)
    return {
      status: "error",
      message: ha.error.startsWith("Home Assistant") ? ha.error : t("haUnreachable", { e: ha.error }),
    };
  const tiles = haTiles(ha.entities, labels).filter(isHomeTile);
  if (!tiles.length && !ha.purifier) return { status: "empty", message: t("haNoDevices") };
  return {
    status: "ready",
    data: { tiles, live: true, purifier: ha.purifier },
  };
}

function HomeBadge({ data }: WidgetViewProps<HomeData>) {
  const t = useT();
  const { streaming } = useLive();
  const { can } = useAuth();
  if (data.live && !can("control"))
    return (
      <span className={s.badgeWarn}>
        <Lock size={16} />
        {t("viewOnly")}
      </span>
    );
  const live = !data.live || streaming;
  return (
    <span className={s.badgeOk} data-none={!live}>
      {live ? t("haConnected") : t("haPolling")}
    </span>
  );
}

function HomeView({ data, onOpen }: WidgetViewProps<HomeData>) {
  return <HomeTiles tiles={data.tiles} live={data.live} purifier={data.purifier} variant="card" onSettings={onOpen && (() => onOpen("settings"))} />;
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
    rowWeight: 1.6,
    rowMin: 220,
    minHeight: 300,
    app: "clock",
    options: ClockOptions,
    useData: ready(null),
    View: ClockView,
    Title: ClockTitle,
    Badge: NextUp,
  }),
  weather: defineWidget({
    type: "weather",
    nameKey: "dashboardWeather",
    Icon: CloudSun,
    accent: "var(--md-primary)",
    sizes: [3, 4, 5, 6, 12],
    rowWeight: 1.45,
    rowMin: 220,
    minHeight: 320,
    app: "weather",
    options: z.object({}),
    useData: useWeatherData,
    View: WeatherView,
    Title: WeatherTitle,
  }),
  "now-playing": defineWidget({
    type: "now-playing",
    nameKey: "dashboardMedia",
    Icon: Music2,
    accent: "var(--md-media)",
    sizes: [4, 5, 6, 12],
    rowWeight: 1.2,
    rowMin: 230,
    minHeight: 300,
    app: "media",
    options: z.object({
      source: z.enum(["auto", "android-companion", "home-assistant", "browser", "mock"]).default("auto"),
    }),
    useData: useMediaData,
    View: MediaView,
    Badge: MediaBadge,
    Popup: MediaPopupView,
  }),
  infrastructure: defineWidget({
    type: "infrastructure",
    nameKey: "dashboardInfrastructure",
    Icon: Server,
    accent: "var(--md-healthy)",
    sizes: [4, 6, 7, 8, 12],
    rowWeight: 1.2,
    rowMin: 230,
    minHeight: 280,
    app: "infra",
    options: z.object({}),
    useData: useInfraData,
    View: InfraView,
    Badge: InfraBadge,
  }),
  "home-assistant": defineWidget({
    type: "home-assistant",
    nameKey: "dashboardHome",
    Icon: House,
    titleIcon: true,
    accent: "var(--md-primary)",
    sizes: [6, 8, 12],
    rowWeight: 0.9,
    rowMin: 250,
    minHeight: 200,
    app: "home",
    options: z.object({}),
    useData: useHomeData,
    View: HomeView,
    Badge: HomeBadge,
  }),
  energy: defineWidget({
    type: "energy",
    nameKey: "appEnergy",
    Icon: Zap,
    accent: "var(--md-energy, #b9a4f0)",
    sizes: [3, 4, 5, 6, 12],
    rowWeight: 1.2,
    rowMin: 230,
    minHeight: 260,
    app: "energy",
    options: EnergyOptions,
    useData: useEnergyData,
    View: EnergyView,
    Badge: EnergyBadge,
  }),
};
