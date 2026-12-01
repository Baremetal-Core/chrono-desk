# Architecture

## Goals

Clock-first ambient display that feels like a small appliance OS, not a website. The clock must never depend on
external services.

## Decisions and why they differ from Chrono Node

| Area | Chrono Node (ESP32) | Chrono Desk | Why |
|---|---|---|---|
| Rendering | TFT_eSPI sprites, per-pixel tinting | DOM + CSS transforms (GPU), Canvas only for weather particles | 1080p, real 3D perspective, no RAM limits |
| Time source | DS3231 (UTC) + NTP correction | Device clock (`Date.now()`), one self-correcting 1 Hz ticker | The browser/OS already keeps NTP time; the ticker re-aligns to the real second each tick and on tab resume |
| Time zone | POSIX TZ string in NVS | IANA zone via `Intl` (server default, per-device override) | Native DST/zone data |
| Quote of the day | — | Server fetches zenquotes.io once a day (20 s timeout, 30 min retry), caches to disk; proverbs are built in | Displays never call the API; offline shows the proverb only |
| Weather | Device fetches Open-Meteo | Server fetches + caches (15 min, backoff) and persists to disk; browser keeps last copy | Many displays share one request; works through outages |
| Home Assistant | Token in device NVS | Token only on the server (`secrets.json` 0600 or env); server proxies REST | Never exposed to frontend bundles |
| Config | NVS + web page | Device prefs in localStorage; shared config JSON on the server | Multiple display clients |
| Updates | OTA + rollback | Atomic release dirs + symlink swap + healthcheck rollback | Same safety, ops-friendly |
| Navigation | Swipe left/right through a fixed list | Dashboard is home; immersive clock one tap/swipe away; launcher, dock and lazy app modules | Personal command center: more information at a glance, clock still the anchor |

## Frontend structure (`apps/web/src`)

* `core/` – pure, tested logic: lunar calendar, moon, holidays, palettes, time-zone parts, flip and calendar
  *transition planners* (`flipPlan.ts`, `calendarPlan.ts`), formatting. No DOM.
* `animation/` – profiles (Minimal/Balanced/Cinematic) scaled by a speed multiplier and exposed as CSS variables;
  the `Flap` split-flap primitive.
* `faces/` – clock faces. Each face is a lazy component registered in `faces/registry.ts`; adding one is one file
  plus one registry line. Faces call `useClockMinute()` / `useClockSecond()` for the granularity they need.
* `apps/` – independent lazy modules registered in `apps/registry.ts` (clock, weather, calendar, home, system, settings).
* `dashboard/` – the home screen: responsive 12-column Bento grid, widget registry (`widgets.tsx`), pure data
  mapping and layout validation (`model.ts`, tested), mock scenarios (`mock.ts`).
* `shell/` – navigation, gestures, idle policy, wake lock, pixel shift. `Stage` applies theme/night/animation
  variables and the optional per-device DeX correction; `ImmersiveStage` keeps the original fixed 1920×1080 canvas
  (scaled uniformly) for the clock, launcher and full-screen apps.
* `settings/` – device store (localStorage) and shared-config client with offline cache.

### Dashboard

The dashboard is real responsive layout, not a scaled canvas: CSS Grid with row weights computed from the layout,
the Midnight design tokens (`--md-*` in `styles.css`), Lucide icons, and container queries so each widget sizes its
content to its own card. Each widget defines a data hook that returns `loading | empty | error | ready(stale?)`;
the card renders the matching state, so an integration that is missing or down never breaks the grid.
Tapping a card opens its expanded app. Compact faces reuse the existing components (the clock widget is the same
`FlipClockView` with a `compact` size).

### Animation system

* **Flap** (flip clock, month/year tiles): top leaf falls with ease-in (gravity), bottom leaf lands with a settle
  bounce; shadows/highlights are opacity overlays. Pure CSS keyframes on `transform`/`opacity`; React only toggles
  state at the start and end. Cascade order and delays come from `planClockFlip` (minute < hour < midnight ripple).
* **Flip calendar**: the page is N nested strips; each lower strip lags the one above (paper bend) while the whole
  leaf rotates 180° about the binding. Backward transitions play the same animation reversed. `planCalendar`
  decides whether the page, month tile and year tile flip.
