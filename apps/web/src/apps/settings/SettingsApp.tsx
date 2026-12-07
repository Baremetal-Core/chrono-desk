import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_DASHBOARD_WIDGETS, WIDGET_TYPES, type DashboardWidget, HA_ICONS, HA_MAX_ENTITIES, type EnergyConfig, type InfraDeviceConfig, type CalendarInfo, type GeocodeResult, type HaEntity, type HaIcon, type HaStatus, type PairedDevice, type PurifierCandidate, type PurifierMap, type PairingCode, type Role, type SharedConfig } from "@chrono-desk/shared";
import { api } from "../../settings/api";
import { placeEnergy, resolveLayout } from "../../dashboard/model";
import { WIDGETS } from "../../dashboard/widgets";
import { clearGradients, GRADIENT_IDS, gradientOf, mixGradients, swatch } from "../../core/gradients";
import { useAuth } from "../../settings/auth";

type HaCustom = SharedConfig["ha"]["custom"][string];
import { useT, type Key } from "../../i18n";
import { COLOR_STYLE_KEYS, type ColorStyleKey } from "../../core/palette";
import { FACES } from "../../faces/registry";
import { DEVICE_DEFAULTS, setDevice, useDevice, type ThemeId, type FaceChoice, type FaceId, type ScenicTheme, type NightMode, type ProfileId, type TransitionId, type WakeLockMode } from "../../settings/device";
import { FIX_Y_MAX, FIX_Y_MIN, setCustomFixY, setDisplayProfile, useCustomFixY, useDisplayProfile, useFixY, type DisplayProfile } from "../../settings/displayProfile";
import { useShared } from "../../settings/shared";
import { useEffective } from "../../settings/effective";
import { useWakeStatus } from "../../shell/useWakeLock";
import { Button, Row, Segmented, Stepper, TextInput, Toggle, useAction } from "../../ui/controls";
import { AnimationPreview } from "./Preview";
import { IconEye, IconEyeOff } from "../../ui/icons";
import styles from "./Settings.module.css";

type Tab = "display" | "layout" | "animation" | "time" | "power" | "weather" | "calendar" | "home" | "media" | "servers" | "energy" | "apps" | "devices" | "about";
const TABS: { id: Tab; key: Key }[] = [
  { id: "display", key: "sectionDisplay" },
  { id: "layout", key: "sectionLayout" },
  { id: "animation", key: "sectionAnimation" },
  { id: "time", key: "sectionTime" },
  { id: "power", key: "sectionPower" },
  { id: "weather", key: "sectionWeather" },
  { id: "calendar", key: "sectionCalendar" },
  { id: "home", key: "sectionHome" },
  { id: "media", key: "sectionMedia" },
  { id: "servers", key: "sectionServers" },
  { id: "energy", key: "sectionEnergy" },
  { id: "apps", key: "sectionLauncher" },
  { id: "devices", key: "sectionDevices" },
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
      <Row label={t("themeLabel")} scope="device">
        <Chips<ThemeId>
          value={d.theme}
          onChange={(theme) => setDevice({ theme })}
          options={[
            { value: "midnight", label: t("themeMidnight") },
            { value: "light", label: t("themeLight") },
            { value: "amoled", label: t("themeAmoled") },
            { value: "warm", label: t("themeWarm") },
            { value: "auto", label: t("themeAuto") },
          ]}
        />
      </Row>
      <Row label={t("clockFace")} scope="device">
        <Chips<FaceChoice> value={d.face} onChange={(face) => setDevice({ face })} options={[...FACES.map((f) => ({ value: f.id as FaceChoice, label: t(f.nameKey) })), { value: "mix", label: t("faceMix") }]} />
      </Row>
      {(d.face === "scenic" || (d.face === "mix" && d.mixFaces.includes("scenic"))) && (
        <Row label={t("scenicTheme")} scope="device">
          <Segmented<ScenicTheme>
            value={d.scenicTheme}
            onChange={(scenicTheme) => setDevice({ scenicTheme })}
            options={[
              { value: "auto", label: t("scenicAuto") },
              { value: "aurora", label: t("scenicAurora") },
              { value: "sky", label: t("scenicSky") },
              { value: "synthwave", label: t("scenicSynthwave") },
            ]}
          />
        </Row>
      )}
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
  const customFixY = useCustomFixY();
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
      <Row label={t("ambientAfter")} scope="device">
        <Stepper value={d.ambientAfterSec} min={0} max={1800} step={60} onChange={(ambientAfterSec) => setDevice({ ambientAfterSec })} format={(v) => (v ? secFmt(v, t) : t("ambientNever"))} />
      </Row>
      <Row label={t("mediaModeOnPlay")} scope="device">
        <Toggle value={d.mediaModeOnPlay} onChange={(mediaModeOnPlay) => setDevice({ mediaModeOnPlay })} />
      </Row>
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
      <Row label={t("showQuote")} hint={t("showQuoteHint")} scope="device">
        <Toggle value={d.showQuote} onChange={(showQuote) => setDevice({ showQuote })} />
      </Row>
      <Row label={t("pixelShift")} scope="device">
        <Toggle value={d.pixelShift} onChange={(pixelShift) => setDevice({ pixelShift })} />
      </Row>
      <Row label={t("displayCorrection")} hint={t("displayCorrectionHint")} scope="device">
        <Segmented<DisplayProfile>
          value={displayProfile}
          onChange={setDisplayProfile}
          options={[
            { value: "default", label: t("displayDefault") },
            { value: "dex-3x2", label: t("displayDex") },
            { value: "custom", label: t("displayCustom") },
          ]}
        />
      </Row>
      {displayProfile === "custom" && (
        <Row label={t("displayFactor")} hint={t("displayFactorHint")} scope="device">
          <Stepper value={customFixY} min={FIX_Y_MIN} max={FIX_Y_MAX} step={0.01} onChange={setCustomFixY} format={(v) => `${Math.round(v * 100)}%`} />
        </Row>
      )}
      <Row label={t("displayTest")} hint={t("displayTestHint")} scope="device">
        <RoundTest />
      </Row>
      <Row label={t("fullscreen")} scope="device">
        <Toggle value={d.fullscreenOnTouch} onChange={(fullscreenOnTouch) => setDevice({ fullscreenOnTouch })} />
        <Button onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}>{t("enterFullscreen")}</Button>
      </Row>
    </>
  );
}

