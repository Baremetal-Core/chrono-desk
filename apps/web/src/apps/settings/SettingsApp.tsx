import { useEffect, useState, type ReactNode } from "react";
import type { CalendarInfo, GeocodeResult, HaEntity, HaStatus } from "@chrono-desk/shared";
import { useT, type Key } from "../../i18n";
import { COLOR_STYLE_KEYS, type ColorStyleKey } from "../../core/palette";
import { FACES } from "../../faces/registry";
import { DEVICE_DEFAULTS, setDevice, useDevice, type FaceChoice, type FaceId, type NightMode, type ProfileId, type TransitionId, type WakeLockMode } from "../../settings/device";
import { setDisplayProfile, useDisplayProfile, type DisplayProfile } from "../../settings/displayProfile";
import { useShared } from "../../settings/shared";
import { useEffective } from "../../settings/effective";
import { useWakeStatus } from "../../shell/useWakeLock";
import { Button, Row, Segmented, Stepper, TextInput, Toggle, useAction } from "../../ui/controls";
import { AnimationPreview } from "./Preview";
import { IconEye, IconEyeOff } from "../../ui/icons";
import styles from "./Settings.module.css";

type Tab = "display" | "animation" | "time" | "power" | "weather" | "calendar" | "home" | "apps" | "about";
const TABS: { id: Tab; key: Key }[] = [
  { id: "display", key: "sectionDisplay" },
  { id: "animation", key: "sectionAnimation" },
  { id: "time", key: "sectionTime" },
  { id: "power", key: "sectionPower" },
  { id: "weather", key: "sectionWeather" },
  { id: "calendar", key: "sectionCalendar" },
  { id: "home", key: "sectionHome" },
  { id: "apps", key: "sectionLauncher" },
  { id: "about", key: "sectionAbout" },
];

const ZONES = ["Asia/Ho_Chi_Minh", "Asia/Bangkok", "Asia/Singapore", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "UTC"];

const styleKey: Record<ColorStyleKey, Key> = { time: "styleTime", sunset: "styleSunset", ocean: "styleOcean", aurora: "styleAurora", neon: "styleNeon", fire: "styleFire", candy: "styleCandy", mix: "styleMix" };

