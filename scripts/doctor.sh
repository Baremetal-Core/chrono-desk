#!/usr/bin/env bash
#: Usage: doctor.sh [--public-host HOST]
#:
#: Diagnoses common problems and prints OK / WARN / FAIL per check:
#: Node version, service state, listening ports, secrets permissions,
#: Caddy config validity, system clock / NTP sync (this is a clock!), Tailscale.
#: Exit code is the number of FAILs (0 = all good). Run with sudo for full detail.
#:
#: Options:
#:   --public-host HOST   hostname Caddy serves (default chrono.lan), checked via TLS
#:   -h, --help           show this help
# shellcheck disable=SC2015  # ok/wn/fl helpers always return 0
set -uo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

HOST="chrono.lan"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --public-host) HOST="${2:?}"; shift 2 ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

FAILS=0
ok() { printf 'OK    %s\n' "$*"; }
wn() { printf 'WARN  %s\n' "$*"; }
fl() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }

# node
if have node; then
  major="$(node -p 'process.versions.node.split(".")[0]')"
  if ((major >= 22)); then ok "node $(node -v)"; else fl "node $(node -v) is too old (need >= 22): run scripts/install-node.sh"; fi
else
  fl "node not found: run scripts/install-node.sh"
fi

# service
if systemctl is-active --quiet "$SERVICE_NAME"; then ok "service $SERVICE_NAME is active"; else fl "service $SERVICE_NAME is not active: scripts/logs.sh -e"; fi
if systemctl is-enabled --quiet "$SERVICE_NAME" 2>/dev/null; then ok "service enabled at boot"; else wn "service not enabled at boot"; fi
if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then ok "health endpoint answers"; else fl "health endpoint $HEALTH_URL unreachable"; fi

# release / files
[[ -f "$APP_DIR/current/apps/server/dist/index.js" ]] && ok "release present: $(current_release)" || fl "no release at $APP_DIR/current: run scripts/deploy.sh"
[[ -f "$APP_DIR/current/apps/web/dist/index.html" ]] && ok "web build present" || fl "web build missing in current release"

# ports
if have ss; then
  if ss -ltn "sport = :$APP_PORT" 2>/dev/null | grep -q LISTEN; then
    bind="$(ss -ltn "sport = :$APP_PORT" | awk 'NR>1{print $4}' | head -n1)"
    case "$bind" in
      127.0.0.1:* | "[::1]":*) ok "port $APP_PORT bound to loopback only ($bind)" ;;
      *) wn "port $APP_PORT bound to $bind (expected 127.0.0.1; Caddy should be the only public entry)" ;;
    esac
  else
    fl "nothing listening on port $APP_PORT"
  fi
  ss -ltn 'sport = :443' 2>/dev/null | grep -q LISTEN && ok "port 443 listening (Caddy)" || wn "nothing on port 443 (Caddy down?)"
fi

# permissions
if [[ -f "$DATA_DIR/secrets.json" ]]; then
  mode="$(stat -c '%a' "$DATA_DIR/secrets.json")"
  owner="$(stat -c '%U' "$DATA_DIR/secrets.json")"
  [[ "$mode" == "600" ]] && ok "secrets.json mode 600" || fl "secrets.json mode is $mode (fix: chmod 600 $DATA_DIR/secrets.json)"
  [[ "$owner" == "$SERVICE_USER" ]] && ok "secrets.json owned by $SERVICE_USER" || wn "secrets.json owned by $owner"
else
  ok "no secrets.json (HA token not stored on disk)"
fi
if [[ -f "$ENV_FILE" ]]; then
  mode="$(stat -c '%a' "$ENV_FILE")"
  case "$mode" in
    640 | 600 | 400 | 440) ok "$ENV_FILE mode $mode" ;;
    *) fl "$ENV_FILE mode is $mode (fix: chmod 640 $ENV_FILE)" ;;
  esac
else
  wn "$ENV_FILE missing"
fi
if [[ -d "$DATA_DIR" ]]; then
  [[ "$(stat -c '%U' "$DATA_DIR")" == "$SERVICE_USER" ]] && ok "$DATA_DIR owned by $SERVICE_USER" || fl "$DATA_DIR not owned by $SERVICE_USER"
  avail="$(df --output=pcent "$DATA_DIR" | tail -n1 | tr -dc '0-9')"
  if ((avail >= 95)); then fl "disk ${avail}% full"; elif ((avail >= 85)); then wn "disk ${avail}% full"; else ok "disk ${avail}% used"; fi
else
  fl "$DATA_DIR missing"
fi

# caddy
if have caddy; then
  if [[ -f /etc/caddy/Caddyfile ]]; then
    if caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then ok "Caddyfile valid"; else fl "Caddyfile invalid: caddy validate --config /etc/caddy/Caddyfile"; fi
  else
    fl "/etc/caddy/Caddyfile missing"
  fi
  systemctl is-active --quiet caddy && ok "caddy active" || fl "caddy not active: scripts/logs.sh --caddy -e"
  if have openssl && timeout 5 bash -c "echo | openssl s_client -connect 127.0.0.1:443 -servername $HOST 2>/dev/null | openssl x509 -noout -enddate" >/dev/null 2>&1; then
    end="$(echo | openssl s_client -connect 127.0.0.1:443 -servername "$HOST" 2>/dev/null | openssl x509 -noout -enddate | cut -d= -f2)"
    ok "TLS certificate for $HOST valid until $end"
  else
    wn "could not read the TLS certificate for $HOST on 127.0.0.1:443"
  fi
else
  wn "caddy not installed"
fi

# clock
if have timedatectl; then
  sync="$(timedatectl show -p NTPSynchronized --value 2>/dev/null)"
  tz="$(timedatectl show -p Timezone --value 2>/dev/null)"
  [[ "$sync" == "yes" ]] && ok "clock synchronised via NTP (timezone $tz)" || fl "clock NOT synchronised: timedatectl set-ntp true; systemctl status systemd-timesyncd"
else
  wn "timedatectl not available"
fi

# tailscale
if have tailscale; then
  if tailscale status >/dev/null 2>&1; then ok "tailscale connected"; else wn "tailscale installed but not connected"; fi
  if tailscale serve status 2>/dev/null | grep -q 127.0.0.1; then ok "tailscale serve proxies to the app"; else wn "tailscale serve not configured"; fi
else
  wn "tailscale not installed (remote access disabled)"
fi

echo
if ((FAILS == 0)); then echo "doctor: no failures"; else echo "doctor: $FAILS failure(s)"; fi
exit "$FAILS"
