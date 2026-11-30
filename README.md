# Chrono Desk

A personal command center for a desk touchscreen: a responsive dashboard (clock & calendar, weather, now playing,
infrastructure, smart home) around a premium mechanical flip clock, plus an animated flip calendar, Vietnamese lunar
calendar, Home Assistant control and a tiny app launcher — built to run on a Raspberry Pi 5 and be shown on a
Samsung Galaxy Note 20 in DeX (1920×1280 3:2 panel, touch). The redesign is tracked in
[docs/REDESIGN-TRACKING.md](docs/REDESIGN-TRACKING.md).

It is the web successor of [Chrono Node](https://github.com/Baremetal-Core/chrono-node) (the ESP32 firmware):
same identity (Inter digits with time-of-day gradients, lunar calendar, holidays, proverbs, moon phase, Open-Meteo
weather, Home Assistant tiles), without the 320×240 / RAM limits.

| | |
|---|---|
| Clock faces | Mechanical flip · Flip calendar · Minimal digital · Mechanical analog · Seven-segment LED · Weather backdrop |
| Apps | Dashboard · Clock · Weather · Calendar · Smart Home · Media · Infrastructure · Energy · System monitor · Settings |
| Animation profiles | Minimal · Balanced · Cinematic (+ speed 0.5–2×) |
| Languages | Tiếng Việt · English |
| Stack | React 19 + TypeScript + Vite + Motion · Fastify (Node 22) · pnpm workspace |

## Quick start (development)

```bash
# Node via nvm (pinned in .nvmrc), pnpm via corepack
nvm install && corepack enable

pnpm install
pnpm dev            # web on :5173 (proxies /api) + server on :8080
```

Other commands:

```bash
pnpm typecheck      # all packages
pnpm test           # clock/calendar/lunar logic + server tests
pnpm build          # apps/web/dist + apps/server/dist/index.js
pnpm start          # production server (serves apps/web/dist)
pnpm pair           # one-time pairing code for the dev server (unpaired browsers are read-only)
```

Open `http://localhost:5173`. The dashboard is home: tap a widget to open its app, or use the dock. Add
`?mock=demo` (or `degraded`, `offline`) to preview every widget with labelled sample data. On the immersive clock,
swipe **up** for the launcher and **down** to return. **Settings → Animation** has a preview that plays minute/hour/midnight, month-end,
year-end and leap-day transitions on a virtual clock without touching the system time.

## Layout

```
apps/web/        React app (faces, apps, shell, animation system, core logic)
apps/server/     Fastify: static hosting, shared config, weather cache, Home Assistant proxy, system stats
packages/shared/ zod schema + API types shared by both
agent/           optional metrics agent for monitored machines (Python, stdlib only)
android/         optional Android companion: shows the phone's now-playing on the dashboard (Kotlin)
deploy/          systemd units, Caddyfile, env example
scripts/         install / deploy / rollback / backup / restore / healthcheck / status / doctor / logs / soak
docs/            RUNBOOK, CONFIGURATION, ARCHITECTURE, DEX test checklist
```

## Operating it

* **[docs/RUNBOOK.md](docs/RUNBOOK.md)** – install on the Pi, deploy, rollback, backup, maintenance schedule,
  troubleshooting matrix, incidents, DeX notes, soak test.
* **[docs/CONFIGURATION.md](docs/CONFIGURATION.md)** – env vars, shared config keys, device-local settings, HTTP API.
* **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** – design, what changed from Chrono Node and why.
* **[docs/TRUST-CERTIFICATE.md](docs/TRUST-CERTIFICATE.md)** – trust the HTTPS certificate on Android, iOS, Windows, macOS, Linux, Firefox.
* **[docs/DEX-CHECKLIST.md](docs/DEX-CHECKLIST.md)** – on-device verification (FPS, wake lock, long-run).

Production on the Pi in short:

```bash
sudo scripts/install.sh chrono.lan     # first time: Node, user, systemd, Caddy (internal CA)
sudo scripts/deploy.sh                        # build + atomic release swap + healthcheck + auto-rollback
sudo scripts/pair.sh                          # one-time code to pair a display (Settings → Devices & access)
scripts/status.sh                             # state, versions, temperature, disk, caddy, tailscale
scripts/doctor.sh                             # diagnose
```

HTTPS matters: the **Screen Wake Lock API only works in a secure context**. Use Caddy's internal CA (install the root
certificate on the phone) and/or `tailscale serve` — see the runbook.

## Device vs shared settings

Per display (stored in the browser): face, colours, time format, animation profile/speed, wake-lock mode, idle
timeouts, night schedule, pixel shift, language/time-zone overrides. Shared (stored on the server, same for all
displays): default language and time zone, weather location, lunar/holiday display, Home Assistant address + chosen
devices, app order. The Home Assistant **token never leaves the server**.

## Preserved, redesigned and new

**Preserved** (from Chrono Node and the first Chrono Desk): time-of-day gradient palettes and colour presets, the
mechanical split-flap clock and paper flip calendar with their animation profiles and preview, digital, analog,
seven-segment and weather-backdrop faces, Face/colour Mix, the Vietnamese lunar calendar (1900–2100 table, can
chi, leap months, Tết countdown), holidays, proverbs, moon phase, Open-Meteo weather + AQI with offline staleness,
month grid with ISO weeks, night schedule, pixel shift, wake-lock modes, swipe and keyboard navigation, the
launcher, device-vs-shared settings, per-device DeX 16:9→3:2 correction, PWA/offline, Caddy + Tailscale deployment,
atomic deploys with rollback, backups.

**Redesigned**: the dashboard is now home (responsive 12-column Bento grid, Midnight design system, Lucide icons,
dock); Home Assistant moved from polling to one server-side WebSocket fanned out to displays over SSE, with typed
controls (brightness, temperature, modes), up to 12 entities incl. sensors, custom names/icons, and honest
pending/confirmed states; weather gained 7 days, wind, UV and sunrise/sunset; settings gained layout, servers,
energy, media, calendar and devices sections.

**New**: pairing and roles (read-only by default, Control, Admin) with CSRF protection; upcoming events from HA
calendars; infrastructure monitoring (TCP/HTTP checks, a stdlib Python agent, node_exporter, HA sensors,
evidence-based statuses, history charts, Wake-on-LAN, guarded service restart); energy (live power, HA statistics,
flat/tiered tariff, estimated costs); media (HA players, an Android companion app, Media mode with art-tinted
backdrop); dashboard themes (Light, AMOLED, Warm, Auto) and layouts; compact faces and a Nixie face; automatic
modes (Media mode on play, ambient clock on idle); labelled mock data (`?mock=demo|degraded|offline`).

Dropped earlier (hardware-specific): DS3231/NTP sync, Wi-Fi portal, OTA firmware, touch calibration, memory leasing.

## Roadmap

Tracked in [docs/REDESIGN-TRACKING.md](docs/REDESIGN-TRACKING.md) and GitHub issues. Not yet done: split-flap departure-board and typography faces, themed backdrops
(aurora/synthwave…), scrolling banner, photo slideshow, and on-device (Note 20) profiling — see the DeX checklist.
