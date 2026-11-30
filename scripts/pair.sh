#!/usr/bin/env bash
#: Usage: sudo pair.sh [--role admin|control] [-h]
#:
#: Prints a one-time pairing code (8 digits, valid 10 minutes, single use).
#: Enter it on a display in Settings -> Devices to pair it.
#:
#:   --role admin    (default) can also change settings, pair and revoke displays
#:   --role control  can use devices (Home Assistant), not change settings
#:
#: Use it for the first display, and to recover if no admin display is left.
#: Later displays can be paired from an admin display (Settings -> Devices).
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

role=admin
while [[ $# -gt 0 ]]; do
  case "$1" in
    --role)
      role="${2:-}"
      shift 2
      ;;
    -h | --help)
      usage_from_header
      exit 0
      ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done
[[ $role == admin || $role == control ]] || die "--role must be admin or control"
require_root "$@"

entry="$APP_DIR/current/apps/server/dist/index.js"
[[ -f $entry ]] || die "no deployed release at $APP_DIR/current (run scripts/deploy.sh first)"
[[ -d $DATA_DIR ]] || die "data directory $DATA_DIR not found"

# Run as the service user so the code file is owned by it and stays 0600.
sudo -u "$SERVICE_USER" env DATA_DIR="$DATA_DIR" node "$entry" pair-code --role "$role"
