# chrono-desk Runbook

Operations guide for running chrono-desk on a **Raspberry Pi 5 (Ubuntu Server, aarch64)**, shown on a
Samsung Galaxy Note 20 in DeX (Chrome). Commands assume you are on the Pi over SSH. Script `--help`
output is the authority on flags.

## 1. Architecture, ports, paths

```
Chrome (DeX) ──https://chrono.lan──▶ Caddy :443 (tls internal) ──▶ chrono-desk (Node 22, Fastify) 127.0.0.1:8080
Remote device ─tailnet─▶ tailscale serve :8443 ──────────────────▶ 127.0.0.1:8080
                                                                    ├─ serves apps/web/dist (SPA)
                                                                    ├─ /api/*  (config, weather, HA proxy, system)
                                                                    └─ /var/lib/chrono-desk (config, secrets, weather cache)
```

| Item | Value |
| --- | --- |
| App server | `127.0.0.1:8080` (loopback only; never expose directly) |
| Public HTTPS | Caddy `:443` and `:80` (redirect), hostname e.g. `chrono.lan` |
| Tailscale serve | `:8443` on the tailnet (443 is taken by Caddy; see §9) |
| Service / user | `chrono-desk.service`, system user `chronodesk` (no shell) |
| Install root | `/opt/chrono-desk/` with `releases/<timestamp>/` and symlink `current` |
| Data | `/var/lib/chrono-desk/` (`config.json`, `secrets.json` 0600, `devices.json` 0600, `pairing-codes.json` 0600, `weather-cache.json`) |
| Env file | `/etc/chrono-desk/chrono-desk.env` (0640 `root:chronodesk`) |
| Backups | `/var/backups/chrono-desk/chrono-desk-<timestamp>.tar.gz` (0600) |
| Caddy config / CA | `/etc/caddy/Caddyfile`, `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt` |
| Timers | `chrono-desk-healthcheck.timer` (1 min), `chrono-desk-backup.timer` (daily 03:30) |
| Runtime | System Node 22 from NodeSource (`/usr/bin/node`). **No nvm in production.** |

The server is a single bundled file (`apps/server/dist/index.js`) with no `node_modules` at runtime.
Each release contains `apps/server/dist`, `apps/server/package.json`, `apps/web/dist`, `scripts/`, `deploy/`.

## 2. First install

Prerequisites: Ubuntu Server 24.04 (or similar) on the Pi, SSH access, a hostname for the app that
resolves to the Pi on your LAN (router DNS record, Pi-hole/dnsmasq entry, or `/etc/hosts` on clients).
Avoid `.local` names: Android Chrome does not resolve mDNS reliably.

```bash
git clone https://github.com/Baremetal-Core/chrono-desk.git ~/chrono-desk && cd ~/chrono-desk
sudo ./scripts/install.sh chrono.lan
```

`install.sh` does, idempotently: apt packages → Node 22 (`install-node.sh`) → user `chronodesk` and
directories → env file (kept if present) → systemd units and timers → Caddy from the official apt repo
with the Caddyfile for your hostname → first deploy (build, release, restart, healthcheck) → enables the
timers → healthcheck including `https://<host>/api/health`.

Then:

1. Install the Caddy root CA on the Android device (§10).
2. Pair the display as admin: `sudo ./scripts/pair.sh`, then enter the code in Settings → Devices & access (§7.5).
   Until then the display is read-only.
3. Optionally set `HA_TOKEN` in the env file (§7.3) or enter it in the app's Settings.
4. Run `sudo ./scripts/doctor.sh --public-host chrono.lan` and confirm no FAIL lines.
5. Optional remote access: §9.

Building on the Pi needs a few minutes and ~1 GB RAM. To build elsewhere instead, create a tarball on a
dev machine (`pnpm install --frozen-lockfile && pnpm build`, then
`tar -czf release.tar.gz apps/server/dist apps/server/package.json apps/web/dist scripts deploy`) and run
`sudo ./scripts/install.sh chrono.lan --tarball release.tar.gz`.

