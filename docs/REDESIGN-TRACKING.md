# Personal command center redesign

Source: [writing-block.md](../writing-block.md). Status is updated alongside the linked GitHub issues.
The existing application remains the baseline; optional integrations must not prevent the clock from working.

| Milestone | Issue | Status | Acceptance |
|---|---|---|---|
| Responsive visual foundation | [#8](https://github.com/Baremetal-Core/chrono-desk/issues/8) | Done (on-device check in #7) | Midnight tokens, responsive Bento grid, dock, widget registry, clearly labelled mock states, reviewed screenshots and touch navigation |
| Live core integrations | [#9](https://github.com/Baremetal-Core/chrono-desk/issues/9) | Done (real HA calendars untested) | Real clock, calendar and weather; extended forecast; compatible settings and offline behavior |
| Authentication and Home Assistant | [#10](https://github.com/Baremetal-Core/chrono-desk/issues/10) | Done (real HA + Note 20 pairing untested) | Authenticated and authorized controls, real-time HA updates, protected secrets and tested failures |
| Infrastructure and energy | [#11](https://github.com/Baremetal-Core/chrono-desk/issues/11) | Done (real machines/HA energy untested; MQTT not implemented) | Configurable providers, safe actions, meaningful unknown states, energy and tariff views |
| Media providers | [#12](https://github.com/Baremetal-Core/chrono-desk/issues/12) | Done (companion compiles in CI; not tested on a phone) | Capability-aware providers and controls; Android companion feasibility evaluated |
| Customization and modes | [#13](https://github.com/Baremetal-Core/chrono-desk/issues/13) | Done | Layout profiles, themes, optional automatic modes, compact and immersive faces |
| Reliability and deployment | [#14](https://github.com/Baremetal-Core/chrono-desk/issues/14) | Software done; hardware validation needs the user | Reconnection, security, documentation, physical DeX profiling and soak verified |

Existing issues [#5](https://github.com/Baremetal-Core/chrono-desk/issues/5),
[#6](https://github.com/Baremetal-Core/chrono-desk/issues/6), and
[#7](https://github.com/Baremetal-Core/chrono-desk/issues/7) continue to track deployment, additional
faces and DeX verification respectively.

## Baseline

- Existing: immersive clock faces, animation previews, lunar/calendar logic, weather cache, server-side
  Home Assistant REST proxy, device/shared settings, wake lock, DeX correction, Caddy and systemd scripts.
- Missing: responsive dashboard, widget registry, authenticated controls, real-time HA, multi-host
  monitoring, energy and media providers.
- Baseline verification: `pnpm typecheck`, `pnpm test` (26 web and 9 server tests), and `pnpm build` pass.
- Hardware and external integrations require separate evidence; mock results do not establish device compatibility.

## Milestone log

### #8 Responsive visual foundation — done

- Dashboard is home (`apps/web/src/dashboard/`): 12-column Bento grid with header status, dock and the default
  layout from the spec; stacks and scrolls below 900 px wide or 600 px tall.
- Midnight tokens (`--md-*`), Lucide icons, container-query typography, 48 px touch targets.
- Widget registry: type, name, icon, sizes, row weight, stacked height, options schema (zod), data hook, view,
  expanded app. Cards render `loading / empty (+action) / error / ready (stale)`.
- Layout schema `DashboardLayoutSchema` in `packages/shared` (persistence comes with #13).
- `?mock=demo|degraded|offline` sample data with a MOCK DATA badge.
- Real data already wired: clock/lunar, weather, the Chrono Desk host (CPU % and `MemAvailable` added to
  `/api/system`), Home Assistant entities (read-only on the dashboard).
- Preserved: immersive clock faces, launcher (now with a Dashboard tile) and full-screen apps on their original
  canvas; swipe/keyboard navigation; per-device DeX correction (still opt-in, applied to the root container only).
- Fixed along the way: a mouse/touch drag that navigated could also click the card under the pointer.
- Evidence: `pnpm typecheck`, 34 web + 11 server tests, `pnpm build`; headless Chromium screenshots at 1920×1280,
  1920×1080, 1440×900, 1280×800, 390×844 and 844×390 for real, demo, degraded and offline data with an automated
  overflow check (no clipping; no scrolling on landscape sizes); navigation flows (card → app, dock, launcher,
  swipes, empty-state action, DeX transform) scripted and passing; night palette reviewed.
- Not verified here: real touch and frame rate on the Note 20 (#7), real Home Assistant entities.
- Known gaps for later milestones: no upcoming calendar event yet (#9), media has no provider (#12), only the
  local host in Infrastructure (#11), dashboard HA tiles are read-only (#10), night palette tuning (#13).

### #9 Live clock, calendar and weather — done

- Upcoming events: shared `calendar.entities` (HA calendars, ≤ 10), `GET /api/calendar/list` and
  `/api/calendar/events` (normalized all-day/timed, per-calendar failure isolation, 5 min cache, range validated).
- Clock widget "next up": next event ("Tomorrow · 10:00", "Happening now · until 15:00"), else the next holiday or
  Tết. Calendar app: event dots and the selected day's events. Settings → Calendar picker.
- Pure, tested event logic (`core/events.ts`): local midnight incl. DST days, day bucketing per display zone,
  upcoming ordering, next holiday.
- Weather: 7-day forecast, wind + gusts + compass direction, UV (current/daily), sunrise/sunset; missing values are
  `null`, old caches stay valid. Live Open-Meteo request verified. Stale weather badge shows the last update time.
- Offline: calendar keeps the last good copy per view when the server or HA is down.
- Compatibility: new config key defaults to `[]`; existing `config.json` and caches load unchanged.
- Evidence: 38 web + 14 server tests, typecheck, build; end-to-end against a fake Home Assistant (states,
  calendars, a failing calendar), screenshots of dashboard, calendar (December events), weather and settings;
  HA-down run: only the Smart Home card shows an error, everything else keeps working.
- Not verified: a real Home Assistant calendar (Google/CalDAV), device rendering (#7).

### #10 Authentication and real-time Home Assistant — done

- Decisions (user): unpaired browsers are read-only; first device paired with `sudo scripts/pair.sh`; two roles
  (Control, Admin).
- `auth.ts`: per-display 32-byte credential in an httpOnly/SameSite=Strict/Secure cookie, SHA-256 at rest
  (`devices.json` 0600), 8-digit single-use codes (10 min, hashed, rate limited), last-admin protection.
  Routes guarded by role; all non-GET requests need `X-Chrono-Desk: 1` + same-origin `Origin` (CSRF).
- `ha-live.ts`: one HA WebSocket (get_states + state_changed, ping/pong, 1→60 s jittered backoff, long backoff
  on refused token); REST fallback; `stream.ts` SSE fan-out of HA states and shared config to displays.
- Typed entities (light brightness/dimmable, climate current/target/min/max/step/modes, sensor unit/device
  class, presence), up to 12 entities incl. sensors, custom names/icons; `POST /api/ha/action` allow-list.
- UI: dashboard tiles toggle (Control), Home app with +/- for brightness/temperature, pending → confirmed /
  not confirmed / failed (`core/haCommand.ts`), Live/Polling indicator, read-only hints; Settings → Devices &
  access (pair, unpair, codes, roles, revoke), admin banner, HA picker with search and overrides.
- Ops: `scripts/pair.sh`, backups include `devices.json`, runbook §7.5 + troubleshooting rows.
- Evidence: 22 server tests (auth, CSRF, rate limit, roles, typed actions, WebSocket streaming + reconnect +
  refused-token backoff via a fake HA) and 41 web tests; end-to-end in Chromium against a fake HA (REST +
  WebSocket): UI pairing, live tiles, dashboard tap pending → confirmed in ~0.6 s, climate +0.5°, unpaired
  browser read-only and receiving live pushes; SSE verified through Caddy 2.11 with `encode zstd gzip`.
- Not verified: the real Home Assistant on falcon, pairing on the Note 20, behaviour across Tailscale serve.
- Migration: after deploying, every display is read-only until paired (see runbook §7.5).

### #11 Infrastructure and energy — done

- Shared config `infra` (≤ 12 machines) and `energy`; `appOrder` migration appends new apps to old configs.
- `infra.ts`: 30 s server-side checks (TCP, HTTP health, metrics), 24 h in-memory history, statuses with
  evidence (offline only via an HA power entity), explicit reasons, Wake-on-LAN from the server, agent service
  restart (double allow-list, admin, confirm). Providers: this host (CPU, MemAvailable, disk, temp, net),
  `agent/chrono-agent.py` (stdlib Python, token, constant-time compare, no shell), node_exporter text, HA sensors.
- `energy.ts`: live power, daily/hourly kWh from HA long-term statistics over the WebSocket, tiered/flat tariff
  with VAT; costs always labelled as estimates.
- UI: Infrastructure app (list, details, 6 h CPU/RAM/temperature/network charts with gaps for missing data,
  actions), Energy app (measured power, today/month with estimated cost, 30-day bars, tariff line), dashboard
  energy tiles and live infra (SSE), Settings → Servers / Energy, dock and launcher entries.
- Evidence: 32 server tests (node_exporter/agent/net-dev parsing, rates and counter resets, magic packets, status
  rules, tiered cost, statistics grouping, real TCP + agent + UDP WoL + role checks, energy via fake HA WebSocket)
  and 39 web tests; the real agent run locally (auth, honest nulls, service health, restart refusal); end-to-end
  screenshots against the real agent, an unreachable TEST-NET host, a refused port and a fake HA with statistics
  (hand-checked tiered cost); layout re-checked at 1920×1080, 1280×800, 390×844.
- Not done / not verified: MQTT provider (not implemented), real BeagleBone/OptiPlex/Ryzen, Wake-on-LAN on real
  hardware, energy against the real Home Assistant.

### #12 Media providers and Android companion — done

- Feasibility: browsers cannot read system-wide playback → no browser provider (documented). Spotify through
  Home Assistant's Spotify integration (no extra OAuth app). Android companion feasible with notification access
  + MediaSessionManager; built here as a dependency-free Kotlin app, compiled in CI (aarch64 host cannot run the
  Android build tools), not yet run on a device.
- Server `media.ts`: HA `media_player` sources (capabilities from the feature bitmask), companion reports and
  relayed commands, active-source selection, artwork proxy (token only for HA's own URLs), SSE `media`,
  capability-checked `POST /api/media/command`; companions pair with `client: "companion"` and use a bearer token.
- UI: live Now Playing card (art-derived accent, extrapolated progress, controls for Control displays), Media
  mode app (large artwork, blurred backdrop, seek, volume, source switcher), Settings → Media sources, dock entry.
- Evidence: 36 server tests (+4 media: mapping, arbitration, HA commands, art proxy token isolation, companion
  pairing/report/cover reset/command relay/validation) and 41 web tests (+position extrapolation); end-to-end
  against a fake HA speaker with proxied artwork and a simulated phone report; screenshots of card and Media mode;
  UI play/pause confirmed by the fake HA over WebSocket.
- Not verified: the companion on the Note 20 (One UI battery restrictions, real apps' metadata), real Spotify via HA.

### #13 Customization and display modes — done

- Layouts: shared default `dashboard` (validated `DashboardLayoutSchema`) plus an optional per-display layout;
  Settings → Dashboard layout: order, width (snapped to supported sizes), hide/add widgets, clock widget face,
  reset. No drag-and-drop (deliberately, per the spec).
- Themes (per display, dashboard only): Midnight, Light, AMOLED, Warm, Auto day/night; night mode still dims.
- Faces: compact digital, analog and Nixie for the clock widget (plus the existing flip); new immersive Nixie face
  (also in Mix). Every face has a compact and an immersive form on the dashboard/clock screens.
- Modes: pure `autoMode()` (tested) — Media mode when playback starts (opt-in), idle apps → dashboard (not
  while Media is playing), idle dashboard → ambient clock (opt-in), night schedule unchanged.
- Compatibility: old configs gain `dashboard` defaults and new apps in `appOrder` (server test).
- Evidence: 44 web tests (+3 modes) and 37 server tests; screenshots of Light/Warm/AMOLED with digital/Nixie/analog
  faces, the Nixie face and the layout editor; browser runs of ambient-after-idle and media-on-play.

### #14 Reliability, deployment and device validation — software done, hardware pending

- Independent security review of the server; four findings fixed with regression tests (each fails on the old
  code): percent-encoded paths skipped the CSRF check (now applied to every non-GET request); dead SSE clients
  could exhaust stream slots (snapshot before hijack, destroyed responses pruned); concurrent pairing bypassed the
  rate limit and single use (serialized); unpaired readers saw internal addresses in `/api/config` and the config
  stream (now redacted for non-admins).
- Recovery: with the server stopped ~20 s, every card kept working from cache, the header switched to
  "Reconnecting…" within ~2 s (bug found and fixed: it used to keep saying "Online") and recovered by itself.
- Soak (headless, 6 min, 272 app switches + 10 reloads): heap plateau ~7.5–7.9 MB, DOM nodes and listeners flat,
  server RSS flat at 94 MB, no leaked connections. Idle main-thread cost: dashboard ≈ 580 ms/min (~1 %), ambient
  clock ≈ 360 ms/min, ~1 layout/s, no continuous rendering.
- Docs: runbook upgrade procedure (§2a), pairing (§7.5), monitoring (§7.6), troubleshooting rows; DeX checklist
  updated; README summary of preserved / redesigned / new functionality.
- Needs the user (cannot be done from here): deploy to falcon (`sudo`), pair the Note 20, run docs/DEX-CHECKLIST.md
  on the device (FPS per animation profile, touch, wake lock), install the APK, try real HA/agents/WoL, and a
  24–72 h soak with `scripts/soak.sh` (tracked with #5 and #7).

### Visual refresh (design template) — done

Dashboard restyled to the supplied design (`Design.jpg`, kept out of the repository):
- **Frame:** "chronodesk." header with the network state; flat 28 px cards with uppercase titles, and status at the
  right of each header (next event, "N online", "Connected"/"Polling"); icon-only dock (dashboard, clock, media,
  home, launcher).
- **Clock:** flip face with hours and minutes on one card each (white digits, flat cards, hinge pins); date title;
  zone, lunar date and GMT offset below. Other faces unchanged.
- **Weather:** blue-tinted card with a large temperature and outline icons; hourly columns every two hours.
- **Now playing:** artwork, pink progress bar, centred transport with a round play/pause button.
- **Infrastructure:** one row per machine with a new optional description (`note`, Settings → Servers), CPU/RAM/disk
  bars as space allows, temperature; status-only devices show their status.
- **Home Assistant:** tiles tinted by kind (lights amber, climate blue, air green, power purple), horizontal when short.
- Light/AMOLED/Warm/night themes keep working. Checked against fake HA and mock data at 1920×1280, 1920×1080,
  1440×900, 1280×800 and phone sizes.

Feedback round (on the Note 20):
- **Seconds:** Settings › Dashboard layout › "Show seconds on the dashboard" adds a third flip card (HH : MM : SS).
- **Row heights:** each row has a minimum height (scaled for screens under 1080 px), so Smart home no longer collapses on
  1920×1080 or a non-full-screen browser; short weather cards lay out side by side; infrastructure never shows half a row.
- **Controls on the dashboard:** tap toggles lights/switches; long-press a dimmable light for a brightness slider; tap an
  AC for a thermostat dial (drag or −/+, modes, pending/confirmed state). An unpaired display explains how to pair
  (the header badge reads "View only"): device control still requires pairing.
- **Oval circles:** the cause was the DeX correction being off. Settings › Display correction gains a roundness test
  and a "Custom" vertical factor for panels that differ from the 1920×1280 preset.
- **More colour:** a subtle aurora on the canvas, gradient cards (clock, media, infrastructure, home), weather that
  follows the sky (sun, night, cloud, rain, storm, snow), glowing tiles and dock. Night mode flattens all of it.

Second feedback round (templates in `images/`, kept out of the repository):
- **Instant controls:** taps switch tiles immediately; Home Assistant confirms later. A burst of taps collapses into one
  explicit command for the final state (a quick double tap sends nothing); a tap while a command is in flight is
  sent afterwards; refused or unconfirmed wishes revert with a notice. One app-wide queue (`HaCommandsProvider`),
  so the Home app and the dashboard agree. Brightness, temperature and AC mode are optimistic too.
- **AC panel:** large thermostat modelled on the template (tick ring, cold-to-warm arc, indoor/target readouts, big
  −/+ and mode buttons).
- **Home tiles:** "My device" style: ON/OFF switch, icon in a circle, fully coloured when on, dark when off.
- **Media app:** template layout: blurred artwork backdrop, title beside large artwork, full-width progress, round
  glass controls, sources rail.
- **Pink replaced** by a readable violet for media accents.
- **Energy hidden by default:** Settings › Energy › "Show energy" reveals the Energy app and energy tiles, read from
  Home Assistant power/energy sensors (e.g. Hunonic meters). Existing installs must switch it on once.

Third feedback round:
- **Full screen:** a button in the dashboard header and every app header enters/leaves full screen; leaving on
  purpose stops "full screen on touch" from pulling the display back in.
- **Smart home tiles (dashboard and full-screen app, shared component):** like Apple Home on macOS, the icon/switch
  toggles instantly and the rest of the tile opens the device panel (AC, dimmable light); plain switches toggle anywhere.
- **AC panel:** full-screen Apple Home–style thermostat: colour ring that follows the arc, "Cool to" target, indoor
  temperature, "Updating…" while unconfirmed, mode menu pill with large options, −/+.
- **Energy sensors:** pick sensors from Home Assistant (tap-to-select chips with live readings). Sensors that report
  today's and this month's kWh directly (e.g. Hunonic) are supported; power and a cumulative meter are optional.
- **Night mode in the full-screen apps** uses dim warm neutrals instead of magenta.

Fourth feedback round:
- **Energy card on the dashboard** (shown only when Settings › Energy › Show energy is on; it joins the smart home
  row, which becomes 8 columns): this month vs last month (kWh, estimated cost, % change), AC today, AC this month
  with its share of the month, today's total in the header, daily bars when there is room. New optional sensors:
  last month, AC today, AC this month. The Energy app shows the same figures.
- **Smart home shows no power/energy readings** any more (dashboard and app); they belong to the Energy card.
- **Long device names** wrap onto two lines; the full name is in the tooltip.
- **"On" lights/switches** use a muted amber instead of bright orange.

Fifth feedback round (Android companion confirmed working on the phone):
- **Energy card** moved between Now playing (keeps 5 columns) and Infrastructure (gives up 3); "AC this month" removed.
- **Locally sampled energy history:** the server samples the energy sensors every 5 minutes into
  `DATA_DIR/energy-history.json` (kept 62 days, included in backups). Daily house consumption = change in the month
  total (today's sensor as fallback); AC = its today sensor. Stacked house/AC bars in the Energy app and on the
  dashboard card when there is room. Older Home Assistant statistics remain the fallback.
- **Now playing:** only the buttons stop a tap (the rest of the card opens the Media app); pressing a button no longer
  animates the whole card; an equalizer moves while playing.
- **Dashboard clock seconds** for flip, digital and Nixie (analog has its second hand), and a "Mix" face that follows
  the clock screen's mix faces and period.

Sixth feedback round:
- **Energy card only when in the layout** (and Show energy is on); switching energy on adds it to the shared layout
  once, beside Now playing; the layout editor's Add places it there too.
- **Now playing:** no press flash on cards; draggable seek bar (when the source supports seeking) and a volume popup
  with a vertical slider, without opening the Media app.
- **Digital clock face** digits roll up when they change (off when animations are off / reduced motion).
- **AC panel** closes when tapping empty space (not after a dial drag; the mode menu closes first).
- **Media app:** long titles shrink and wrap to up to four lines instead of ending in "…"; artist on two lines.
- **Bigger dashboard clock:** taller clock row, tighter header, wider flip cards (~25 % larger at 1080p).

Seventh feedback round:
- **Rolling digits fixed:** the old digit was painted over the new one (the parent's `background-clip: text` painted
  glyphs outside the roll window); every glyph now carries its own gradient and both glyphs move as one strip.
- **Compact clock faces fill their box** (digital ~1.6× larger in a 5-column card; Nixie and analog larger too).
- **Now playing:** artwork as tall as the card; tapping the card opens a large popup player over the dashboard (blurred
  artwork, seek, big controls, volume, "open the full player"); tapping outside closes it.
- **Energy:** today's total from Home Assistant statistics of the month sensor (or local samples) when there is no
  today sensor; the history chart is backfilled from those statistics; the card shows Today, This month, Last month
  and AC today plus a small house/AC chart with a legend.

Air purifier (Xiaomi Smart Air Purifier 4 Compact via Xiaomi Home):
- Settings › Home Assistant › Find purifier: the server groups entities through Home Assistant's device registry and
  maps the roles (power switch, mode select, favourite-level number, PM2.5, filter life/days, screen brightness,
  child lock, beeper, fault, reset-filter button); the mapping is saved and does not count against the 12 entities.
- Smart home tile: PM2.5 coloured by US EPA band, mode, power switch; tap opens a full-screen panel (PM2.5 gauge and
  band, power, Auto/Sleep/Manual, fan speed (switches to Manual), filter life with two-tap reset, child lock, beeper,
  screen Off/Dim/On). Commands are optimistic and pushed back live; `/api/ha/purifier/action` (control role).

Eighth feedback round:
- **Swipe up from the bottom edge** opens the launcher from any full-screen view (anywhere on the clock screen).
- **Watch dial** for both analog faces: sunburst dial, steel bezel, faceted luminous indices, date window, and hands
  that glide continuously (hour, minute and seconds each one CSS animation; no per-frame work).
- **Energy views by hour / day / month** with kWh above each bar and a period total. Local samples (now also hourly,
  72 h kept; days kept ~13 months) are merged with Home Assistant's own hourly / monthly statistics of the month and
  AC sensors; the month sensors are authoritative for this and last month. Fixed bars under 1 kWh rendering part-empty.
- **Energy card chart** is configurable (Settings › Dashboard layout › Energy chart: Hour = last 24 h, Day = last
  14 days). No numbers on the bars; a value line above the chart shows the selected bar (latest by default, tap any bar)
  with its AC share.

Push agents:
- The agent now **connects out** to Chrono Desk (`POST /api/infra/agent/report` every ~15 s) instead of being polled;
  no open port on the monitored machine. Per-machine token created in Settings › Servers (shown once, stored as a
  SHA-256 hash, recreating revokes); silent > 90 s = unreachable; restarts are queued and delivered in the next reply
  (still double allow-listed). Pull mode remains for existing setups. *(Superseded below: pull mode, systemd and
  service restarts removed.)*
- Container image `ghcr.io/baremetal-core/chrono-agent` (amd64/arm64/armv7, non-root, read-only host mounts) built by
  `.github/workflows/agent-image.yml`, with `agent/compose.yaml` (`restart: unless-stopped`); systemd unit updated
  for push mode (`Restart=always`). Verified locally: process and container both report host metrics end to end.
- Simpler setup: `docs/AGENT-RUNBOOK.md` (build/upload, install Docker, token, run, maintenance) and
  `sudo scripts/agent-token.sh NAME`, which adds the machine, creates its token through the server's local API
  (temporary admin pairing, always revoked) and prints a complete `docker run` command with the Caddy root CA
  embedded (`CHRONO_AGENT_CA_B64`). Verified: script output run as-is reports metrics; failed runs leave no pairing.
- Docker only: the pull-mode agent (port 9101, `provider: "agent"`, typed-in tokens), the systemd unit, service
  health and service restarts are removed (a container cannot see the host's systemd). Saved `agent` machines load as
  `push` and only need a token. The token route returns the full `docker run` line (Caddy root from its admin API on
  127.0.0.1:2019; `.local` names mapped to the LAN IP), shown in Settings › Servers with a Copy button and printed by
  `agent-token.sh`. The embedded CA is added to the system CAs, so Tailscale/public certificates keep working.
  "This server" (falcon) stays built in.

Dashboard round (Docker agents in use):
- **Now playing:** buttons no longer grey out while a command is sent (that dimming read as the card flashing);
  play/pause flips at once, artwork colours are cached and the previous art stays until the next has loaded, and a
  source that drops out for a moment keeps the card for 4 s instead of blinking to "nothing playing".
- **Infrastructure:** one or two machines get a tile each (CPU/RAM/disk bars with values, temperature, ↓/↑ rates,
  uptime, load); three or more get aligned full-width rows with the same readings (network/uptime drop out on narrow
  or short cards). No more empty gap between name and readings.
- **Smart home card:** no switches on the dashboard (the tile colour is the state; icon toggles, body opens the panel);
  bigger names and readings. The Smart home app keeps its switches.
- **Swipe up anywhere** on a dashboard that fits the screen opens the launcher (not from sliders/inputs or while a popup
  is open); the bottom-edge gesture still works when the dashboard scrolls.
- **Date** as a small calendar page beside the weekday and month/year.
- **Quote of the day** in the top bar: ZenQuotes (server-side, daily, cached) alternating every 45 s with the
  proverb of the day; Settings › Display › Quote of the day (per display).
- **Card gradients:** eight presets chosen per card in Settings › Dashboard layout; *Mix* gives every card a different
  one (press again for another combination), *Default* restores the widgets' own colours. Night mode still flattens.
- Verified with screenshots at 1920×1280 and 1920×1080 (demo and live data), swipe-up via pointer drag, 3 new tests.

Calendar, energy comparison, volume and infrastructure charts:
- **Energy "vs last month"** now compares this month so far with last month up to the same day and time
  (days 1…d−1 plus the elapsed share of day d; all of last month if it is shorter); no figure when a day is missing.
  Before, it compared with the whole of last month and always showed a large drop early in the month.
- **Calendar** redesigned after Google Calendar: Month (event chips, "+N more", lunar dates, holidays, days of
  adjacent months), Week (hour grid, overlapping events side by side, all-day row, red now-line) and Schedule views,
  a day panel, one colour per calendar (in Settings order). **Sync:** displays re-read every 2 minutes and the server
  caches 2 minutes (was 5 + 5); the bar shows "Synced HH:MM" (amber when older than 10 min, red offline/failing) and a
  Sync button that makes Home Assistant refresh the calendars from Google/CalDAV now.
- **Volume** in the player popup: the whole pill is the touch target (the old 14 px bar clipped its enlarged hit
  area), knob and value, the bar follows the finger, one request in flight with the latest value only, and the
  dragged value is kept until the player confirms.
- **Infrastructure app**: one chart per metric (CPU, RAM, temperature, network ↓, network ↑) with current value,
  min/avg/max, y-axis scale and time axis, tap/drag readout, and a 1 h / 6 h / 24 h range.

Follow-up:
- Tapping the date or the next-appointment card in the clock card opens the Calendar. The next appointment is a small
  card in its calendar's colour: "in 25 min · 09:00", "Now · until 10:30" or "Tomorrow · 09:00", and "+N more" today.
- ISO week numbers are back (month view column, week view corner).
- Energy %: last month's missing days (history before Home Assistant had statistics) are filled from last month's
  total (exact in sum, approximate per day); the tooltip shows "≈" then. Before, a missing day hid the figure.
- Seeking keeps the bar at the new position (advancing while playing) until the player confirms, instead of jumping
  back to the old position for a moment; seeks are never dropped while another command is in flight.
- RAM, swap and disk also in GB ("3.1 / 7.7 GB") in the Infrastructure app and the dashboard tiles (rows: tooltip).
  Sent by agent 4 (memUsed/memTotal/swapUsed/swapTotal/diskUsed/diskTotal), node_exporter and this server; older
  agents still show percentages only until updated (`docker pull` + run again).

- **Change colours** (Settings › Dashboard layout, per display): a new gradient mix every 15 min / 1 h / 6 h / day
  (local time, so daily turns at midnight), crossfading over 2 s (the gradient colours are registered CSS
  properties); the layout's saved colours stay unchanged. **Weather** can now be 3 columns wide.

Issue cleanup (2026-12-04):
- **New clock faces (#6):** *Departure board* (split-flap tiles that flap and ripple when a character changes: time,
  date, lunar date, weather, next appointment), *Time in words* ("tám giờ / năm mươi sáu phút / sáng", English too;
  spoken Vietnamese numbers: mốt, tư, lăm), *Scenic* (animated aurora, sky with the sun on its daily arc and drifting
  clouds, or synthwave; Auto = sky by day, synthwave in the evening, aurora at night). All in Mix; the dashboard's
  compact clock maps them to flip/digital.
- Closed without doing (owner's decision): scrolling banner and photo slideshow (#6), the DeX on-device validation
  (#7), and the remaining manual drills on falcon (#5, #14). Evidence that was available: falcon has run the current
  release since 2 Dec 12:23 with 0 restarts and ~78 MB memory; nightly backups ran 2–4 Dec; healthcheck timer every
  minute, no failures logged.

- **macOS agent:** agent 5 runs natively on Macs (Docker there only sees its Linux VM): CPU via host_statistics,
  memory as Activity Monitor counts it (app + wired + compressed), swap, data-volume disk, en* network, uptime, load
  and battery (also Linux laptops via /sys/class/power_supply). Installed per user under launchd by
  `agent/install-macos.sh`, which falcon serves with the agent and CA embedded; `agent-token.sh --macos` and Settings
  print the one-line command. Battery shown on the dashboard and in the app (laptop icon). Parser tests run in CI;
  not yet run on a real Mac.

## Dependencies and safeguards

Visual foundation precedes live dashboard integrations and customization. Authentication precedes
remote actions and companion transport. Reliability validation follows implementation. Preserve existing
configuration and device-local preferences, never expose HA credentials, and distinguish missing or stale
data from measured values. The Android companion is subject to a feasibility decision. The DeX correction
remains an opt-in per-device setting, not a global layout assumption.
