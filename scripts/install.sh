#!/usr/bin/env bash
#: Usage: sudo install.sh [HOSTNAME] [options]
#:
#: First-time setup on the Raspberry Pi (Ubuntu Server, aarch64). Run from a
#: checkout of the repository. Idempotent: safe to re-run.
#:
#: Steps: apt dependencies -> Node 22 (NodeSource) -> system user and directories
#: -> env file -> systemd units and timers -> Caddy (official apt repo) with
#: `tls internal` for HOSTNAME -> first deploy (build + release + healthcheck).
#:
#: Arguments:
#:   HOSTNAME             name Caddy serves, default chrono.lan (must resolve on your LAN)
#: Options:
#:   --tarball FILE       deploy a prebuilt release tarball instead of building here
#:   --skip-caddy         do not install/configure Caddy (app stays on 127.0.0.1:8080)
#:   -h, --help           show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

SITE="chrono.lan"
TARBALL=""
CADDY=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --tarball) TARBALL="${2:?}"; shift 2 ;;
    --skip-caddy) CADDY=0; shift ;;
    -h | --help) usage_from_header; exit 0 ;;
    -*) die "unknown argument: $1 (see --help)" ;;
    *) SITE="$1"; shift ;;
  esac
done

require_root "$@"
[[ "$SITE" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "invalid hostname: $SITE"
export DEBIAN_FRONTEND=noninteractive

info "installing base packages"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg rsync git openssl debian-keyring debian-archive-keyring apt-transport-https

"$SCRIPT_DIR/install-node.sh"

if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  info "creating system user $SERVICE_USER"
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi
install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DATA_DIR"
install -d -m 0755 "$APP_DIR" "$APP_DIR/releases"
install -d -m 0700 "$BACKUP_DIR"

install -d -m 0750 -o root -g "$SERVICE_USER" "$(dirname "$ENV_FILE")"
if [[ ! -f "$ENV_FILE" ]]; then
  install -m 0640 -o root -g "$SERVICE_USER" "$REPO_ROOT/deploy/chrono-desk.env.example" "$ENV_FILE"
  info "created $ENV_FILE (edit it to set HA_TOKEN etc.)"
else
  chown root:"$SERVICE_USER" "$ENV_FILE"
  chmod 0640 "$ENV_FILE"
  info "kept existing $ENV_FILE"
fi

info "installing systemd units"
for u in chrono-desk.service chrono-desk-healthcheck.service chrono-desk-healthcheck.timer \
  chrono-desk-backup.service chrono-desk-backup.timer; do
  install -m 0644 "$REPO_ROOT/deploy/$u" "/etc/systemd/system/$u"
done
systemctl daemon-reload

if ((CADDY)); then
  if ! have caddy; then
    info "installing Caddy from the official apt repository"
    install -d -m 0755 /usr/share/keyrings
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' |
      gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      >/etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy
  else
    info "caddy already installed ($(caddy version | head -n1))"
  fi

  # An active ufw drops LAN connections to 80/443 (clients hang while ping still works).
  if have ufw && ufw status 2>/dev/null | grep -q "Status: active"; then
    info "ufw is active: allowing 80,443/tcp from the local network"
    for net in $(ip -o -4 addr show scope global | awk '{print $4}' | sed 's#\.[0-9]*/#.0/#'); do
      ufw allow from "$net" to any port 80,443 proto tcp comment 'chrono-desk via Caddy' >/dev/null
    done
  fi
  tmp="$(mktemp)"
  sed "s/^chrono\.lan {/${SITE} {/" "$REPO_ROOT/deploy/Caddyfile" >"$tmp"
  caddy validate --config "$tmp" --adapter caddyfile >/dev/null 2>&1 || {
    rm -f "$tmp"
    die "generated Caddyfile is invalid"
  }
  if [[ -f /etc/caddy/Caddyfile ]] && ! cmp -s "$tmp" /etc/caddy/Caddyfile; then
    cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d-%H%M%S)"
  fi
  install -m 0644 "$tmp" /etc/caddy/Caddyfile
  rm -f "$tmp"
  systemctl enable caddy >/dev/null 2>&1
  systemctl reload-or-restart caddy
  info "Caddy serving https://$SITE (internal CA)"
fi

DEPLOY_ARGS=()
[[ -n "$TARBALL" ]] && DEPLOY_ARGS+=(--tarball "$TARBALL")
systemctl enable chrono-desk.service >/dev/null 2>&1
"$SCRIPT_DIR/deploy.sh" "${DEPLOY_ARGS[@]}"

systemctl enable --now chrono-desk-healthcheck.timer chrono-desk-backup.timer >/dev/null 2>&1
HC_ARGS=()
((CADDY)) && HC_ARGS+=(--public-url "https://$SITE/api/health" --insecure)
# Caddy needs a few seconds after (re)start before its upstream health check passes.
ok=0
for _ in 1 2 3 4 5 6; do
  if "$SCRIPT_DIR/healthcheck.sh" "${HC_ARGS[@]}"; then ok=1; break; fi
  sleep 5
done
[[ $ok -eq 1 ]] || warn "healthcheck failed (is $SITE resolvable from this host?)"

info "install complete. Next: install the Caddy root CA on your devices, then pair a display with: sudo $SCRIPT_DIR/pair.sh (see docs/RUNBOOK.md)"
