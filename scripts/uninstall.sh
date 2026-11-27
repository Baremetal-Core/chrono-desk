#!/usr/bin/env bash
#: Usage: sudo uninstall.sh [--yes] [--purge-data] [--remove-caddy-site]
#:
#: Stops and removes the chrono-desk service, timers, unit files and
#: $APP_DIR. Data in $DATA_DIR, backups, the env file and the service user are
#: KEPT unless --purge-data is given. Node, Caddy and Tailscale are never removed.
#:
#: Options:
#:   --yes                 required to proceed
#:   --purge-data          also delete $DATA_DIR, $BACKUP_DIR, env file and the service user
#:   --remove-caddy-site   delete /etc/caddy/Caddyfile (a .bak copy is kept) and reload Caddy
#:   -h, --help            show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

YES=0
PURGE=0
CADDY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes) YES=1; shift ;;
    --purge-data) PURGE=1; shift ;;
    --remove-caddy-site) CADDY=1; shift ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

require_root "$@"
((YES)) || die "this removes the application; re-run with --yes to confirm"

for u in chrono-desk-healthcheck.timer chrono-desk-backup.timer chrono-desk.service; do
  systemctl disable --now "$u" 2>/dev/null || true
done
rm -f /etc/systemd/system/chrono-desk.service \
  /etc/systemd/system/chrono-desk-healthcheck.service /etc/systemd/system/chrono-desk-healthcheck.timer \
  /etc/systemd/system/chrono-desk-backup.service /etc/systemd/system/chrono-desk-backup.timer
systemctl daemon-reload
rm -rf "$APP_DIR"
info "removed $APP_DIR and systemd units"

if ((CADDY)) && [[ -f /etc/caddy/Caddyfile ]]; then
  mv /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak
  info "Caddyfile moved to /etc/caddy/Caddyfile.bak"
  systemctl reload caddy 2>/dev/null || true
fi

if ((PURGE)); then
  rm -rf "$DATA_DIR" "$BACKUP_DIR" "$(dirname "$ENV_FILE")"
  userdel "$SERVICE_USER" 2>/dev/null || true
  info "purged data, backups, env file and user $SERVICE_USER"
else
  info "kept $DATA_DIR, $BACKUP_DIR, $ENV_FILE and user $SERVICE_USER (use --purge-data to remove)"
fi