## 2a. Upgrading to the command-center redesign

The redesign keeps `config.json`, `secrets.json` and every display's local settings; new keys get defaults.
What changes for you:

1. Deploy as usual: `cd ~/dev/repos/chrono-desk && git pull && sudo ./scripts/deploy.sh`.
2. **Displays become read-only until paired.** Run `sudo ./scripts/pair.sh`, then on the Note 20 open
   Settings → Devices & access, enter the code. Pair other displays from there (role Control or Admin).
3. Optional setup on the admin display: Settings → Home Assistant (now up to 12 entities incl. sensors, names,
   icons), Calendar, Media sources, Servers, Energy, Dashboard layout.
   Energy is hidden until Settings → Energy → "Show energy" is switched on (it reads Home Assistant
   power/energy sensors, e.g. Hunonic meters).
4. Optional: install `agent/` on other machines (§7.6) and the Android companion (`android/README.md`).
5. Check: `scripts/healthcheck.sh`, the dashboard header says "Trực tuyến"/"Online", Smart Home shows "Live".

Rollback (`sudo ./scripts/rollback.sh`) still works; `devices.json` is simply ignored by older releases.

## 3. Deploy a new version

```bash
cd ~/chrono-desk && git pull --ff-only
sudo ./scripts/deploy.sh
```

Builds as your user (`pnpm install --frozen-lockfile`, `pnpm build`), rsyncs into
`/opt/chrono-desk/releases/<timestamp>`, swaps `current` atomically, restarts, waits up to 30 s for
`/api/health`, and **automatically rolls back** to the previous release if the check fails (exit 1, the
failed release is kept for inspection). Only the newest 5 releases are kept.

Browsers pick up the new web build because `index.html` and `sw.js` are served `no-cache`; hashed assets
are immutable. If a kiosk looks stale, reload once (or see §10 step 7).

## 4. Rollback

```bash
sudo ./scripts/rollback.sh --list        # releases, current marked *
sudo ./scripts/rollback.sh               # previous release
sudo ./scripts/rollback.sh --to 20261127-214500
```

Config in `/var/lib/chrono-desk` is untouched by deploys and rollbacks.

## 5. Backup and restore

The timer runs `backup.sh` daily (keeps 14). Archives contain `config.json`, `secrets.json` and `devices.json`
(so they contain the HA token and the hashed display credentials: keep `/var/backups/chrono-desk` at 0700 and
copy it off-box only encrypted). Restoring keeps paired displays paired.

```bash
sudo ./scripts/backup.sh [--keep N] [--dir DIR]
sudo ./scripts/restore.sh --list
sudo ./scripts/restore.sh --yes                              # newest archive
sudo ./scripts/restore.sh --yes /var/backups/chrono-desk/chrono-desk-20261127-033000.tar.gz
```

`restore.sh` refuses to run without `--yes`, takes a safety backup first, stops the service, restores,
fixes ownership/modes, starts and health-checks. Restore after a fresh `install.sh` to migrate to a new Pi.

## 6. Routine maintenance

**Weekly (2 min)**

- `./scripts/status.sh` — service active, no restarts counter growth, temperature < 70 °C, disk < 80 %.
- `sudo ./scripts/doctor.sh` — no FAIL.
- `./scripts/logs.sh -e --since "7 days ago"` — skim errors.
- Glance at the display: clock correct, weather not marked stale.

**Monthly (10 min)**

- `sudo apt-get update && sudo apt-get upgrade` (reboot if kernel updated; the service and timers return on boot).
- `git pull && sudo ./scripts/deploy.sh` for app updates.
- Verify a backup restores: `sudo ./scripts/restore.sh --list`, extract one with `tar -tzf`.
- `sudo journalctl --vacuum-time=30d` if the journal is large (`journalctl --disk-usage`).
- Check Tailscale key expiry in the admin console; update Tailscale (`sudo apt-get upgrade tailscale`).

**Quarterly / yearly**

