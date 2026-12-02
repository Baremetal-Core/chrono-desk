# chrono-desk Configuration

Configuration lives in three places: **environment variables** (server process), **shared config**
(`config.json` on the server, same for every display) and **device-local settings** (browser `localStorage`
per device). Secrets are never part of the shared config.

## 1. Environment variables (server)

Set in the shell for development, or in `/etc/chrono-desk/chrono-desk.env` for the systemd service
(`deploy/chrono-desk.env.example`).

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listen port |
| `HOST` | `127.0.0.1` | Listen address. Keep loopback in production (Caddy / tailscale serve front it) |
| `DATA_DIR` | `./data` | Directory for `config.json`, `secrets.json`, `weather-cache.json`. Created on first write |
| `WEB_DIST` | `../web/dist` relative to the server package (`apps/web/dist`) | Built SPA. If `index.html` is missing, only the API is served |
| `HA_TOKEN` | unset | Home Assistant long-lived token. **Wins** over the token stored in `secrets.json` |

Served static files: hashed files under `/assets/` get `Cache-Control: public, max-age=31536000, immutable`;
`index.html`, `sw.js`, `manifest.webmanifest` get `no-cache`; any other non-`/api` GET falls back to `index.html`.

## 2. Shared config (`DATA_DIR/config.json`)

Validated by `SharedConfigSchema` (`packages/shared/src/index.ts`) and written atomically (temp file + rename).
Unknown/missing keys take defaults; an unreadable file falls back to defaults.

