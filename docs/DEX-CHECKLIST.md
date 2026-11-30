# Samsung DeX verification checklist

Automated tests cover the logic; rendering performance, wake lock and long-run stability must be verified on the real
Note 20 + 10.5" display. Record results in the linked issue.

## Setup
- [ ] Caddy internal CA root installed on the phone (Settings → Security → Encryption & credentials → Install a certificate → CA certificate)
- [ ] `https://<host>` opens without warnings in Chrome; "Install app" / add to home screen, launch fullscreen
- [ ] Pair it: `sudo scripts/pair.sh` on the server → Settings → Devices & access → code; Settings banner disappears
- [ ] Smart Home shows "Live"; switching a device in the HA app updates the tile within ~1 s; a tile tap shows "Sending…" then the new state
- [ ] Dashboard fills the screen without scrolling; text is readable from desk distance (compare `?mock=demo`)
- [ ] If DeX stretches 16:9 onto the 3:2 panel, Settings → Screen & power → Display correction → "DeX 16:9 → 3:2" makes circles round; leave it on Default on other devices. Check the "Roundness test" circle right below; if it is still not round, choose "Custom" and adjust the vertical factor until it is

## Touch
- [ ] Dashboard: tapping each card opens its app; dock buttons and the header grid button work; swiping does not open the card under the finger
- [ ] Immersive clock: swipe up opens the launcher; swipe down returns to the dashboard
- [ ] Launcher tiles open/close apps; back button and "Dashboard" button work
- [ ] Calendar month swipe, day tap card; Home tiles toggle; Settings controls are comfortably tappable

## Dashboard
- [ ] Dashboard scrolls never in landscape; all five cards readable from desk distance; each theme looks right
- [ ] Tap tiles: Home Assistant toggles show "Sending…" then the new state within ~1 s
- [ ] Now playing: Android companion shows the phone's player; play/pause/next from the display work
- [ ] Infrastructure: machines show correct status; Wake-on-LAN wakes a real machine
- [ ] Automatic modes (if enabled): dashboard → clock after idle; Media mode opens when playback starts

## Animation (use Settings → Animation → preview, and real minute changes)
- [ ] Balanced: flip clock holds ≥ 55 FPS during minute/hour flips (System app shows FPS; or Chrome `chrome://inspect` → Rendering → FPS meter)
- [ ] Cinematic: same, including midnight cascade and calendar page flip (month-end, year-end, leap day)
- [ ] Minimal is clearly lighter; no visible tearing/flicker at flip start/end
- [ ] Second hand / minute bar stay in sync with a reference clock after 1 h

## Power / display
- [ ] Always On: System app → Wake lock "Held"; screen does not dim after DeX timeout
- [ ] Auto Sleep: after the configured idle time the screen goes black and wake lock is released; touch wakes it
- [ ] System Default: no wake lock requested; DeX timeout applies
- [ ] Switching apps / locking the phone / returning re-acquires the wake lock
- [ ] Night mode schedule switches palette at the configured times; pixel shift visible every ~3 min (±7 px)

## Resilience
- [ ] Stop the server: clock keeps running; header shows "Reconnecting…" within seconds; cached data stays; it recovers by itself when the server returns
- [ ] Turn Wi-Fi off/on: Network = Offline → Online, no reload needed
- [ ] Reload the page: restores face, settings and shared config
- [ ] Kill Home Assistant: tiles show "Unavailable" and recover

## Soak (24–72 h)
- [ ] `scripts/soak.sh` on the Pi: server RSS and FDs flat
- [ ] System app: JS heap flat (no steady climb); FPS unchanged after 24 h (reference: a 6-minute headless soak of
      272 app switches plateaued at ~8 MB heap with flat DOM nodes/listeners; idle dashboard ≈ 1 % of a core)
- [ ] Clock still correct after a day change, a DST/zone change if applicable, and a Chrome restart