- Run a soak test (§13) after major changes.
- Caddy root CA expiry check (§7.4) — roughly every 10 years, but verify the date once a year.
- Review the Node 22 LTS end-of-life date (§7.1).

## 7. Procedures

### 7.1 Upgrading Node

`install-node.sh` is idempotent and installs from the NodeSource apt repo:

```bash
sudo ./scripts/install-node.sh --major 22     # no-op if 22 is installed; use --major 24 for the next LTS
node -v
sudo systemctl restart chrono-desk && ./scripts/healthcheck.sh
```

Minor/patch updates arrive via `apt-get upgrade`; restart the service afterwards. For a new major: test
`pnpm test` on a dev machine first, update `.nvmrc`/`engines`, deploy, and keep the previous release for rollback.

### 7.2 Changing hostname or Caddy config

```bash
sudo ./scripts/install.sh new-name.lan     # rewrites /etc/caddy/Caddyfile (a .bak.<time> is kept)
```

The new name needs DNS, and the leaf certificate is issued automatically by the same internal CA, so
devices that already trust the CA keep working.

### 7.3 Rotating the Home Assistant token

1. In HA: Profile → Security → Long-lived access tokens → create a new token, then delete the old one.
2. Either set it in the app (Settings → Home Assistant; stored in `/var/lib/chrono-desk/secrets.json`, 0600)
   **or** in the env file:
   ```bash
   sudoedit /etc/chrono-desk/chrono-desk.env     # HA_TOKEN=...
   sudo systemctl restart chrono-desk
   ```
   `HA_TOKEN` in the env file wins over `secrets.json`.
3. Verify: `curl -s http://127.0.0.1:8080/api/ha` → `"error":null`. The token is never returned by any API or logged.
4. Remove old copies: older backups contain the old token; delete them if it was compromised.

### 7.4 Caddy internal CA / certificate rotation

- Leaf certs (short-lived) renew automatically; nothing to do. Check with `sudo ./scripts/doctor.sh`.
- Check root expiry:
  `sudo openssl x509 -in /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt -noout -enddate`
- To rotate the **root** (expiring, or key leaked): stop Caddy, delete
  `/var/lib/caddy/.local/share/caddy/pki/authorities/local/`, start Caddy (a new CA is generated), export the new
  `root.crt` and install it on every device (§10), removing the old one under Settings → Security → View
  security certificates → User.
- Back up `/var/lib/caddy/.local/share/caddy/pki` if you do not want to re-enrol devices after reinstalling the Pi.

### 7.5 Pairing displays and access control

Anyone who can reach the server can **view** the dashboard. Changing anything needs a paired display:

| Role | Can |
| --- | --- |
| *(unpaired)* | View dashboard, weather, calendar, Home Assistant states; change this display's own look (face, theme…) |
| Control | Also switch Home Assistant devices (toggle, brightness, temperature, mode) |
| Admin | Also change shared settings, Home Assistant/calendar setup, pair, rename, promote and revoke displays |

```bash
sudo ./scripts/pair.sh                 # one-time code for an admin display (valid 10 min, single use)
sudo ./scripts/pair.sh --role control  # for a display that should only control devices
```

Enter the code on the display: Settings → Devices & access → Pairing code. The display then keeps a
long-lived credential in an httpOnly cookie (only its hash is stored, in `devices.json`). From an admin
display, the same screen creates codes for more displays, changes roles and revokes displays.

- **Lost or replaced phone**: revoke it from another admin display, or delete its entry from
  `/var/lib/chrono-desk/devices.json` and restart the service.
- **No admin left** (e.g. cleared browser data): `sudo ./scripts/pair.sh` again; it works without any admin.
- **Clearing site data in Chrome** removes the credential: pair the display again and revoke the old entry.
- Ten wrong codes within 10 minutes block pairing for 10 minutes.
- State-changing requests require the `X-Chrono-Desk: 1` header and a same-origin `Origin`; scripts using the
  API need a paired cookie too (pair once with curl: `POST /api/auth/pair {"code","name"}`).