/** Calibration pattern: a circle inside a square, which must look round on the physical screen. */
function RoundTest() {
  const fixY = useFixY();
  return (
    <div className={styles.roundTest} aria-hidden>
      <i />
      <span>{Math.round(fixY * 100)}%</span>
    </div>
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
  const [custom, setCustom] = useState<Record<string, HaCustom>>(config.ha.custom);
  const [query, setQuery] = useState("");
  const [showToken, setShowToken] = useState(false);
  const act = useAction();
  useEffect(() => {
    void api<HaStatus>("/api/ha").then(setStatus).catch(() => undefined);
    // The pushed shared config omits the HA address for everyone; admins read it here.
    void api<SharedConfig>("/api/config")
      .then((c) => c.ha.url && setUrl((u) => u || c.ha.url))
      .catch(() => undefined);
  }, []);
  const put = (body: Record<string, unknown>) => api<HaStatus>("/api/ha/config", { method: "PUT", body: { url, entities: chosen, custom, ...body } });
  const saveCfg = () =>
    void act.run(async () => {
      setStatus(await put(token ? { token } : {}));
      setToken("");
      setShowToken(false);
      await save({}).catch(() => undefined);
    });
  const clearToken = () => void act.run(async () => setStatus(await put({ token: "" })));
  const load = () => void act.run(async () => setAll(await api<HaEntity[]>("/api/ha/entities")));
  const flip = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < HA_MAX_ENTITIES ? [...c, id] : c));
  const setFor = (id: string, patch: HaCustom) => setCustom((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const names = new Map((all ?? status?.entities ?? []).map((e) => [e.id, e.name]));
  const q = query.trim().toLowerCase();
  const shown = (all ?? []).filter((e) => !q || e.name.toLowerCase().includes(q) || e.id.includes(q)).slice(0, 60);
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
      <Row label={t("haPickDevices")} hint={`${chosen.length}/${HA_MAX_ENTITIES}`} scope="shared">
        <Button onClick={load}>{t("loadDevices")}</Button>
        <Button primary onClick={saveCfg}>
          {t("save")}
        </Button>
      </Row>
      {status?.error && <div className={styles.toast}>{status.error}</div>}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
      {chosen.length > 0 && (
        <div className={styles.customList}>
          {chosen.map((id) => (
            <div key={id} className={styles.customRow}>
              <button className={styles.chipOn} onClick={() => flip(id)}>
                {names.get(id) ?? id} ×
              </button>
              <TextInput value={custom[id]?.name ?? ""} onChange={(name) => setFor(id, { name: name || undefined })} placeholder={t("haCustomName")} width={360} />
              <select className={styles.select} value={custom[id]?.icon ?? "auto"} onChange={(e) => setFor(id, { icon: e.target.value as HaIcon })} aria-label={t("haIcon")}>
                {HA_ICONS.map((i) => (
                  <option key={i} value={i}>
                    {i === "auto" ? t("iconAuto") : i}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      {all && (
        <>
          <div className={styles.search}>
            <TextInput value={query} onChange={setQuery} placeholder={t("searchEntities")} width={620} />
          </div>
          <div className={styles.entities}>
            {shown.map((e) => (
              <button key={e.id} className={chosen.includes(e.id) ? styles.chipOn : ""} onClick={() => flip(e.id)}>
                {e.name} <small>{e.id}</small>
              </button>
            ))}
          </div>
        </>
      )}
      <PurifierSettings />
    </>
  );
}

/** Air purifier: one Home Assistant device whose entities are combined into a single control. */
function PurifierSettings() {
  const t = useT();
  const { config } = useShared();
  const [found, setFound] = useState<PurifierCandidate[] | null>(null);
  const [current, setCurrent] = useState<PurifierMap | null>(config.ha.purifier);
  const act = useAction();
  const find = () => void act.run(async () => setFound(await api<PurifierCandidate[]>("/api/ha/purifiers")));
  const choose = (purifier: PurifierMap | null) =>
    void act.run(async () => {
      await api("/api/ha/purifier", { method: "PUT", body: { purifier } });
      setCurrent(purifier);
      setFound(null);
    });
  return (
    <>
      <Row label={t("purifierSetup")} hint={current ? current.name : t("purifierSetupHint")} scope="shared">
        <Button onClick={find}>{t("purifierFind")}</Button>
        {current && <Button onClick={() => choose(null)}>{t("purifierRemove")}</Button>}
      </Row>
      {found && (
        <div className={styles.entities}>
          {found.length === 0 && <span className={styles.note}>{t("purifierNone")}</span>}
          {found.map((c) => (
            <button key={c.map.power} className={current?.power === c.map.power ? styles.chipOn : ""} onClick={() => choose(c.map)}>
              {c.map.name} <small>PM2.5 {c.pm25 ?? "—"}</small>
            </button>
          ))}
        </div>
      )}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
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
    void api<HaStatus>("/api/ha").then(setStatus).catch(() => undefined);
  }, []);
  const load = () => void act.run(async () => setAll(await api<CalendarInfo[]>("/api/calendar/list")));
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

type InfraForm = { showHost: boolean; devices: InfraDeviceConfig[] };
const newDevice = (n: number): InfraDeviceConfig => ({
  id: `device-${n}`,
  name: `Server ${n}`,
  note: "",
  kind: "server",
  host: "",
  tcpPort: 22,
  healthUrl: "",
  metrics: { provider: "push", url: "", cpuEntity: "", memEntity: "", tempEntity: "" },
  powerEntity: "",
  wol: { mac: "", broadcast: "255.255.255.255", port: 9 },
  managementUrl: "",
});
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "device";

/** Monitored machines (admin): reachability, metrics source, power confirmation, Wake-on-LAN, actions. */
function ServersSettings() {
  const t = useT();
  const { can } = useAuth();
  const [form, setForm] = useState<InfraForm | null>(null);
  const [tokenSet, setTokenSet] = useState<Record<string, boolean>>({});
  const [pushToken, setPushToken] = useState<{ id: string; command: string; macCommand: string; caFound: boolean } | null>(null);
  const [agentOs, setAgentOs] = useState<"docker" | "macos">("docker");
  const [copied, setCopied] = useState(false);
  const act = useAction();
  const saved = (id: string) => !id.startsWith("device-") && tokenSet[id] !== undefined;
  const createPush = (id: string) =>
    void act.run(async () => {
      const r = await api<{ command: string; macCommand?: string; caFound: boolean }>(`/api/infra/${encodeURIComponent(id)}/agent-token`, { method: "POST", body: {} });
      setPushToken({ id, command: r.command, macCommand: r.macCommand ?? "", caFound: r.caFound });
      setCopied(false);
      setTokenSet((x) => ({ ...x, [id]: true }));
    });
  useEffect(() => {
    if (!can("admin")) return;
    void api<{ infra: InfraForm; tokens: Record<string, boolean> }>("/api/infra/config")
      .then((r) => (setForm(r.infra), setTokenSet(r.tokens)))
      .catch(() => undefined);
  }, [can]);
  if (!can("admin")) return <div className={styles.note}>{t("needAdmin")}</div>;
  if (!form) return <div className={styles.note}>{t("loading")}</div>;
  const set = (i: number, patch: Partial<InfraDeviceConfig>) => setForm((f) => f && { ...f, devices: f.devices.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const save = () =>
    void act.run(async () => {
      // Ids follow names (unique), so history and tokens stay attached to the same machine.
      const used = new Set<string>();
      const devices = form.devices.map((d) => {
        let id = d.id.startsWith("device-") ? slug(d.name) : d.id;
        while (used.has(id) || id === "host") id = `${id}-2`;
        used.add(id);
        return { ...d, id };
      });
      const r = await api<{ infra: InfraForm; tokens: Record<string, boolean> }>("/api/infra/config", { method: "PUT", body: { infra: { ...form, devices } } });
      setForm(r.infra);
      setTokenSet(r.tokens);
    });
  return (
    <>
      <Row label={t("showHost")} scope="shared">
        <Toggle value={form.showHost} onChange={(showHost) => setForm({ ...form, showHost })} />
      </Row>
      {form.devices.map((d, i) => (
        <div key={i} className={styles.deviceCard}>
          <Row label={t("devName")} scope="shared">
            <TextInput value={d.name} onChange={(name) => set(i, { name })} width={300} />
            <TextInput value={d.note} onChange={(note) => set(i, { note })} placeholder="Raspberry Pi 5" width={300} />
            <select className={styles.select} value={d.kind} onChange={(e) => set(i, { kind: e.target.value as InfraDeviceConfig["kind"] })} aria-label={t("devKind")}>
              {["pi", "board", "server", "workstation"].map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <Button onClick={() => setForm({ ...form, devices: form.devices.filter((_, j) => j !== i) })}>{t("removeDevice")}</Button>
          </Row>
          <Row label={t("devHost")}>
            <TextInput value={d.host} onChange={(host) => set(i, { host })} placeholder="192.168.1.20" width={360} />
            <TextInput value={d.tcpPort == null ? "" : String(d.tcpPort)} onChange={(v) => set(i, { tcpPort: v ? Math.max(1, Math.min(65535, Number(v) || 22)) : null })} placeholder="22" width={140} />
          </Row>
          <Row label={t("devHealth")}>
            <TextInput value={d.healthUrl} onChange={(healthUrl) => set(i, { healthUrl })} placeholder="http://192.168.1.20:5000/" width={620} />
          </Row>
          <Row label={t("devProvider")}>
            <Segmented<InfraDeviceConfig["metrics"]["provider"]>
              value={d.metrics.provider}
              onChange={(provider) => set(i, { metrics: { ...d.metrics, provider } })}
              options={[
                { value: "none", label: "—" },
                { value: "push", label: t("agentPush") },
                { value: "prometheus", label: "node_exporter" },
                { value: "ha", label: "Home Assistant" },
              ]}
            />
          </Row>
          {d.metrics.provider === "prometheus" && (
            <Row label={t("devMetricsUrl")}>
              <TextInput value={d.metrics.url} onChange={(url) => set(i, { metrics: { ...d.metrics, url } })} placeholder="http://192.168.1.20:9100/metrics" width={620} />
            </Row>
          )}
          {d.metrics.provider === "push" && pushToken?.id !== d.id && !tokenSet[d.id] && <div className={styles.note}>{t("agentHelp")}</div>}
          {d.metrics.provider === "push" && (
            <Row label={t("devToken")} hint={saved(d.id) ? (tokenSet[d.id] ? t("devTokenSet") : t("agentNoToken")) : t("agentSaveFirst")}>
              <Button onClick={() => createPush(d.id)} disabled={!saved(d.id)}>
                {tokenSet[d.id] ? t("agentNewToken") : t("agentCreateToken")}
              </Button>
            </Row>
          )}
          {pushToken?.id === d.id && (
            <div className={styles.tokenBox}>
              <Segmented<"docker" | "macos">
                value={agentOs}
                onChange={(v) => (setAgentOs(v), setCopied(false))}
                options={[
                  { value: "docker", label: t("agentOsDocker") },
                  { value: "macos", label: "macOS" },
                ]}
              />
              {agentOs === "docker" ? (
                <>
                  <div>{t("agentStep1")}</div>
                  <code>curl -fsSL https://get.docker.com | sudo sh</code>
                  <div>{t("agentStep2")}</div>
                </>
              ) : (
                <div>{t("agentStepMac")}</div>
              )}
              <pre className={styles.command}>{agentOs === "macos" ? pushToken.macCommand : pushToken.command}</pre>
              <div>
                <Button
                  primary
                  onClick={() =>
                    void navigator.clipboard?.writeText(agentOs === "macos" ? pushToken.macCommand : pushToken.command).then(
                      () => setCopied(true),
                      () => undefined,
                    )
                  }
                >
                  {copied ? t("copied") : t("copy")}
                </Button>
              </div>
              {!pushToken.caFound && location.protocol === "https:" && <div>{t("agentCaMissing")}</div>}
              <div>{t("agentStep3")}</div>
            </div>
          )}
          {d.metrics.provider === "ha" && (
            <Row label={t("devHaSensors")}>
              {(["cpuEntity", "memEntity", "tempEntity"] as const).map((k) => (
                <TextInput key={k} value={d.metrics[k]} onChange={(v) => set(i, { metrics: { ...d.metrics, [k]: v } })} placeholder={`sensor.${k.replace("Entity", "")}`} width={300} />
              ))}
            </Row>
          )}
          <Row label={t("devPower")}>
            <TextInput value={d.powerEntity} onChange={(powerEntity) => set(i, { powerEntity })} placeholder="switch.ryzen_plug" width={420} />
          </Row>
          <Row label={t("devWol")}>
            <TextInput value={d.wol.mac} onChange={(mac) => set(i, { wol: { ...d.wol, mac } })} placeholder="aa:bb:cc:dd:ee:ff" width={340} />
            <TextInput value={d.wol.broadcast} onChange={(broadcast) => set(i, { wol: { ...d.wol, broadcast } })} placeholder="192.168.1.255" width={280} />
          </Row>
          <Row label={t("devManage")}>
            <TextInput value={d.managementUrl} onChange={(managementUrl) => set(i, { managementUrl })} placeholder="https://192.168.1.20:5001/" width={620} />
          </Row>
        </div>
      ))}
      <Row label="">
        <Button onClick={() => setForm({ ...form, devices: [...form.devices, newDevice(form.devices.length + 1)] })} disabled={form.devices.length >= 12}>
          {t("addDevice")}
        </Button>
        <Button primary onClick={save}>
          {t("save")}
        </Button>
      </Row>
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

/** Dashboard widgets: order, width, shown/hidden, clock face. Shared default or this display's own layout. */
function LayoutSettings() {
  const t = useT();
  const d = useDevice();
  const eff = useEffective();
  const { config, save } = useShared();
  const act = useAction();
  const perDevice = d.dashboardLayout !== null;
  const mixRound = useRef(Math.floor(Math.random() * 8));
  const layout = resolveLayout({ widgets: eff.layout }, WIDGETS);
  const commit = (widgets: DashboardWidget[]) => (perDevice ? setDevice({ dashboardLayout: widgets }) : void act.run(() => save({ dashboard: { ...config.dashboard, widgets } })));
  const move = (i: number, dir: -1 | 1) => {
    const w = [...layout];
    const j = i + dir;
    if (j < 0 || j >= w.length) return;
    [w[i], w[j]] = [w[j]!, w[i]!];
    commit(w);
  };
  const hidden = WIDGET_TYPES.filter((type) => !layout.some((w) => w.type === type));
  const clock = layout.find((w) => w.type === "clock");
  const energyW = layout.find((w) => w.type === "energy");
  return (
    <>
      <Row label={t("sectionLayout")} scope={perDevice ? "device" : "shared"}>
        <Segmented<"shared" | "device">
          value={perDevice ? "device" : "shared"}
          onChange={(v) => setDevice({ dashboardLayout: v === "device" ? layout : null })}
          options={[{ value: "shared", label: t("followServer") }, { value: "device", label: t("thisDeviceOnly") }]}
        />
        <Button onClick={() => (perDevice ? setDevice({ dashboardLayout: DEFAULT_DASHBOARD_WIDGETS }) : commit(DEFAULT_DASHBOARD_WIDGETS))}>{t("layoutReset")}</Button>
      </Row>
      <Row label={t("cardColours")} hint={t("cardColoursHint")} scope={perDevice ? "device" : "shared"}>
        <Button onClick={() => commit(clearGradients(layout))}>{t("gradientDefault")}</Button>
        <Button
          primary
          onClick={() => {
            mixRound.current += 1;
            commit(mixGradients(layout, mixRound.current));
          }}
        >
          {t("gradientMix")}
        </Button>
      </Row>
      <Row label={t("gradientCycle")} hint={t("gradientCycleHint")} scope="device">
        <Segmented<string>
          value={String(d.gradientCycleMin)}
          onChange={(v) => setDevice({ gradientCycleMin: Number(v) })}
          options={[
            { value: "0", label: t("off") },
            { value: "15", label: "15 min" },
            { value: "60", label: "1 h" },
            { value: "360", label: "6 h" },
            { value: "1440", label: t("gradientDaily") },
          ]}
        />
      </Row>
      {layout.map((w, i) => {
        const def = WIDGETS[w.type];
        return (
          <Row key={w.id} label={t(def.nameKey)} hint={t("layoutWidth", { n: w.width })}>
            <span className={styles.swatch} style={{ background: gradientOf(w) ? swatch(gradientOf(w)!) : undefined }} aria-hidden />
            <select
              className={styles.select}
              value={gradientOf(w) ?? ""}
              aria-label={t("cardColours")}
              onChange={(e) => commit(layout.map((x) => (x.id === w.id ? (e.target.value ? { ...x, options: { ...x.options, gradient: e.target.value } } : clearGradients([x])[0]!) : x)))}
            >
              <option value="">{t("gradientDefault")}</option>
              {GRADIENT_IDS.map((g) => (
                <option key={g} value={g}>
                  {t(`gradient_${g}` as Key)}
                </option>
              ))}
            </select>
            <Segmented<string> value={String(w.width)} onChange={(v) => commit(layout.map((x) => (x.id === w.id ? { ...x, width: Number(v) } : x)))} options={def.sizes.map((n) => ({ value: String(n), label: String(n) }))} />
            <Button onClick={() => move(i, -1)} disabled={i === 0}>
              {t("moveUp")}
            </Button>
            <Button onClick={() => move(i, 1)} disabled={i === layout.length - 1}>
              {t("moveDown")}
            </Button>
            <Button onClick={() => commit(layout.filter((x) => x.id !== w.id))} disabled={layout.length === 1}>
              {t("removeDevice")}
            </Button>
          </Row>
        );
      })}
      {hidden.length > 0 && (
        <Row label={t("layoutHidden")}>
          {hidden.map((type) => (
            <Button
              key={type}
              onClick={() =>
                // Energy gets the same spot as when it is shown automatically (beside Now playing); others go last.
                commit(type === "energy" ? placeEnergy(layout) : [...layout, { id: `${type}-${Date.now().toString(36)}`, type, width: WIDGETS[type].sizes.at(-1)!, options: {} }])
              }
            >
              {t("layoutAdd")}: {t(WIDGETS[type].nameKey)}
            </Button>
          ))}
        </Row>
      )}
      {clock && (
        <Row label={t("clockWidgetFace")}>
          <Segmented<string>
            value={String((clock.options as { face?: string }).face ?? "flip")}
            onChange={(face) => commit(layout.map((x) => (x.id === clock.id ? { ...x, options: { ...x.options, face } } : x)))}
            options={[
              { value: "flip", label: t("faceFlip") },
              { value: "digital", label: t("faceDigital") },
              { value: "analog", label: t("faceAnalog") },
              { value: "nixie", label: t("faceNixie") },
              { value: "mix", label: t("faceMix") },
            ]}
          />
        </Row>
      )}
      {energyW && (
        <Row label={t("energyWidgetChart")}>
          <Segmented<string>
            value={String((energyW.options as { chart?: string }).chart ?? "day")}
            onChange={(chart) => commit(layout.map((x) => (x.id === energyW.id ? { ...x, options: { ...x.options, chart } } : x)))}
            options={[
              { value: "hour", label: t("byHour") },
              { value: "day", label: t("byDay") },
            ]}
          />
        </Row>
      )}
      {/* The analog dial always has a second hand. */}
      {clock && (clock.options as { face?: string }).face !== "analog" && (
        <Row label={t("clockWidgetSeconds")}>
          <Toggle
            value={(clock.options as { seconds?: boolean }).seconds === true}
            onChange={(seconds) => commit(layout.map((x) => (x.id === clock.id ? { ...x, options: { ...x.options, seconds } } : x)))}
          />
        </Row>
      )}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

/** Media sources (shared): Home Assistant media players and the Android companion. */
function MediaSettings() {
  const t = useT();
  const { config, save } = useShared();
  const [chosen, setChosen] = useState<string[]>(config.media.haEntities);
  const [companion, setCompanion] = useState(config.media.companion);
  const [players, setPlayers] = useState<HaEntity[] | null>(null);
  const act = useAction();
  const load = () => void act.run(async () => setPlayers((await api<HaEntity[]>("/api/ha/entities")).filter((e) => e.domain === "media_player")));
  const flip = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < 8 ? [...c, id] : c));
  const list = players ?? chosen.map((id) => ({ id, name: id, domain: "media_player", state: "" }));
  return (
    <>
      <Row label={t("mediaHaPlayers")} hint={`${chosen.length}/8`} scope="shared">
        <Button onClick={load}>{t("mediaLoadPlayers")}</Button>
      </Row>
      {list.length > 0 && (
        <div className={styles.entities}>
          {list.map((e) => (
            <button key={e.id} className={chosen.includes(e.id) ? styles.chipOn : ""} onClick={() => flip(e.id)}>
              {e.name} <small>{e.id}</small>
            </button>
          ))}
        </div>
      )}
      <Row label={t("mediaCompanion")} scope="shared">
        <Toggle value={companion} onChange={setCompanion} />
      </Row>
      <div className={styles.note}>{t("mediaCompanionHint")}</div>
      <Row label="">
        <Button primary onClick={() => void act.run(() => save({ media: { haEntities: chosen, companion } }))}>
          {t("save")}
        </Button>
      </Row>
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

/** Energy sensors and tariff (shared). Cost is always shown as an estimate. */
function EnergySettings() {
  const t = useT();
  const { config, save } = useShared();
  const [e, setE] = useState<EnergyConfig>(config.energy);
  const act = useAction();
  const tiersText = e.tiers.map((x) => `${x.upTo ?? ""}=${x.price}`).join(", ");
  const [tiersRaw, setTiersRaw] = useState(tiersText);
  const parseTiers = (v: string) =>
    v
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const [a, b] = p.split("=");
        return { upTo: a?.trim() ? Number(a) : null, price: Number(b) };
      })
      .filter((x) => Number.isFinite(x.price) && (x.upTo == null || x.upTo > 0));
  const num = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const [sensors, setSensors] = useState<HaEntity[] | null>(null);
  const loadSensors = () => void act.run(async () => setSensors((await api<HaEntity[]>("/api/ha/entities")).filter((x) => x.domain === "sensor")));
  // Load once the section is switched on, so the pickers fill without an extra tap.
  useEffect(() => {
    if (e.enabled && !sensors) loadSensors();
  }, [e.enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const unitOf = (x: HaEntity) => (x.unit ?? "").toLowerCase();
  const energyList = (sensors ?? []).filter((x) => ["kwh", "wh", "mwh"].includes(unitOf(x)) || x.deviceClass === "energy");
  const powerList = (sensors ?? []).filter((x) => ["w", "kw"].includes(unitOf(x)) || x.deviceClass === "power");
  return (
    <>
      <Row label={t("energyShow")} hint={t("energyShowHint")} scope="shared">
        <Toggle value={e.enabled} onChange={(enabled) => setE({ ...e, enabled })} />
      </Row>
      {e.enabled && (
        <>
      <Row label={t("energySensors")} hint={t("energySensorsHint")} scope="shared">
        <Button onClick={loadSensors}>{t("loadSensors")}</Button>
      </Row>
      <SensorPick label={t("energyToday")} list={energyList} value={e.todayEntity} onChange={(todayEntity) => setE({ ...e, todayEntity })} />
      <SensorPick label={t("energyMonth")} list={energyList} value={e.monthEntity} onChange={(monthEntity) => setE({ ...e, monthEntity })} />
      <SensorPick label={t("energyLastMonth")} list={energyList} value={e.lastMonthEntity} onChange={(lastMonthEntity) => setE({ ...e, lastMonthEntity })} />
      <SensorPick label={t("acToday")} list={energyList} value={e.acTodayEntity} onChange={(acTodayEntity) => setE({ ...e, acTodayEntity })} />
      <SensorPick label={t("acMonth")} list={energyList} value={e.acMonthEntity} onChange={(acMonthEntity) => setE({ ...e, acMonthEntity })} />
      <SensorPick label={`${t("energyPower")} · ${t("optional")}`} list={powerList} value={e.powerEntity} onChange={(powerEntity) => setE({ ...e, powerEntity })} />
      <SensorPick label={`${t("energyEnergy")} · ${t("optional")}`} list={energyList} value={e.energyEntity} onChange={(energyEntity) => setE({ ...e, energyEntity })} />
      <Row label={t("energyTariff")} scope="shared">
        <Segmented<EnergyConfig["tariff"]> value={e.tariff} onChange={(tariff) => setE({ ...e, tariff })} options={[{ value: "none", label: t("tariffNone") }, { value: "flat", label: t("tariffFlat") }, { value: "tiered", label: t("tariffTiered") }]} />
      </Row>
      {e.tariff === "flat" && (
        <Row label={t("energyPrice")}>
          <TextInput value={String(e.flatPrice)} onChange={(v) => setE({ ...e, flatPrice: num(v) })} width={220} />
        </Row>
      )}
      {e.tariff === "tiered" && (
        <Row label={t("energyTiers")}>
          <TextInput value={tiersRaw} onChange={(v) => (setTiersRaw(v), setE({ ...e, tiers: parseTiers(v) }))} placeholder="50=1984, 100=2050, 200=2380, 300=2998, 400=3350, =3460" width={720} />
        </Row>
      )}
      {e.tariff !== "none" && (
        <Row label={`${t("energyVat")} · ${t("energyCurrency")}`}>
          <TextInput value={String(e.vatPercent)} onChange={(v) => setE({ ...e, vatPercent: Math.min(100, num(v)) })} width={140} />
          <TextInput value={e.currency} onChange={(v) => setE({ ...e, currency: v.toUpperCase().slice(0, 3) })} width={140} />
        </Row>
      )}
        </>
      )}
      <Row label="">
        <Button
          primary
          onClick={() =>
            void act.run(() =>
              // Switching energy on adds its card to the shared dashboard once (beside Now playing).
              save(e.enabled && !config.energy.enabled ? { energy: e, dashboard: { ...config.dashboard, widgets: placeEnergy(config.dashboard.widgets) } } : { energy: e }),
            )
          }
        >
          {t("save")}
        </Button>
      </Row>
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
    </>
  );
}

/** Single choice among Home Assistant sensors, shown as chips with their current reading; tap again to clear. */
function SensorPick({ label, list, value, onChange }: { label: string; list: HaEntity[]; value: string; onChange: (id: string) => void }) {
  const t = useT();
  const shown = list.length ? list : value ? [{ id: value, name: value, domain: "sensor", state: "" } as HaEntity] : [];
  return (
    <>
      <Row label={label} hint={value || t("sensorNotSet")} scope="shared">
        {null}
      </Row>
      {shown.length > 0 && (
        <div className={styles.entities}>
          {shown.map((x) => (
            <button key={x.id} className={x.id === value ? styles.chipOn : ""} onClick={() => onChange(x.id === value ? "" : x.id)} aria-pressed={x.id === value}>
              {x.name}
              {x.state && (
                <small>
                  {x.state} {x.unit ?? ""}
                </small>
              )}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Pairing this display, and (admins) managing every paired display. */
function DevicesSettings() {
  const t = useT();
  const { device, can, refresh } = useAuth();
  const [code, setCode] = useState("");
  const [name, setName] = useState("Note 20");
  const [list, setList] = useState<PairedDevice[] | null>(null);
  const [made, setMade] = useState<PairingCode | null>(null);
  const [newRole, setNewRole] = useState<Role>("control");
  const act = useAction();
  const admin = can("admin");
  const roleName = (r: Role) => t(r === "admin" ? "roleAdmin" : "roleControl");
  const reload = () => api<PairedDevice[]>("/api/auth/devices").then(setList);
  useEffect(() => {
    if (admin) void reload().catch(() => undefined);
  }, [admin]);
  const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });

  return (
    <>
      <Row label={t("thisDisplay")} hint={device ? t("pairedAs", { name: device.name, role: roleName(device.role) }) : t("notPaired")}>
        {device && (
          <Button onClick={() => void act.run(async () => (await api("/api/auth/unpair", { method: "POST" }), await refresh()))}>{t("unpairBtn")}</Button>
        )}
      </Row>
      {!device && (
        <>
          <Row label={t("pairCode")}>
            <TextInput value={code} onChange={setCode} placeholder="1234 5678" width={260} />
          </Row>
          <Row label={t("pairName")}>
            <TextInput value={name} onChange={setName} width={360} />
            <Button primary disabled={code.replace(/\s/g, "").length !== 8} onClick={() => void act.run(async () => (await api("/api/auth/pair", { method: "POST", body: { code, name } }), setCode(""), await refresh()))}>
              {t("pairBtn")}
            </Button>
          </Row>
          <div className={styles.note}>{t("pairHelp")}</div>
        </>
      )}
      {act.msg && <div className={styles.toast}>{act.msg}</div>}
      {admin && (
        <>
          <Row label={t("newCode")} hint={made ? t("codeShown", { code: `${made.code.slice(0, 4)} ${made.code.slice(4)}`, t: new Date(made.expiresAt).toLocaleTimeString() }) : t("codeFor", { role: roleName(newRole) })}>
            <Segmented<Role> value={newRole} onChange={setNewRole} options={[{ value: "control", label: t("roleControl") }, { value: "admin", label: t("roleAdmin") }]} />
            <Button primary onClick={() => void act.run(async () => setMade(await api<PairingCode>("/api/auth/codes", { method: "POST", body: { role: newRole } })))}>
              {t("newCode")}
            </Button>
          </Row>
          <h3 className={styles.subhead}>{t("devicesList")}</h3>
          {list?.map((d) => (
            <Row key={d.id} label={`${d.name}${d.id === device?.id ? ` · ${t("thisDeviceTag")}` : ""}`} hint={`${roleName(d.role)} · ${t("lastSeen", { t: when(d.lastSeen) })}`}>
              <Button onClick={() => void act.run(async () => (await api(`/api/auth/devices/${d.id}`, { method: "PATCH", body: { role: d.role === "admin" ? "control" : "admin" } }), await reload()))}>
                {d.role === "admin" ? t("makeControl") : t("makeAdmin")}
              </Button>
              <Button onClick={() => void act.run(async () => (await api(`/api/auth/devices/${d.id}`, { method: "DELETE" }), await reload(), d.id === device?.id && (await refresh())))}>{t("revoke")}</Button>
            </Row>
          ))}
        </>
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
  const names: Record<string, Key> = { clock: "appClock", weather: "appWeather", calendar: "appCalendar", home: "appHome", media: "appMedia", infra: "appInfra", energy: "appEnergy", system: "appSystem", settings: "appSettings" };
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

const VIEWS: Record<Tab, () => ReactNode> = { display: Display, layout: LayoutSettings, animation: Animation, time: TimeLang, power: Power, weather: WeatherSettings, calendar: CalendarSettings, home: HomeSettings, media: MediaSettings, servers: ServersSettings, energy: EnergySettings, apps: Apps, devices: DevicesSettings, about: About };

export default function SettingsApp() {
  const t = useT();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>("display");
  const View = VIEWS[tab];
  return (
    <div className={styles.app}>
      <nav className={`${styles.nav} scroll`}>
        {TABS.map((x) => (
          <button key={x.id} className={x.id === tab ? styles.navOn : ""} onClick={() => setTab(x.id)}>
            {t(x.key)}
          </button>
        ))}
      </nav>
      <div className={`${styles.content} scroll`}>
        {!can("admin") && tab !== "devices" && <div className={styles.banner}>{t("needAdmin")}</div>}
        <View />
      </div>
    </div>
  );
}
