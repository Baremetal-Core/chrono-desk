#!/usr/bin/env bash
#: Usage: status.sh [-h]
#:
#: One-screen overview: service state, versions, current release, disk, CPU
#: temperature, memory, Caddy, Tailscale serve and the last healthcheck result.
#: Works without root (some details may be hidden).
set -uo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

case "${1:-}" in
  -h | --help) usage_from_header; exit 0 ;;
esac

section() { printf '\n== %s ==\n' "$*"; }

section "service"
systemctl is-active "$SERVICE_NAME" 2>&1 | sed 's/^/state: /'
systemctl show "$SERVICE_NAME" -p ActiveEnterTimestamp -p NRestarts -p MemoryCurrent 2>/dev/null | sed 's/^/  /'

section "versions"
echo "release: $(current_release)"
echo "node:    $(node -v 2>/dev/null || echo missing)"
echo "health:  $(curl -fsS --max-time 3 "$HEALTH_URL" 2>&1 || echo unreachable)"

section "system"
if [[ -r /sys/class/thermal/thermal_zone0/temp ]]; then
  echo "cpu temp: $(($(cat /sys/class/thermal/thermal_zone0/temp) / 1000)) C"
fi
free -h | sed -n '1,2p'
df -h "$DATA_DIR" "$APP_DIR" 2>/dev/null
uptime

section "caddy"
if have caddy; then systemctl is-active caddy 2>&1 | sed 's/^/state: /'; else echo "caddy not installed"; fi

section "tailscale"
if have tailscale; then
  tailscale status --self=true --peers=false 2>&1 | head -n 3
  tailscale serve status 2>&1 | head -n 10
else
  echo "tailscale not installed"
fi

section "last healthcheck"
systemctl list-timers chrono-desk-healthcheck.timer --no-pager 2>/dev/null | head -n 3
if [[ -f "$STATE_DIR/state" ]]; then cat "$STATE_DIR/state"; else echo "no recorded result (timer not running yet?)"; fi
exit 0
