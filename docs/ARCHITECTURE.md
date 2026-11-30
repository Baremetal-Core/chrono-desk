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

## Security notes

* The HA token is write-only through the API and absent from every response and log.
* The server binds to localhost; Caddy terminates TLS. There is no authentication layer: access control is network
  level (LAN/Tailscale). Do not expose port 8080 publicly.
