#!/usr/bin/env bash
#: Usage: sudo rollback.sh [--to RELEASE] [--list]
#:
#: Points $APP_DIR/current at the previous release (or the named one),
#: restarts the service and runs the healthcheck.
#:
#: Options:
#:   --to RELEASE   release directory name (see --list) instead of "previous"
#:   --list         list releases (current marked with *) and exit
#:   -h, --help     show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

TARGET=""
LIST=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --to) TARGET="${2:?}"; shift 2 ;;
    --list) LIST=1; shift ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

RELEASES="$APP_DIR/releases"
[[ -d "$RELEASES" ]] || die "no releases in $RELEASES"
CUR="$(current_release)"
mapfile -t ALL < <(find "$RELEASES" -mindepth 1 -maxdepth 1 -type d | sort)

if ((LIST)); then
  for r in "${ALL[@]}"; do
    if [[ "$(readlink -f "$r")" == "$CUR" ]]; then echo "* $(basename "$r")"; else echo "  $(basename "$r")"; fi
  done
  exit 0
fi

require_root "$@"

if [[ -z "$TARGET" ]]; then
  PREV=""
  for r in "${ALL[@]}"; do
    [[ "$(readlink -f "$r")" == "$CUR" ]] && break
    PREV="$r"
  done
  [[ -n "$PREV" ]] || die "no release older than the current one"
  TARGET="$(basename "$PREV")"
fi

[[ -d "$RELEASES/$TARGET" ]] || die "release not found: $TARGET"
info "switching current -> $TARGET"
ln -sfn "$RELEASES/$TARGET" "$APP_DIR/current.new"
mv -T "$APP_DIR/current.new" "$APP_DIR/current"
systemctl restart "$SERVICE_NAME"
if wait_healthy 30; then
  info "rollback complete, healthy"
else
  die "service unhealthy after rollback; check scripts/logs.sh -e"
fi
