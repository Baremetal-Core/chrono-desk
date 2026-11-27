#!/usr/bin/env bash
#: Usage: soak.sh [--out FILE] [--interval SEC] [--duration SEC] [--url URL]
#:
#: Long-run (soak) sampler. Every INTERVAL seconds appends one CSV row with the
#: server's RSS, open file descriptors, thread count, 1-min load, CPU temp and
#: key /api/system fields. Use it for the 24-72 h stability test and look for
#: RSS / fds that only ever grow.
#:
#: Options:
#:   --out FILE       CSV path (default ./soak-<timestamp>.csv)
#:   --interval SEC   sampling period (default 60)
#:   --duration SEC   stop after this long (default: run until Ctrl-C)
#:   --url URL        system endpoint (default http://127.0.0.1:8080/api/system)
#:   -h, --help       show this help
#:
#: The server PID is taken from the systemd unit's MainPID (falls back to pgrep).
#: Reading another user's /proc/<pid>/fd needs root: run with sudo.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

OUT="./soak-$(date +%Y%m%d-%H%M%S).csv"
INTERVAL=60
DURATION=0
URL="http://127.0.0.1:${APP_PORT}/api/system"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --out) OUT="${2:?}"; shift 2 ;;
    --interval) INTERVAL="${2:?}"; shift 2 ;;
    --duration) DURATION="${2:?}"; shift 2 ;;
    --url) URL="${2:?}"; shift 2 ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

server_pid() {
  local pid
  pid="$(systemctl show "$SERVICE_NAME" -p MainPID --value 2>/dev/null || true)"
  if [[ -z "$pid" || "$pid" == "0" ]]; then
    pid="$(pgrep -f 'apps/server/dist/index.js' | head -n1 || true)"
  fi
  echo "$pid"
}

json_num() { # json_num KEY JSON -> first numeric value of "KEY"
  sed -n "s/.*\"$1\":\\(-\\?[0-9.]*\\).*/\\1/p" <<<"$2" | head -n1
}

[[ -f "$OUT" ]] || echo "timestamp,pid,rss_kb,fds,threads,load1,cpu_temp_c,mem_used_bytes,uptime_sec,health_ms" >"$OUT"
info "sampling every ${INTERVAL}s into $OUT (Ctrl-C to stop)"
START=$SECONDS
while :; do
  pid="$(server_pid)"
  rss="" fds="" thr=""
  if [[ -n "$pid" && -d "/proc/$pid" ]]; then
    rss="$(awk '/^VmRSS:/{print $2}' "/proc/$pid/status" 2>/dev/null || true)"
    thr="$(awk '/^Threads:/{print $2}' "/proc/$pid/status" 2>/dev/null || true)"
    fds="$(find "/proc/$pid/fd" -mindepth 1 -maxdepth 1 2>/dev/null | wc -l || true)"
  fi
  t0="$(date +%s%3N)"
  sys="$(curl -fsS --max-time 5 "$URL" 2>/dev/null || true)"
  ms=$(($(date +%s%3N) - t0))
  load1="$(sed -n 's/.*"load":\[\([0-9.]*\),.*/\1/p' <<<"$sys")"
  temp="$(json_num cpuTempC "$sys")"
  memu="$(json_num memUsed "$sys")"
  upt="$(json_num uptimeSec "$sys")"
  [[ -z "$sys" ]] && ms=""
  echo "$(date -Is),$pid,$rss,$fds,$thr,$load1,$temp,$memu,$upt,$ms" >>"$OUT"
  if ((DURATION > 0 && SECONDS - START >= DURATION)); then break; fi
  sleep "$INTERVAL"
done
info "done: $OUT"
