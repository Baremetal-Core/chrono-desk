#!/usr/bin/env bash
#: Usage: sudo backup.sh [options]
#:
#: Archives $DATA_DIR/config.json, secrets.json (the HA token!), devices.json and energy-history.json
#: (hashed display credentials) into
#: $BACKUP_DIR/chrono-desk-<timestamp>.tar.gz (mode 0600) and prunes old archives.
#:
#: Options:
#:   --keep N     archives to keep (default 14)
#:   --dir DIR    backup directory (default /var/backups/chrono-desk)
#:   -h, --help   show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

KEEP=14
while [[ $# -gt 0 ]]; do
  case "$1" in
    --keep) KEEP="${2:?}"; shift 2 ;;
    --dir) BACKUP_DIR="${2:?}"; shift 2 ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

require_root "$@"
umask 077
install -d -m 0700 "$BACKUP_DIR"

FILES=()
for f in config.json secrets.json devices.json energy-history.json; do
  [[ -f "$DATA_DIR/$f" ]] && FILES+=("$f")
done
((${#FILES[@]} > 0)) || { info "nothing to back up in $DATA_DIR"; exit 0; }

OUT="$BACKUP_DIR/chrono-desk-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "$OUT" -C "$DATA_DIR" "${FILES[@]}"
chmod 0600 "$OUT"
info "wrote $OUT (${FILES[*]})"

mapfile -t OLD < <(find "$BACKUP_DIR" -maxdepth 1 -name 'chrono-desk-*.tar.gz' | sort -r | tail -n +"$((KEEP + 1))")
for f in "${OLD[@]}"; do
  info "pruning $(basename "$f")"
  rm -f "$f"
done