### 7.6 Monitoring other machines

1. For CPU/memory/disk/temperature, run the agent in Docker on the machine. It connects out to Chrono Desk, so no
   port has to be open: **[AGENT-RUNBOOK.md](AGENT-RUNBOOK.md)** (`sudo ./scripts/agent-token.sh NAME` prints the full
   `docker run` command). Or point Chrono Desk at an existing `node_exporter` / Home Assistant sensors, or just use
   reachability (TCP port, HTTP URL).
2. Reachability-only machines: Settings → Servers (admin display) → Add machine. Use a fixed IP or a hostname the
   server resolves.
3. "Powered off" needs proof: set *HA power entity* (smart plug, UPS outlet…). Without it a machine that does not
   answer is shown as *unreachable*.
4. Wake-on-LAN: enable it in the machine's BIOS/NIC (`ethtool -s eth0 wol g`), enter the MAC and the subnet
   broadcast. The Chrono Desk server must be on the same LAN (packets do not cross routers or Tailscale).
5. Restarting a service: see `agent/README.md` (double allow-list, admin only, confirmation).

History is kept in memory for 24 h and starts empty after a restart.

## 8. Home Assistant, weather and clock behaviour

The clock UI works offline. Weather refreshes every 15 min (retry back-off 1 min doubling up to 15 min),
the server serves its cache marked `stale` after 30 min or after a failed attempt, and persists it across restarts.
HA is polled only on demand (2 s server-side cache shared by all clients).

## 9. Tailscale serve (remote access)

Install Tailscale once (`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`) and enable
HTTPS certificates for the tailnet in the admin console (DNS → HTTPS Certificates).

Caddy already owns port 443 on the Pi, so publish the app on **8443** of the tailnet to avoid a port clash:

```bash
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8080
tailscale serve status                          # shows https://<pi>.<tailnet>.ts.net:8443 -> 127.0.0.1:8080
sudo tailscale serve --https=8443 off           # remove this one mapping
sudo tailscale serve reset                      # remove all serve config
```

Open `https://<pi>.<tailnet>.ts.net:8443`. This is tailnet-only (not `funnel`, which would publish to the
internet; never enable funnel). Tailscale certificates are publicly trusted, so no CA install is needed there.
If you prefer standard 443 on the tailnet, bind Caddy to the LAN address only (`bind 192.168.x.y` inside the site
block) and use `--https=443`. `tailscale serve` config persists across reboots; `doctor.sh` checks it.

## 10. Samsung DeX / Chrome kiosk notes

1. **Install the Caddy root CA** on the Note 20: copy `root.crt` from
   `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt` (see header of `deploy/Caddyfile`), then
   Settings → Security and privacy → More security settings → Encryption & credentials → Install a certificate →
   CA certificate → pick the file. Restart Chrome. Chrome on Android only trusts user CAs installed this way.
2. **HTTPS is mandatory for Wake Lock**: the Screen Wake Lock API needs a secure context (HTTPS or localhost).
   Plain `http://chrono.lan` will silently fall back to "system default" display timeout.
3. In Chrome open `https://chrono.lan` → ⋮ → *Add to Home screen* / *Install app* (PWA) for a chrome-less window.
4. In DeX, open the app window and maximise it; use F11 / the window fullscreen button for true fullscreen.
5. Keep the phone powered; in Settings → Display set screen timeout generously and exclude Chrome from battery
   optimisation (Battery → Background usage limits → Never sleeping apps).
6. DeX display standby is controlled by the OS, not the web app. Choose the wake-lock policy in the app's
   Settings (Always on / Auto sleep / System default). Wake locks are released when the tab is hidden and the
   app re-acquires them when it becomes visible.
7. Stale UI after a deploy: pull-to-refresh or Chrome ⋮ → Reload; if a service worker is stuck: Chrome → Site settings
   → chrono.lan → Clear & reset.

## 11. Monitoring