function Chips<T extends string>({ value, selected, options, onChange }: { value?: T; selected?: T[]; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className={styles.chips}>
      {options.map((o) => (
        <button key={o.value} className={(selected ? selected.includes(o.value) : o.value === value) ? styles.chipOn : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const secFmt = (s: number, t: ReturnType<typeof useT>) => (s === 0 ? t("never") : s >= 60 ? `${Math.round(s / 60)} ${t("minutes")}` : `${s} ${t("seconds")}`);

function Display() {
  const t = useT();
  const d = useDevice();
  return (
    <>
      <Row label={t("clockFace")} scope="device">
        <Chips<FaceChoice> value={d.face} onChange={(face) => setDevice({ face })} options={[...FACES.map((f) => ({ value: f.id as FaceChoice, label: t(f.nameKey) })), { value: "mix", label: t("faceMix") }]} />
      </Row>
      {d.face === "mix" && (
        <Row label={t("mixFaces")} scope="device">
          <Chips<FaceId>
            selected={d.mixFaces}
            onChange={(id) => setDevice({ mixFaces: d.mixFaces.includes(id) ? (d.mixFaces.length > 1 ? d.mixFaces.filter((x) => x !== id) : d.mixFaces) : [...d.mixFaces, id] })}
            options={FACES.map((f) => ({ value: f.id, label: t(f.nameKey) }))}
          />
        </Row>
      )}
      <Row label={t("colorStyle")} scope="device">
        <Chips<ColorStyleKey> value={d.colorStyle} onChange={(colorStyle) => setDevice({ colorStyle })} options={COLOR_STYLE_KEYS.map((k) => ({ value: k, label: t(styleKey[k]) }))} />
      </Row>
      {(d.face === "mix" || d.colorStyle === "mix") && (
        <Row label={t("mixEvery")} hint={t("mixHint")} scope="device">
          <Stepper value={d.mixMinutes} min={1} max={60} step={1} onChange={(mixMinutes) => setDevice({ mixMinutes })} format={(v) => `${v} ${t("minutes")}`} />
        </Row>
      )}
      <Row label={t("tintDigits")} scope="device">
        <Toggle value={d.tintDigits} onChange={(tintDigits) => setDevice({ tintDigits })} />
      </Row>
      <Row label={t("timeFormat")} scope="device">
        <Segmented value={d.timeFormat} onChange={(timeFormat) => setDevice({ timeFormat })} options={[{ value: "24", label: t("format24") }, { value: "12", label: t("format12") }]} />
      </Row>
      <Row label={t("showSeconds")} scope="device">
        <Toggle value={d.showSeconds} onChange={(showSeconds) => setDevice({ showSeconds })} />
      </Row>
      {d.showSeconds && (
        <Row label={t("secondsStyle")} hint={t("secondsStyleHint")} scope="device">
          <Segmented value={d.secondsStyle} onChange={(secondsStyle) => setDevice({ secondsStyle })} options={[{ value: "bar", label: t("secondsBar") }, { value: "flip", label: t("secondsFlip") }]} />
        </Row>
      )}
      <Row label={t("showPhrase")} scope="device">
        <Toggle value={d.showPhrase} onChange={(showPhrase) => setDevice({ showPhrase })} />
      </Row>
      <Row label={t("showWeather")} scope="device">
        <Toggle value={d.showWeather} onChange={(showWeather) => setDevice({ showWeather })} />
      </Row>
    </>
  );
}

function Animation() {
  const t = useT();
  const d = useDevice();
  const hints: Record<ProfileId, Key> = { minimal: "profileMinimalHint", balanced: "profileBalancedHint", cinematic: "profileCinematicHint" };
  return (
    <>
      <Row label={t("profile")} hint={t(hints[d.animProfile])} scope="device">
        <Segmented<ProfileId> value={d.animProfile} onChange={(animProfile) => setDevice({ animProfile })} options={[{ value: "minimal", label: t("profileMinimal") }, { value: "balanced", label: t("profileBalanced") }, { value: "cinematic", label: t("profileCinematic") }]} />
      </Row>
      <Row label={t("transition")} scope="device">
        <Chips<TransitionId> value={d.transition} onChange={(transition) => setDevice({ transition })} options={[{ value: "slide", label: t("transitionSlide") }, { value: "fade", label: t("transitionFade") }, { value: "zoom", label: t("transitionZoom") }, { value: "flip", label: t("transitionFlip") }, { value: "mix", label: t("transitionMix") }]} />
      </Row>
      <Row label={t("speed")} scope="device">
        <Stepper value={d.animSpeed} min={0.5} max={2} step={0.25} onChange={(animSpeed) => setDevice({ animSpeed })} format={(v) => `×${v}`} />
      </Row>
      <h3 className={styles.sub}>{t("previewAnim")}</h3>
      <AnimationPreview />
    </>
  );
}

function TimeLang() {
  const t = useT();
  const d = useDevice();
  const { config, save } = useShared();
  const act = useAction();
  return (
    <>
      <Row label={t("language")} scope="device">
        <Segmented value={d.language} onChange={(language) => setDevice({ language })} options={[{ value: "shared", label: t("langShared") }, { value: "vi", label: "Tiếng Việt" }, { value: "en", label: "English" }]} />
      </Row>
      <Row label={`${t("language")} (${t("shared")})`} scope="shared">
        <Segmented value={config.language} onChange={(language) => void act.run(() => save({ language }))} options={[{ value: "vi", label: "Tiếng Việt" }, { value: "en", label: "English" }]} />
      </Row>
      <Row label={t("timezone")} scope="device">
        <Chips value={d.timezone} onChange={(timezone) => setDevice({ timezone })} options={[{ value: "shared", label: `${t("tzShared")} (${config.timezone})` }, { value: "auto", label: t("tzAuto") }, ...ZONES.slice(0, 4).map((z) => ({ value: z, label: z.split("/")[1]!.replace("_", " ") }))]} />
      </Row>
      <Row label={`${t("timezone")} (${t("shared")})`} scope="shared">
        <select className={styles.select} value={config.timezone} onChange={(e) => void act.run(() => save({ timezone: e.target.value }))}>
          {[...new Set([config.timezone, ...ZONES])].map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      </Row>
      <Row label={t("showLunar")} scope="shared">
        <Toggle value={config.showLunar} onChange={(showLunar) => void act.run(() => save({ showLunar }))} />
      </Row>
      <Row label={t("showHolidays")} scope="shared">
        <Toggle value={config.showHolidays} onChange={(showHolidays) => void act.run(() => save({ showHolidays }))} />
      </Row>
      <Row label={`${t("showLunar")} · ${t("thisDeviceOnly")}`} scope="device">
        <Segmented value={d.showLunar} onChange={(showLunar) => setDevice({ showLunar })} options={[{ value: "shared", label: t("followServer") }, { value: "on", label: t("on") }, { value: "off", label: t("off") }]} />
      </Row>
      <Row label={`${t("showHolidays")} · ${t("thisDeviceOnly")}`} scope="device">
        <Segmented value={d.showHolidays} onChange={(showHolidays) => setDevice({ showHolidays })} options={[{ value: "shared", label: t("followServer") }, { value: "on", label: t("on") }, { value: "off", label: t("off") }]} />
      </Row>
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

function Power() {
  const t = useT();
  const d = useDevice();
  const displayProfile = useDisplayProfile();
  const wake = useWakeStatus();
  const hints: Record<WakeLockMode, Key> = { always: "wakeAlwaysHint", auto: "wakeAutoHint", system: "wakeSystemHint" };
  const stateKey = { off: "wakeStateOff", active: "wakeStateActive", released: "wakeStateReleased", unsupported: "wakeStateUnsupported", error: "wakeStateError" } as const;
  return (
    <>
      <Row label={t("wakeLockMode")} hint={`${t(hints[d.wakeLock])} · ${t("wakeLock")}: ${t(stateKey[wake.state])}`} scope="device">
        <Segmented<WakeLockMode> value={d.wakeLock} onChange={(wakeLock) => setDevice({ wakeLock })} options={[{ value: "always", label: t("wakeAlways") }, { value: "auto", label: t("wakeAuto") }, { value: "system", label: t("wakeSystem") }]} />
      </Row>
      {d.wakeLock === "auto" && (
        <Row label={t("idleSleep")} scope="device">
          <Stepper value={d.idleSleepSec} min={60} max={3600} step={60} onChange={(idleSleepSec) => setDevice({ idleSleepSec })} format={(v) => secFmt(v, t)} />
        </Row>
      )}
      <Row label={t("returnToClock")} scope="device">
        <Stepper value={d.returnToClockSec} min={0} max={300} step={15} onChange={(returnToClockSec) => setDevice({ returnToClockSec })} format={(v) => secFmt(v, t)} />
      </Row>
      <Row label={t("nightMode")} scope="device">
        <Segmented<NightMode> value={d.nightMode} onChange={(nightMode) => setDevice({ nightMode })} options={[{ value: "auto", label: t("nightAuto") }, { value: "on", label: t("nightOn") }, { value: "off", label: t("nightOff") }]} />
      </Row>
      {d.nightMode === "auto" && (
        <Row label={`${t("nightFrom")} / ${t("nightTo")}`} scope="device">
          <input className={styles.time} type="time" value={d.nightStart} onChange={(e) => setDevice({ nightStart: e.target.value || DEVICE_DEFAULTS.nightStart })} />
          <input className={styles.time} type="time" value={d.nightEnd} onChange={(e) => setDevice({ nightEnd: e.target.value || DEVICE_DEFAULTS.nightEnd })} />
        </Row>
      )}
      <Row label={t("pixelShift")} scope="device">
        <Toggle value={d.pixelShift} onChange={(pixelShift) => setDevice({ pixelShift })} />
      </Row>
      <Row label={t("displayCorrection")} hint={t("displayCorrectionHint")} scope="device">
        <Segmented<DisplayProfile> value={displayProfile} onChange={setDisplayProfile} options={[{ value: "default", label: t("displayDefault") }, { value: "dex-3x2", label: t("displayDex") }]} />
      </Row>
      <Row label={t("fullscreen")} scope="device">
        <Toggle value={d.fullscreenOnTouch} onChange={(fullscreenOnTouch) => setDevice({ fullscreenOnTouch })} />
        <Button onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}>{t("enterFullscreen")}</Button>
      </Row>
    </>
  );
}

function WeatherSettings() {
  const t = useT();
  const d = useDevice();
  const { config, save } = useShared();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const act = useAction();
  const search = () =>
    void act.run(async () => {
      const r = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setResults((await r.json()) as GeocodeResult[]);
    });
  const fmt = (p: { name: string; latitude: number; longitude: number }) => `${p.name} (${p.latitude.toFixed(2)}, ${p.longitude.toFixed(2)})`;
  return (
    <>
      <Row label={t("location")} hint={fmt(config.weather)} scope="shared">
        <span />
      </Row>
      <Row label={t("deviceLocation")} hint={d.weatherPlace ? fmt(d.weatherPlace) : t("sharedLocationNow")} scope="device">
        <Button onClick={() => setDevice({ weatherPlace: null })} disabled={!d.weatherPlace}>
          {t("useShared")}
        </Button>
      </Row>
      <Row label={t("searchCity")}>
        <TextInput value={q} onChange={setQ} placeholder={t("searchCity")} width={440} />
        <Button primary onClick={search} disabled={q.length < 2}>
          {t("search")}
        </Button>
      </Row>
      {results.map((r) => {
        const place = { name: r.name, latitude: r.latitude, longitude: r.longitude };
        return (
          <div key={`${r.latitude},${r.longitude}`} className={styles.result} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20 }}>
            <span>
              <b>{r.name}</b> <span>{[r.admin, r.country].filter(Boolean).join(", ")}</span>
            </span>
            <span style={{ display: "flex", gap: 10 }}>
              <Button onClick={() => (setDevice({ weatherPlace: place }), setResults([]))}>{t("thisDeviceOnly")}</Button>
              <Button primary onClick={() => void act.run(async () => { await save({ weather: place }); setResults([]); })}>
                {t("shared")}
              </Button>
            </span>
          </div>
        );
      })}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

function HomeSettings() {
  const t = useT();
  const { config, save } = useShared();
  const [url, setUrl] = useState(config.ha.url);
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<HaStatus | null>(null);
  const [all, setAll] = useState<HaEntity[] | null>(null);
  const [chosen, setChosen] = useState<string[]>(config.ha.entities);
  const [showToken, setShowToken] = useState(false);
  const act = useAction();
  useEffect(() => {
    void fetch("/api/ha").then((r) => r.json()).then(setStatus).catch(() => undefined);
  }, []);
  const saveCfg = () =>
    void act.run(async () => {
      const r = await fetch("/api/ha/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, ...(token ? { token } : {}), entities: chosen }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setToken("");
      setShowToken(false);
      setStatus((await (await fetch("/api/ha")).json()) as HaStatus);
      await save({}).catch(() => undefined);
    });
  const clearToken = () =>
    void act.run(async () => {
      const r = await fetch("/api/ha/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, token: "", entities: chosen }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setStatus((await r.json()) as HaStatus);
    });
  const load = () =>
    void act.run(async () => {
      const r = await fetch("/api/ha/entities");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setAll((await r.json()) as HaEntity[]);
    });
  const flip = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < 6 ? [...c, id] : c));
  return (
    <>
      <Row label={t("haUrl")} scope="shared">
        <TextInput value={url} onChange={setUrl} placeholder="http://homeassistant.local:8123" width={620} />
      </Row>
      <Row label={t("haToken")} hint={status?.tokenSet ? t("haTokenSaved") : t("haTokenNone")} scope="shared">
        <div className={styles.tokenField}>
          <TextInput type={showToken ? "text" : "password"} value={token} onChange={setToken} placeholder={status?.tokenSet ? `•••••••••••• ${t("haTokenPlaceholder")}` : ""} width={560} />
          <button className={styles.eye} onClick={() => setShowToken((v) => !v)} aria-label={showToken ? t("hideToken") : t("showToken")} title={showToken ? t("hideToken") : t("showToken")}>
            {showToken ? <IconEyeOff size={36} /> : <IconEye size={36} />}
          </button>
        </div>
        {status?.tokenSet && <Button onClick={clearToken}>{t("haTokenClear")}</Button>}
      </Row>
      <div className={styles.note}>
        <i className={`${styles.dot} ${status?.tokenSet ? styles.dotOk : ""}`} />
        {t("haTokenHint")}
      </div>
      <Row label={t("haPickDevices")} hint={`${chosen.length}/6`} scope="shared">
        <Button onClick={load}>{t("loadDevices")}</Button>
        <Button primary onClick={saveCfg}>
          {t("save")}
        </Button>
      </Row>
      {status?.error && <div className={styles.toast}>{status.error}</div>}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
      {all && (
        <div className={styles.entities}>
          {all.map((e) => (
            <button key={e.id} className={chosen.includes(e.id) ? styles.chipOn : ""} onClick={() => flip(e.id)}>
              {e.name} <small>{e.domain}</small>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Home Assistant calendars shown as upcoming events (shared). Needs Home Assistant to be connected. */
function CalendarSettings() {
  const t = useT();
  const { config, save } = useShared();
  const [status, setStatus] = useState<HaStatus | null>(null);
  const [all, setAll] = useState<CalendarInfo[] | null>(null);
  const [chosen, setChosen] = useState<string[]>(config.calendar.entities);
  const act = useAction();
  useEffect(() => {
    void fetch("/api/ha").then((r) => r.json()).then(setStatus).catch(() => undefined);
  }, []);
  const load = () =>
    void act.run(async () => {
      const r = await fetch("/api/calendar/list");
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${r.status}`);
      setAll((await r.json()) as CalendarInfo[]);
    });
  const flip = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < 10 ? [...c, id] : c));
  if (status && !status.configured) return <div className={styles.note}>{t("calendarNeedsHa")}</div>;
  const list = all ?? chosen.map((id) => ({ id, name: id }));
  return (
    <>
      <Row label={t("calendarPick")} hint={`${chosen.length}/10`} scope="shared">
        <Button onClick={load}>{t("loadCalendars")}</Button>
        <Button primary onClick={() => void act.run(() => save({ calendar: { entities: chosen } }))}>
          {t("save")}
        </Button>
      </Row>
      <div className={styles.note}>{t("calendarHint")}</div>
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
      {all && all.length === 0 && <div className={styles.note}>{t("calendarNone")}</div>}
      {list.length > 0 && (
        <div className={styles.entities}>
          {list.map((c) => (
            <button key={c.id} className={chosen.includes(c.id) ? styles.chipOn : ""} onClick={() => flip(c.id)}>
              {c.name} <small>{c.id}</small>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Apps() {
  const t = useT();
  const d = useDevice();
  const eff = useEffective();
  const { save } = useShared();
  const act = useAction();
  const perDevice = d.appOrder !== null;
  const move = (i: number, dir: -1 | 1) => {
    const o = [...eff.appOrder];
    const j = i + dir;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j]!, o[i]!];
    if (perDevice) setDevice({ appOrder: o });
    else void act.run(() => save({ appOrder: o }));
  };
  const names: Record<string, Key> = { clock: "appClock", weather: "appWeather", calendar: "appCalendar", home: "appHome", system: "appSystem", settings: "appSettings" };
  return (
    <>
      <Row label={t("appOrder")} scope={perDevice ? "device" : "shared"}>
        <Segmented<"shared" | "device">
          value={perDevice ? "device" : "shared"}
          onChange={(v) => setDevice({ appOrder: v === "device" ? eff.appOrder : null })}
          options={[{ value: "shared", label: t("followServer") }, { value: "device", label: t("thisDeviceOnly") }]}
        />
      </Row>
      {eff.appOrder.map((id, i) => (
        <Row key={id} label={t(names[id]!)}>
          <Button onClick={() => move(i, -1)} disabled={i === 0}>
            {t("moveUp")}
          </Button>
          <Button onClick={() => move(i, 1)} disabled={i === eff.appOrder.length - 1}>
            {t("moveDown")}
          </Button>
        </Row>
      ))}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

function About() {
  const t = useT();
  const d = useDevice();
  const { status } = useShared();
  return (
    <>
      <Row label={t("deviceId")}>
        <b>{d.deviceId}</b>
      </Row>
      <Row label={t("version")}>
        <b>0.1.0</b>
      </Row>
      <Row label={t("server")}>
        <b>{status}</b>
      </Row>
      <Row label="Chrono Desk">
        <span>{t("refPreserved")}</span>
      </Row>
    </>
  );
}

const VIEWS: Record<Tab, () => ReactNode> = { display: Display, animation: Animation, time: TimeLang, power: Power, weather: WeatherSettings, calendar: CalendarSettings, home: HomeSettings, apps: Apps, about: About };

export default function SettingsApp() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("display");
  const View = VIEWS[tab];
  return (
    <div className={styles.app}>
      <nav className={styles.nav}>
        {TABS.map((x) => (
          <button key={x.id} className={x.id === tab ? styles.navOn : ""} onClick={() => setTab(x.id)}>
            {t(x.key)}
          </button>
        ))}
      </nav>
      <div className={`${styles.content} scroll`}>
        <View />
      </div>
    </div>
  );
}