| Key | Type / values | Default | Meaning |
| --- | --- | --- | --- |
| `language` | `"vi"` \| `"en"` | `"vi"` | UI language shared by displays (devices may override, see §3) |
| `timezone` | IANA string | `"Asia/Ho_Chi_Minh"` | Time zone for the clock and calendar |
| `weather.name` | string | `"Hồ Chí Minh"` | Display name of the weather location |
| `weather.latitude` | number −90…90 | `10.8231` | Forecast latitude. Changing lat/lon triggers an immediate refetch |
| `weather.longitude` | number −180…180 | `106.6297` | Forecast longitude |
| `ha.url` | string | `""` | Home Assistant base URL, e.g. `http://homeassistant.local:8123` |
| `ha.entities` | string[] ≤ 12 | `[]` | Entity ids shown on the dashboard and Home app (switches, lights, climate, media, scenes, sensors, presence) |
| `ha.custom` | `{ [entityId]: { name?, icon? } }` | `{}` | Display name / icon overrides (Home Assistant is not changed) |
| `appOrder` | array of `clock`, `weather`, `calendar`, `home`, `infra`, `energy`, `system`, `settings` | all, in that order | Launcher order (apps added by newer versions are appended automatically) |
| `infra.showHost` | boolean | `true` | Show the Chrono Desk server itself in Infrastructure |
| `infra.devices[]` | ≤ 12 machines | `[]` | `id`, `name`, `kind` (`pi`/`board`/`server`/`workstation`), `host` + `tcpPort` (reachability), `healthUrl`, `metrics` (`provider`: `none`/`push`/`prometheus`/`ha`, node_exporter `url`, HA `cpuEntity`/`memEntity`/`tempEntity`), `powerEntity` (HA entity whose `off` confirms "powered off"), `wol` (`mac`, `broadcast`, `port` 9), `managementUrl`. The removed pull-mode `agent` provider loads as `push`. Edited only through `PUT /api/infra/config` |
| `dashboard.widgets[]` | `{id, type, width, options}` | clock 7, weather 5, now playing 5, infrastructure 7, smart home 12 | Default dashboard for every display (`type`: `clock`, `weather`, `now-playing`, `infrastructure`, `home-assistant`; widths snap to what the widget supports; clock `options.face`: `flip`/`digital`/`analog`/`nixie`) |
| `media.haEntities` | `media_player.*` ≤ 8 | `[]` | Home Assistant players used as media sources (Spotify via HA's Spotify integration, Cast, TVs…) |
| `media.companion` | boolean | `true` | Accept now-playing from paired Android companions |
| `energy` | object | none | `powerEntity` (W/kW), `energyEntity` (kWh, `state_class: total_increasing`), `currency` (ISO 4217), `tariff` (`none`/`flat`/`tiered`), `flatPrice`, `tiers` (`[{upTo, price}]`, cumulative monthly kWh, last `upTo: null`), `vatPercent` |
| `showLunar` | boolean | `true` | Show the lunar calendar |
| `showHolidays` | boolean | `true` | Show holidays |
| `calendar.entities` | `calendar.*` ids ≤ 10 | `[]` | Home Assistant calendars whose events appear as "next up" and in the Calendar app (needs HA) |

The HA token is **not** here: it goes to `DATA_DIR/secrets.json` (mode 0600) via `PUT /api/ha/config`, or `HA_TOKEN`.
No API returns it and it is never logged.

## 3. Device-local vs shared settings

| Scope | Where | Settings |
| --- | --- | --- |
| **Device-local** | Browser `localStorage` on each display (not synced, not in backups) | dashboard theme (Midnight, Light, AMOLED, Warm, Auto day/night), own dashboard layout (or the shared one), ambient clock after N s of dashboard inactivity, open Media mode when playback starts, clock face, animation profile, animation speed, time format (12/24 h), colour theme, wake-lock mode, idle timeout, auto-return to clock, night mode, language override, pixel shift, seconds style, clock face / colour style **Mix** (faces used, change period 1–60 min), screen transition (slide, fade, zoom, 3D flip, mix) |
| **Shared (server)** | `config.json` | language, timezone, weather location, Home Assistant URL + entity list, calendars, app order, show lunar, show holidays |
| **Secret (server)** | `secrets.json` / `HA_TOKEN` | Home Assistant token, metrics-agent tokens (per device) |
| **Access (server)** | `devices.json`, `pairing-codes.json` (0600) | Paired displays (name, role, SHA-256 of the credential), one-time codes (hashed) |

Consequence: two displays can look different (face, theme) yet show the same location, timezone and HA devices.
Clearing browser site data resets only that device's local settings.

## 4. API reference

All routes return JSON. Errors: `{"error": "message"}` (validation errors also include `issues`). Base URL
below is `http://127.0.0.1:8080`.

**Access**: every `GET` is open (read-only view). Every other method needs the header `X-Chrono-Desk: 1`
(and, when the browser sends `Origin`, the same host) — otherwise 403 — plus a paired display cookie
(`cd_device`, httpOnly, SameSite=Strict, Secure behind HTTPS) with the role in the **Role** column:
401 without pairing, 403 with too low a role. Admin-only setup lists (`/api/ha/entities`,
`/api/calendar/list`, `/api/auth/devices`) are also admin-only for `GET`.

| Method | Path | Description | Response |
| --- | --- | --- | --- |
| GET | `/api/health` | Liveness | `{ok:true, version, time}` |
| GET | `/api/config` | Shared config | `SharedConfig` |
| PUT | `/api/config` | Replace shared config (validated, persisted; **admin**) | `SharedConfig`; 400 if invalid |
| POST | `/api/calendar/sync` | Ask Home Assistant to refresh the selected calendars now (`homeassistant.update_entity`) and drop the server's 2-minute cache (**control**; at most every 15 s) | `{ok:true}` |
| GET | `/api/quote` | English quote of the day from ZenQuotes (fetched by the server once a day, cached in `quote-cache.json`; the display alternates it with a built-in Vietnamese proverb) | `{en: {text, author, today} \| null, credit}` |
| GET | `/api/weather[?lat=&lon=&name=]` | Cached Open-Meteo payload. With `lat`/`lon` it serves that place (per-device override; small in-memory cache, up to 8 places) without changing the shared location | `WeatherPayload`; 503 if no cache and no network |
| GET | `/api/geocode?q=&country=` | City search (≤ 5 results); `country` = ISO-3166 alpha-2 | `GeocodeResult[]`; 502 on upstream failure |
| GET | `/api/ha` | Typed status of configured entities (`mode`: `live` via WebSocket, `polling` via REST) | `HaStatus` (never 5xx for HA failures: see `error`) |
| PUT | `/api/ha/config` | Save URL, entities, `custom` names/icons and optional token (empty string clears it; **admin**) | `HaStatus`; 400 if invalid |
| GET | `/api/ha/entities` | Selectable entities from HA (**admin**) | `HaEntity[]`; 400 not configured; 502 HA error |
| POST | `/api/ha/toggle` | Toggle/activate a configured entity (**control**) | `{ok:true}`; 400 unknown/read-only entity; 409 busy; 502 HA error |
| POST | `/api/ha/action` | `{entityId, action, value?}`: `toggle`, `turn_on`, `turn_off`, `brightness` (1–100, dimmable lights), `set_temperature` (within the device's min/max), `hvac_mode` (one of its modes) (**control**) | `{ok:true}` = accepted by HA; the confirmed state arrives as a state change; 400 if not supported |
| GET | `/api/stream` | Server-Sent Events: `config` (shared config) and `ha` (`HaStatus`) on connect and on every change; comment ping every 25 s | `text/event-stream` |
| GET | `/api/auth/me` | This display's pairing | `{device: PairedDevice \| null}` |
| POST | `/api/auth/pair` | `{code: "1234 5678", name, client?}` → sets the `cd_device` cookie (`client: "companion"`: returns `{device, token}` for apps instead) | `{device}`; 401 wrong/expired; 429 too many attempts |
| POST | `/api/auth/unpair` | Forget this display (**control**) | `{ok:true}` |
| GET | `/api/auth/devices` | Paired displays (**admin**; never includes credentials) | `PairedDevice[]` |
| PATCH | `/api/auth/devices/:id` | `{name?, role?}` (**admin**; the last admin cannot be demoted) | `PairedDevice` |
| DELETE | `/api/auth/devices/:id` | Revoke (**admin**; the last admin can only revoke itself) | `{ok:true}` |
| POST | `/api/auth/codes` | `{role}` → one-time code, valid 10 min (**admin**) | `PairingCode` |
| GET | `/api/calendar/list` | Calendars available in Home Assistant (**admin**) | `{id,name}[]`; 400 HA not configured; 502 HA error |
| GET | `/api/calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD` | Events of the selected calendars (≤ 62 days; widened by a day each side so displays in any zone get whole days; 5 min cache) | `CalendarPayload` (`configured:false` without HA/calendars; per-calendar failures in `error`) |
| GET | `/api/infra` | States of monitored machines (also pushed as SSE `infra` after every 30 s check) | `InfraPayload` |
| GET | `/api/infra/:id/history?hours=1..24` | Samples (30 s, ≤ 240 points; in memory, lost on restart) | `InfraHistory` |
| GET / PUT | `/api/infra/config` | Machines (**admin**); `tokens` says which have an agent token | `{infra, tokens: {id: boolean}}` |
| POST | `/api/infra/:id/agent-token` | `{server?, ip?}` new agent token, replaces the old one (**admin**) | `{token, command, caFound}`: `command` is the full `docker run` line |
| POST | `/api/infra/agent/report` | Agent report, `Authorization: Bearer cda_…` (no pairing) | `{intervalSec}`; 401 unknown token |
| POST | `/api/infra/refresh` | `{id?}` re-check now (**control**) | `InfraPayload` |
| POST | `/api/infra/:id/wake` | Wake-on-LAN from the server (3 magic packets) (**control**) | `{ok:true}`; 400 without a MAC |
| GET | `/api/media` | Media sources and the active one (also SSE `media`) | `MediaPayload` |
| GET | `/api/media/art/:id` | Artwork through the server (HA images fetched with the server token; external CDN URLs without it) | image; 404 |
| POST | `/api/media/command` | `{sourceId, action, value?}`: `play`, `pause`, `toggle`, `next`, `previous`, `seek` (s), `volume` (0–1), only if the source reports the capability (**control**) | `{ok:true}`; 400 unsupported; 409 phone offline |
| POST | `/api/media/companion/state` | Android companion: all sessions of the phone, artwork as base64 ≤ 400 kB (**control**, bearer token) | `{ok:true}` |
| GET | `/api/media/companion/commands` | Android companion: SSE stream of `command` events (**control**, bearer token) | `text/event-stream` |
| GET | `/api/energy` | Power (measured), today / month / 31 days (HA statistics), estimated costs | `EnergyPayload` |
| GET | `/api/system` | Host stats (CPU % since the previous call, memory from `MemAvailable`) | `SystemStatus` |

Behaviour notes:

- **Weather**: refreshed every 15 min; on failure retried after 1, 2, 4, 8, then 15 min. `stale` is true when the
  last success is older than 30 min or the last attempt failed. `air` is `null` when older than 3 h. Cache survives
  restarts (`weather-cache.json`). Times in the payload are epoch **milliseconds**. Forecast covers 7 days with
  wind (km/h, direction it comes from), gusts, UV (current + daily max) and sunrise/sunset; any value Open-Meteo
  does not report is `null` (older cached payloads simply lack these fields).
- **Infrastructure**: every 30 s the server checks each machine: TCP connect (`host`:`tcpPort`), optional
  HTTP health URL (any status < 500 is up; redirects are not followed; 3.5 s timeout; 512 kB cap) and metrics.
  Status: `online`, `degraded` (reachable but a check failed, a service is down, ≥ 80 °C or CPU ≥ 95 %),
  `unreachable` (no check succeeded), `offline` (**only** when `powerEntity` reports `off`), `unknown` (nothing
  configured). Missing metrics are `null` ("—"), never 0. Wake-on-LAN packets are sent by the server, so it must be
  on the machine's LAN (set `broadcast` to the subnet broadcast, e.g. `192.168.1.255`, if `255.255.255.255` is
  not forwarded).
- **Energy**: power is read live from `powerEntity`. Daily and hourly kWh come from Home Assistant's long-term
  statistics (WebSocket `recorder/statistics_during_period`, `change`, converted to kWh), so the energy sensor
  needs `state_class: total` or `total_increasing`, and the live connection must be up. "Today" counts completed
  hours. Costs are estimates from the configured tariff (tiers apply to the month-to-date total; today's cost is
  the marginal cost of today's kWh). Example tiered setting (check your supplier's current prices):
  `50=1984, 100=2050, 200=2380, 300=2998, 400=3350, =3460` with VAT 8 %.
- **Calendar**: events come from Home Assistant's calendar API, so recurring events arrive expanded. All-day events
  use `YYYY-MM-DD` with an exclusive end; displays bucket events into days in their own time zone. Without HA or a
  calendar selection, the clock widget shows the next holiday instead.
- **HA entity domains** listed: `switch, light, fan, input_boolean, scene, script, climate, media_player`.
  Actions: `switch/light/fan/input_boolean` → `toggle`; `scene`/`script` → `turn_on`; `climate`/`media_player` →
  `turn_off` if state ≠ `off` else `turn_on`. HA requests time out after 4 s. Errors look like
  `HTTP 401: the access token was refused`.

### curl examples

```bash
B=http://127.0.0.1:8080

curl -s $B/api/health
curl -s $B/api/config
curl -s -X PUT $B/api/config -H 'content-type: application/json' -d \
  '{"language":"en","timezone":"Asia/Ho_Chi_Minh","weather":{"name":"Hanoi","latitude":21.0285,"longitude":105.8542},"ha":{"url":"","entities":[]},"showLunar":true,"showHolidays":true}'

curl -s $B/api/weather
curl -s "$B/api/geocode?q=Da%20Nang&country=VN"

curl -s -X PUT $B/api/ha/config -H 'content-type: application/json' -d \
  '{"url":"http://homeassistant.local:8123","token":"<long-lived token>","entities":["light.living_room","switch.fan"]}'
curl -s $B/api/ha
curl -s $B/api/ha/entities
curl -s -X POST $B/api/ha/toggle -H 'content-type: application/json' -d '{"entityId":"light.living_room"}'

curl -s $B/api/system
```

Omit `token` in `PUT /api/ha/config` to keep the existing one. Over HTTPS through Caddy use
`curl --cacert root.crt https://chrono.lan/api/health` (or `-k` for a quick test).

## Per-device overrides of shared settings

The server holds the defaults; each display can override a few of them in its own browser (Settings → the same
section, rows marked "This device"). "Follow server" (or "Use shared setting") removes the override.

| Setting | Shared (server) | Per-device override |
|---|---|---|
| Language, time zone | `language`, `timezone` | Language / Time zone rows (device) |
| Lunar date, holidays | `showLunar`, `showHolidays` | Follow server / On / Off |
| Weather location | `weather` | Search → "This device only"; stored in the browser, fetched with `/api/weather?lat&lon` |
| App order | `appOrder` | "This device only" order (new apps still appear at the end) |

Not overridable on purpose: Home Assistant URL, token and device list stay shared on the server (the token must never
reach a browser).

## Dashboard and mock data

The dashboard is a 12-column grid (default layout: clock 7 + weather 5, now playing 5 + infrastructure 7, smart home
12) that fits a landscape screen without scrolling and stacks into a scrolling column below 900 px wide or 600 px
tall. Widgets come from `apps/web/src/dashboard/widgets.tsx` (one registry entry each: sizes, data hook, view,
options schema, expanded app); the layout schema is `DashboardLayoutSchema` in `packages/shared`.

Add `?mock=demo`, `?mock=degraded` or `?mock=offline` to the URL to replace every widget's data with fictional
samples (online/degraded/unreachable/powered-off servers, stale weather, unavailable entities, disconnected
integrations). A **MOCK DATA** badge is shown in the header; nothing is sent anywhere. Example:
`https://falcon.local/?mock=degraded`.

Until their milestones land, *Now playing* shows "No media source connected" and *Infrastructure* shows only the
Chrono Desk host (from `/api/system`). Missing metrics are shown as "—", never as 0.

## Navigation

* The **dashboard** is home. Tap a widget to open its full-screen app (the clock widget opens the immersive clock);
  the dock and the grid button in the header open apps and the launcher.
* Swipe **left** = next screen (dashboard, then the app order), swipe **right** = back (previous screen in your
  history, or the previous screen in that order). Short fast flicks count, so you can cycle quickly. A swipe never
  also "taps" the card under your finger.
* On the immersive clock: swipe **up** (or the grid button) opens the launcher, swipe **down** (or the back button)
  returns to the dashboard. Swipe down from the very top of an app to open the launcher. The dashboard ignores
  vertical swipes because it scrolls on small screens.
* Automatic modes (Settings → Screen & power, all off by default except "return to dashboard"):
  "Return to dashboard after" sends idle apps back (never Media mode while it is playing); "Switch to the clock
  after" turns an idle dashboard into the ambient clock; "Open Media mode when playback starts" jumps from the
  dashboard or clock to Media mode when a source starts playing. Night mode follows its schedule.
* Desktop: arrow keys (← back, → next, ↑ launcher, ↓ dashboard).
* **Mix** (face, colour style, screen transition) takes turns automatically. Face and colour mix rotate every N minutes
  (same on all displays at the same moment); transition mix picks a different style each change.