- `chrono-desk-healthcheck.timer` runs every minute; after **3 consecutive failures** it restarts the service
  (state in `/run/chrono-desk-health/state`). Inspect: `systemctl list-timers 'chrono-desk*'`,
  `journalctl -u chrono-desk-healthcheck`.
- `systemctl status chrono-desk` shows `NRestarts`; a growing count means a crash loop (`logs.sh -e`).
- `GET /api/system` gives temperature, memory, disk and uptime (the System app shows it).
- External uptime monitor (optional): point it at `https://<host>/api/health` or the tailnet URL.

## 12. Logs

```bash
./scripts/logs.sh                      # last 100 lines
./scripts/logs.sh -f                   # follow
./scripts/logs.sh -s "1 hour ago" -e   # errors only, since 1 hour ago
./scripts/logs.sh --caddy -n 200       # Caddy
```

Logs are JSON (pino) in the journal; `authorization` headers are redacted and the HA token is never logged.

## 13. Soak test

Goal: prove memory and file descriptors stay flat over 24-72 h (writing-block §12).

```bash
sudo ./scripts/soak.sh --out ~/soak-$(date +%F).csv --interval 60 --duration 259200   # 72 h; Ctrl-C to stop early
# or in the background:  sudo systemd-run --unit chrono-soak ./scripts/soak.sh --out /var/tmp/soak.csv
```

Columns: `timestamp,pid,rss_kb,fds,threads,load1,cpu_temp_c,mem_used_bytes,uptime_sec,health_ms`.
Pass criteria: RSS plateaus (< ~150 MB and no monotonic climb after the first hours), `fds` and `threads`
constant, `health_ms` < 100, no restarts (`NRestarts=0`), CPU temp stable. Quick look:
`awk -F, 'NR>1{print $3}' soak.csv | sort -n | sed -n '1p;$p'`. Also keep the display client open the whole time
and watch the DeX browser's memory (Chrome `chrome://memory-internals` or `adb shell dumpsys meminfo`).

## 14. Troubleshooting matrix

