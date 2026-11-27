#!/usr/bin/env bash
# Shared helpers for chrono-desk scripts. Source it; do not execute it.
# Every path can be overridden from the environment (useful for tests).
# shellcheck disable=SC2034  # variables are used by the sourcing scripts

APP_NAME="chrono-desk"
APP_DIR="${APP_DIR:-/opt/chrono-desk}"
DATA_DIR="${DATA_DIR:-/var/lib/chrono-desk}"
ENV_FILE="${ENV_FILE:-/etc/chrono-desk/chrono-desk.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/chrono-desk}"
SERVICE_NAME="${SERVICE_NAME:-chrono-desk}"
SERVICE_USER="${SERVICE_USER:-chronodesk}"
APP_PORT="${APP_PORT:-8080}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${APP_PORT}/api/health}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
STATE_DIR="${STATE_DIR:-/run/chrono-desk-health}"

SCRIPT_NAME="$(basename "${BASH_SOURCE[1]:-$0}")"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[1]:-$0}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

log() { printf '%s [%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$SCRIPT_NAME" "$*"; }
info() { log "INFO  $*"; }
warn() { log "WARN  $*" >&2; }
err() { log "ERROR $*" >&2; }
die() {
  err "$*"
  exit 1
}

have() { command -v "$1" >/dev/null 2>&1; }

require_root() {
  [[ ${EUID:-$(id -u)} -eq 0 ]] || die "must run as root: sudo $0 $*"
}

# Print the usage block found in the header comment of the calling script
# (lines between '#:' markers).
usage_from_header() {
  sed -n 's/^#: \{0,1\}//p' "${BASH_SOURCE[1]:-$0}"
}

# Run a command as the user who invoked sudo (so builds do not create root-owned files).
as_invoking_user() {
  if [[ ${EUID:-$(id -u)} -eq 0 && -n ${SUDO_USER:-} && ${SUDO_USER} != root ]]; then
    sudo -u "$SUDO_USER" -H "$@"
  else
    "$@"
  fi
}

# Wait for the health endpoint. Usage: wait_healthy [timeout_seconds]
wait_healthy() {
  local timeout="${1:-30}" i
  for ((i = 0; i < timeout; i++)); do
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

current_release() {
  readlink -f "$APP_DIR/current" 2>/dev/null || true
}