* **Motion** drives the launcher/app transitions (springs from the profile, staggered tiles, shared-element icon).
* Hidden apps unmount, canvas effects stop when the tab is hidden, and nothing runs a per-frame JS loop on the clock
  (the minute bar and second hand are CSS animations aligned to the real second).

## Server (`apps/server`)

Fastify 5. Serves the built web app, persists `config.json`, caches weather, proxies Home Assistant and reports
system stats. All dependencies are bundled into one file so the Pi needs no `node_modules`.

Reliability: weather cache survives restarts; HA failures are reported as state, never 500s; the web app keeps working
when the server is unreachable (cached config/weather in the browser, PWA shell cached by a service worker).

## Real-time updates

The server keeps **one** Home Assistant WebSocket subscription (`ha-live.ts`: `get_states` +
`state_changed`, ping/pong to detect dead connections, exponential backoff 1 s → 60 s with jitter, long backoff
when the token is refused) and fans changes of the configured entities out to displays over **Server-Sent Events**
(`/api/stream`, `stream.ts`), together with shared-config changes so displays stay in sync. While the WebSocket is
down, the server polls the REST API every 3 s for connected displays; displays poll `/api/ha` every 5 s only if
their event stream is down. Streams close while the page is hidden. Caddy passes SSE through unbuffered
(`flush_interval -1`; it does not compress `text/event-stream`).

Commands are explicit, validated actions (`POST /api/ha/action`): the UI shows the *confirmed* state with a
"Sending…" marker until Home Assistant reports a change, "Not confirmed" after 8 s, or the refusal reason.

## Infrastructure and energy

`infra.ts` checks monitored machines every 30 s (TCP, HTTP, metrics providers in `metrics.ts`: this host, reports
pushed by `agent/chrono-agent.py` running in Docker on the machine, Prometheus `node_exporter` text, Home Assistant
sensors).
Counters become rates between samples; missing values stay `null`. Status derivation is a pure function: a
machine is only "powered off" when a Home Assistant power entity says so. Wake-on-LAN is sent from the server (UDP
broadcast), never from a browser. `energy.ts` reads power live and kWh from Home Assistant's long-term statistics over the existing
WebSocket (request/response calls in `ha-live.ts`), and estimates cost with a pure flat/tiered tariff function.

## Media

`media.ts` merges sources: Home Assistant `media_player` entities (state, metadata, position, feature bitmask →
capabilities) and Android companions (each phone posts all its sessions; commands go back over the phone's own SSE
stream). The active source is whatever is playing, else the latest paused one. Artwork is always served by the
Chrono Desk server, so HA URLs and tokens never reach a display, and a new track never shows the previous cover.
Displays extrapolate the position between reports. A browser cannot read other apps' playback (the Media Session
API only describes the page's own media), so there is no "browser" provider; Spotify is covered through Home
Assistant's Spotify integration instead of a separate OAuth app. The companion (`android/`) is a dependency-free
Kotlin app: `NotificationListenerService` + `MediaSessionManager`, notification contents ignored, paired with
its own revocable credential; CI builds it.

## Security notes

* The HA token is write-only through the API and absent from every response and log.
* The server binds to localhost; Caddy terminates TLS. Do not expose port 8080 publicly.
* **Access control**: reading is open to anyone who can reach the server (LAN/Tailscale). Every change needs a
  paired display: per-display random credential (32 bytes) in an httpOnly, SameSite=Strict cookie; only its
  SHA-256 is stored (`devices.json`, 0600). Roles: *control* (device commands) and *admin* (settings, Home
  Assistant setup, pairing, revoking). The first admin is paired with a one-time code from `scripts/pair.sh`
  (being able to write the data directory is the authority); codes are 8 digits, single use, 10 minutes, rate
  limited.
* **CSRF**: state-changing requests need `X-Chrono-Desk: 1` (never sent cross-origin without a CORS preflight,
  which the server does not grant) and a same-origin `Origin`, on top of SameSite=Strict.
* No arbitrary commands: Home Assistant actions are an allow-list checked against the entity's domain and
  attributes, limited to configured entities. Infrastructure actions are Wake-on-LAN and refresh; there is no
  restart/shutdown/reboot/shell endpoint. Device URLs are admin-configured,
  http(s) only, without following redirects, with size and time limits. Agent tokens are shown once and stored as SHA-256 hashes.