| Symptom | Likely cause | Check / fix |
| --- | --- | --- |
| Browser: "connection not private" on DeX | Caddy root CA not installed / expired | §10 step 1; `doctor.sh` shows cert expiry |
| `ERR_NAME_NOT_RESOLVED` for `chrono.lan` | No DNS record for the hostname | Add router DNS entry or use the Pi's IP + `hosts`; `getent hosts chrono.lan` |
| Clients hang on https (ping works) | Firewall (`ufw`) drops 80/443 from the LAN | `sudo ufw allow from 192.168.1.0/24 to any port 80,443 proto tcp` (the installer does this when ufw is active) |
| 502 Bad Gateway from Caddy | App down or wrong port | `systemctl status chrono-desk`; `curl 127.0.0.1:8080/api/health`; `logs.sh -e` |
| Service restarts every few seconds | Crash on start (bad env, port in use, missing dist) | `logs.sh -n 50`; `ss -ltnp 'sport = :8080'`; `ls /opt/chrono-desk/current/apps/server/dist` |
| `deploy.sh` rolled back | New build unhealthy | `logs.sh -e`; fix; redeploy. Failed release dir remains for inspection |
| Home tab: "HTTP 401: the access token was refused" | HA token wrong/revoked | §7.3 |
| Home tab: "Home Assistant is unreachable" / timeout | HA down, wrong URL, network | `curl -sS -m4 <ha-url>/api/ -H "Authorization: Bearer …"` from the Pi (do not paste tokens into shared logs) |
| Weather shows "stale" | Open-Meteo unreachable for > 30 min | `curl -sS https://api.open-meteo.com/v1/forecast?latitude=0&longitude=0`; DNS/time; `logs.sh -s "1 hour ago"` |
| Weather 503 on first start | No cache and no network | Fix network; it fills within a minute of connectivity |
| Clock wrong by seconds/minutes | NTP not synchronised | `timedatectl`; `sudo timedatectl set-ntp true`; `systemctl status systemd-timesyncd` |
| Wrong timezone | System tz vs app tz | App tz is in Settings (shared config); OS: `sudo timedatectl set-timezone Asia/Ho_Chi_Minh` |
| Screen turns off in DeX | Wake lock not granted (HTTP, or policy ≠ Always on) | Use HTTPS (§10); check Settings → Display; battery optimisation |
| Settings revert after reload | PUT /api/config rejected (400) | Browser devtools network tab; `logs.sh`; check disk space |
| "this display is not paired" / saving fails with 401 | Display not paired (or its credential was revoked/cleared) | §7.5: `sudo scripts/pair.sh`, Settings → Devices & access |
| "requires the admin role" (403) | Display paired as Control | Promote it from an admin display, or pair again with `pair.sh` |
| Pairing: "too many attempts" | 10 wrong codes in 10 min | Wait 10 minutes; create a fresh code |
| Machine always "unreachable" | Wrong host/port, firewall on the machine, or it really is off without a power entity | From the Pi: `nc -vz <host> <port>`; `curl -H "Authorization: Bearer …" http://<host>:9101/metrics` |
| Machine shows "agent: HTTP 401" | Token in Chrono Desk ≠ `/etc/chrono-agent/token` | Paste the token again (Settings → Servers) |
| Push machine "agent has not connected yet" / "agent silent" | Agent stopped, wrong server address, untrusted certificate, or token replaced | `docker compose logs` or `journalctl -u chrono-agent` on the machine: it says which (`HTTP 401` = create a token again; `CERTIFICATE_VERIFY_FAILED` = set `CHRONO_AGENT_CA`) |
| Wake-on-LAN does nothing | WoL off in BIOS/NIC, wrong MAC, or broadcast not reaching the subnet | `ethtool <if> \| grep Wake-on` on the machine (want `g`); use the subnet broadcast (e.g. `192.168.1.255`) |
| Energy: "no statistics for the energy sensor" | Sensor lacks `state_class: total(_increasing)` or HA recorder excludes it | HA → Developer tools → Statistics; use a utility meter / energy sensor that appears there |
| Smart Home shows "Polling" instead of "Live" | HA WebSocket down (HA restarting, token refused, proxy blocks WebSocket) | `logs.sh -s "10 min ago" \| grep -i websocket`; states still update every 3 s via REST |
| `EACCES` writing config | Wrong ownership of data dir | `sudo chown -R chronodesk:chronodesk /var/lib/chrono-desk`; `chmod 600 …/secrets.json` |
| Pi hot / throttled | Poor cooling | `vcgencmd get_throttled`; `status.sh` temperature |
| `tailscale serve` unreachable | HTTPS certs not enabled / wrong port | `tailscale serve status`; §9 |

## 15. Incident procedures

**Service down**

1. `./scripts/status.sh` then `./scripts/logs.sh -e -n 100`.
2. `sudo systemctl restart chrono-desk && ./scripts/healthcheck.sh`.
3. Still failing right after a deploy → `sudo ./scripts/rollback.sh`.
4. Still failing → `sudo ./scripts/doctor.sh`; check disk (`df -h`), memory (OOM: `journalctl -k | grep -i oom`).

**Caddy certificate errors on DeX**

1. `sudo ./scripts/doctor.sh` (Caddyfile valid? cert dates?), `./scripts/logs.sh --caddy -e`.
2. Time wrong on the Pi or phone breaks cert validity: fix the clock first (below).
3. Name mismatch: browser URL must equal the Caddyfile hostname exactly.
4. Re-export and re-install the root CA (§10) if the CA was regenerated (§7.4).
5. Workaround while fixing: tailnet URL (§9) has a publicly trusted certificate.

**Home Assistant unreachable**

The clock and weather keep working; only the Home app shows an error and `unavailable` states.
Check HA host/URL (`/api/ha` `error` field), token (§7.3), and that the URL in Settings is reachable *from the Pi*
(not from the phone). Toggling returns 409 while a previous toggle on the same entity is in progress.

