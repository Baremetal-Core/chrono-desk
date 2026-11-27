#!/usr/bin/env bash
#: Usage: healthcheck.sh [options]
#:
#: Checks GET /api/health on the local server and optionally a public URL.
#: Exit 0 = healthy, 1 = unhealthy. Safe for cron / systemd timers.
#:
#: Options:
#:   --url URL            local health URL (default http://127.0.0.1:8080/api/health)
#:   --public-url URL     also check this URL (e.g. https://chrono.lan/api/health)
#:   --insecure           do not verify TLS for --public-url (self-signed / internal CA)
#:   --timeout SEC        per-request timeout (default 5)
#:   --retries N          attempts before declaring failure (default 1)
#:   --restart-after N    restart the service after N consecutive failed runs (needs root;
#:                        counter kept in $STATE_DIR, default /run/chrono-desk-health)
#:   --quiet              print nothing on success
#:   -h, --help           show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

PUBLIC_URL=""
INSECURE=0
TIMEOUT=5
RETRIES=1
RESTART_AFTER=0
QUIET=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --url) HEALTH_URL="${2:?}"; shift 2 ;;
    --public-url) PUBLIC_URL="${2:?}"; shift 2 ;;
    --insecure) INSECURE=1; shift ;;
    --timeout) TIMEOUT="${2:?}"; shift 2 ;;
    --retries) RETRIES="${2:?}"; shift 2 ;;
    --restart-after) RESTART_AFTER="${2:?}"; shift 2 ;;
    --quiet) QUIET=1; shift ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

check_url() {
  local url="$1" extra=() i body
  [[ "$2" == "insecure" ]] && extra=(-k)
  for ((i = 1; i <= RETRIES; i++)); do
    if body="$(curl -fsS --max-time "$TIMEOUT" "${extra[@]}" "$url" 2>&1)" && [[ "$body" == *'"ok":true'* ]]; then
      return 0
    fi
    ((i < RETRIES)) && sleep 2
  done
  err "unhealthy: $url (${body:-no response})"
  return 1
}

ok=1
check_url "$HEALTH_URL" secure || ok=0
if [[ -n "$PUBLIC_URL" ]]; then
  if ((INSECURE)); then check_url "$PUBLIC_URL" insecure || ok=0; else check_url "$PUBLIC_URL" secure || ok=0; fi
fi

state_file="$STATE_DIR/state"
fails=0
result=fail
((ok)) && result=ok
if [[ -d "$STATE_DIR" ]] || mkdir -p "$STATE_DIR" 2>/dev/null; then
  if [[ -f "$state_file" ]]; then
    fails="$(sed -n 's/^fails=//p' "$state_file" | head -n1)"
  fi
  fails="${fails:-0}"
  if ((ok)); then fails=0; else fails=$((fails + 1)); fi
  printf 'time=%s\nresult=%s\nfails=%s\n' "$(date -Is)" "$result" "$fails" >"$state_file" 2>/dev/null || true
fi

if ((ok)); then
  ((QUIET)) || info "healthy"
  exit 0
fi

if ((RESTART_AFTER > 0 && fails >= RESTART_AFTER)); then
  warn "$fails consecutive failures: restarting $SERVICE_NAME"
  systemctl restart "$SERVICE_NAME" || err "restart failed"
  printf 'time=%s\nresult=fail\nfails=0\n' "$(date -Is)" >"$state_file" 2>/dev/null || true
fi
exit 1
