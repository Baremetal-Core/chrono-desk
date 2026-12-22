# Chrono Desk Companion (Android)

Shows what the phone is playing (Spotify, YouTube Music, podcasts… any app with a media session) on the Chrono
Desk dashboard and lets the display control it. Built for the Galaxy Note 20 that runs the display in DeX, but
works on any Android 8+ phone on the same network.

**Status:** compiles in CI (`.github/workflows/android.yml`, artifact `chrono-desk-companion-debug`). Not yet
tested on a device.

## How it works

- `MediaBridge` is a `NotificationListenerService`. Android requires notification access to call
  `MediaSessionManager.getActiveSessions`; the app ignores notifications themselves and reads only media
  sessions: title, artist, album, artwork (scaled to 800 px), position, duration, supported actions, volume.
- It posts all sessions to `POST /api/media/companion/state` (debounced, plus a 30 s heartbeat) and keeps
  `GET /api/media/companion/commands` (Server-Sent Events) open; commands (`play`, `pause`, `toggle`, `next`,
  `previous`, `seek`, `volume`) go to that app's `MediaController.TransportControls`.
- Authentication: a one-time pairing code gives the app its own revocable credential (bearer token; the server
  stores only a hash). Revoke it in Settings › Devices & access like any display.
  Reinstalling the app and pairing again with the same phone name takes over the existing entry (new credential,
  old one revoked) instead of adding a duplicate; admin entries are never taken over.
- HTTPS with Caddy's internal CA: the app trusts user-installed CAs (`network_security_config.xml`), so install
  the Chrono Desk root certificate on the phone first (docs/TRUST-CERTIFICATE.md).

## Install

1. Download the APK from the latest "Android companion" workflow run (Actions › artifacts), or build it:
   `gradle -p android assembleDebug` (JDK 17 + Android SDK; Android Studio works too).
2. Install it (allow "install unknown apps" for your browser/file manager).
3. On an admin display: Settings › Devices & access › Create pairing code (role *Control*), or on the server
   `sudo scripts/pair.sh --role control`.
4. Open the app, check the server address (CI builds pre-fill the repository variable `COMPANION_DEFAULT_SERVER`,
   e.g. the Tailscale address `https://falcon.<tailnet>.ts.net`), enter the phone's name and the code, tap **Pair**.
5. Tap **Grant notification access**, enable *Chrono Desk Companion*.
6. Samsung: Settings › Apps › Chrono Desk Companion › Battery › **Unrestricted**, otherwise One UI may stop the
   listener in the background.

## Changing the address (home ↔ Tailscale)

The credential belongs to the server, not to an address. Edit **Server**, leave the code empty and tap
**Save address**: the app checks that the new address knows this phone (`GET /api/auth/me`) and keeps the pairing.
A pairing code is only needed to pair again (**Re-pair** appears once a code is typed).

If the saved address stops answering (e.g. `falcon.local` while Tailscale's DNS is on, or away from home), the app
tries the built-in default address with the same credential and switches to it when that works. The status lines
show whether the phone is actually reporting (`✓ Reporting … (last 12 s ago)` or the last error, such as
`can't find …ts.net`: turn on Tailscale with *Use Tailscale DNS*). After pairing or an update, the app also asks
Android to restart the media service if it is not running.

## Updates

Every build of `main` is signed with one permanent key (CI secrets `ANDROID_KEYSTORE_BASE64` and
`ANDROID_KEYSTORE_PASSWORD`; keep a backup of the keystore, losing it means uninstalling once) and published as the
GitHub release `companion-latest`. The app checks it when opened: **Check for update** becomes **Install update**,
Android asks for confirmation (and, the first time, to allow installs from this app). Updates keep the pairing and
server address. Builds without the CI key (local `gradle`) use the debug key and cannot update over a CI build.
The installer's result is shown in the app (`Update installed.` or `Update failed: <reason>`). If the in-app update
does not go through, **Download update in browser** fetches the same APK; installing it with Android's installer
updates in place too (same key) and shows any error itself.

## Limits

- Apps without a media session (some browsers' web players) are not visible.
- Artwork and position are whatever the app publishes; some apps omit duration (then no seek bar).
- If notification access is revoked or the app is force-stopped, the phone stops reporting and Chrono Desk drops
  it after 3 minutes; the rest of the dashboard is unaffected.