**Weather stale**

`curl -s http://127.0.0.1:8080/api/weather | head -c 300` → check `stale` and `fetchedAt`.
Verify DNS/outbound HTTPS from the Pi; the server retries automatically (1 → 15 min back-off). Changing the
location in Settings triggers an immediate refetch. Air quality hides itself when older than 3 h.

**Disk full**

`df -h /var /opt`; `sudo journalctl --vacuum-size=200M`; `sudo apt-get clean`; remove old releases
(`ls /opt/chrono-desk/releases`, keep `current`); prune `/var/backups/chrono-desk`. Then
`sudo systemctl restart chrono-desk`. A full disk can truncate `config.json` writes (they are atomic, so the
old file survives) — restore from backup if it is corrupt (`restore.sh`).

**Clock wrong**

`timedatectl` → expect `System clock synchronized: yes`. Fix:
`sudo timedatectl set-ntp true; sudo systemctl restart systemd-timesyncd`. The Pi has no RTC battery by
default: after a long power-off it needs network to learn the time; the app's UI uses the *browser's* clock, so
check the phone too (Settings → General management → Date and time → Automatic).

## 16. Script reference

All scripts: bash, `set -euo pipefail`, `--help`, idempotent, plain-text logging (no colours) via `scripts/lib.sh`.
Paths can be overridden by env vars (`APP_DIR`, `DATA_DIR`, `ENV_FILE`, `BACKUP_DIR`, `SERVICE_NAME`, `APP_PORT`, `HEALTH_URL`).

| Script | Usage | Purpose |
| --- | --- | --- |
| `install.sh` | `sudo scripts/install.sh [HOSTNAME] [--tarball FILE] [--skip-caddy]` | First-time setup (§2) |
| `install-node.sh` | `sudo scripts/install-node.sh [--major N]` | Node from NodeSource + corepack |
| `deploy.sh` | `sudo scripts/deploy.sh [--tarball FILE] [--no-build] [--no-restart] [--keep N]` | New release, health-gated, auto-rollback |
| `rollback.sh` | `sudo scripts/rollback.sh [--to RELEASE] [--list]` | Switch release |
| `healthcheck.sh` | `scripts/healthcheck.sh [--url U] [--public-url U --insecure] [--timeout S] [--retries N] [--restart-after N] [--quiet]` | Exit 0/1 health probe |
| `backup.sh` | `sudo scripts/backup.sh [--keep N] [--dir D]` | Archive config, secrets, paired displays |
| `pair.sh` | `sudo scripts/pair.sh [--role admin\|control]` | One-time pairing code (§7.5) |
| `agent-token.sh` | `sudo scripts/agent-token.sh NAME [--note T] [--server URL] [--ip IP]` | Add a machine, create its agent token, print the `docker run` command (AGENT-RUNBOOK.md) |
| `restore.sh` | `sudo scripts/restore.sh [--list] [--yes] [ARCHIVE]` | Restore (needs `--yes`) |
| `logs.sh` | `scripts/logs.sh [-f] [-s WHEN] [-e] [-n N] [-c]` | journalctl wrapper |
| `status.sh` | `scripts/status.sh` | One-screen status |
| `doctor.sh` | `sudo scripts/doctor.sh [--public-host H]` | Diagnostics; exit code = number of FAILs |
| `soak.sh` | `sudo scripts/soak.sh [--out F] [--interval S] [--duration S] [--url U]` | CSV sampler (§13) |
| `uninstall.sh` | `sudo scripts/uninstall.sh --yes [--purge-data] [--remove-caddy-site]` | Remove the app |

Systemd units in `deploy/`: `chrono-desk.service`, `chrono-desk-healthcheck.{service,timer}`,
`chrono-desk-backup.{service,timer}`. After editing a unit in the repo, run `sudo ./scripts/install.sh` again
(or copy to `/etc/systemd/system/` and `sudo systemctl daemon-reload`).
