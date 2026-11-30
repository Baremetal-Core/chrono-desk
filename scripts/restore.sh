#!/usr/bin/env bash
#: Usage: sudo restore.sh [--list] [--yes] [ARCHIVE]
#:
#: Restores config.json / secrets.json / devices.json from a backup archive into $DATA_DIR.
#: ARCHIVE defaults to the newest in $BACKUP_DIR. Because this overwrites live
#: configuration it only runs with --yes. A safety backup is taken first, the
#: service is stopped during the restore, and the healthcheck runs afterwards.
#:
#: Options:
#:   --list       list available archives and exit
#:   --yes        confirm the restore
#:   -h, --help   show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

YES=0
LIST=0
ARCHIVE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes) YES=1; shift ;;
    --list) LIST=1; shift ;;
    -h | --help) usage_from_header; exit 0 ;;
    -*) die "unknown argument: $1 (see --help)" ;;
    *) ARCHIVE="$1"; shift ;;
  esac
done

if ((LIST)); then
  find "$BACKUP_DIR" -maxdepth 1 -name 'chrono-desk-*.tar.gz' 2>/dev/null | sort
  exit 0
fi

require_root "$@"
if [[ -z "$ARCHIVE" ]]; then
  ARCHIVE="$(find "$BACKUP_DIR" -maxdepth 1 -name 'chrono-desk-*.tar.gz' 2>/dev/null | sort | tail -n1)"
  [[ -n "$ARCHIVE" ]] || die "no archives in $BACKUP_DIR"
fi
[[ -f "$ARCHIVE" ]] || die "archive not found: $ARCHIVE"
tar -tzf "$ARCHIVE" >/dev/null || die "archive is corrupt: $ARCHIVE"

((YES)) || die "refusing to overwrite $DATA_DIR without --yes (archive: $ARCHIVE)"

info "taking safety backup of current data"
"$SCRIPT_DIR/backup.sh" --keep 30 || warn "safety backup failed"

info "stopping $SERVICE_NAME"
systemctl stop "$SERVICE_NAME" || true
tar -xzf "$ARCHIVE" -C "$DATA_DIR" --no-same-owner
chown "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"/config.json 2>/dev/null || true
for f in secrets.json devices.json; do
  [[ -f "$DATA_DIR/$f" ]] && chown "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR/$f" && chmod 0600 "$DATA_DIR/$f"
done
rm -f "$DATA_DIR/weather-cache.json"
info "restored $(basename "$ARCHIVE")"

systemctl start "$SERVICE_NAME"
if wait_healthy 30; then info "healthy"; else die "service unhealthy after restore; check scripts/logs.sh -e"; fi
