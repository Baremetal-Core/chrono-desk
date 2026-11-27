#!/usr/bin/env bash
#: Usage: sudo deploy.sh [options]
#:
#: Builds the checkout (or unpacks a release tarball), installs it as a new
#: release under $APP_DIR/releases/<timestamp>, atomically swaps the
#: $APP_DIR/current symlink, restarts the service and runs the healthcheck.
#: If the healthcheck fails the previous release is restored automatically.
#: Old releases beyond the newest 5 are removed.
#:
#: Options:
#:   --tarball FILE   deploy a prebuilt tarball instead of building. It must contain
#:                    apps/server/dist, apps/server/package.json, apps/web/dist.
#:   --no-build       skip pnpm install/build (use existing dist folders in the checkout)
#:   --no-restart     swap the release but do not restart the service
#:   --keep N         releases to keep (default 5)
#:   -h, --help       show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

TARBALL=""
BUILD=1
RESTART=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --tarball) TARBALL="${2:?}"; BUILD=0; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    --no-restart) RESTART=0; shift ;;
    --keep) KEEP_RELEASES="${2:?}"; shift 2 ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

require_root "$@"
have rsync || die "rsync is required (apt-get install rsync)"

RELEASES="$APP_DIR/releases"
TS="$(date +%Y%m%d-%H%M%S)"
NEW="$RELEASES/$TS"
PREVIOUS="$(current_release)"

if [[ -n "$TARBALL" ]]; then
  [[ -f "$TARBALL" ]] || die "tarball not found: $TARBALL"
  SRC="$(mktemp -d)"
  trap 'rm -rf "$SRC"' EXIT
  tar -xzf "$TARBALL" -C "$SRC"
else
  SRC="$REPO_ROOT"
  if ((BUILD)); then
    PNPM=(pnpm)
    have pnpm || PNPM=(corepack pnpm)
    info "installing dependencies and building (as ${SUDO_USER:-root})"
    (cd "$SRC" && as_invoking_user "${PNPM[@]}" install --frozen-lockfile && as_invoking_user "${PNPM[@]}" build)
  fi
fi

[[ -f "$SRC/apps/server/dist/index.js" ]] || die "missing apps/server/dist/index.js (build failed?)"
[[ -f "$SRC/apps/web/dist/index.html" ]] || die "missing apps/web/dist/index.html (web build failed?)"

info "installing release $TS"
install -d -m 0755 "$RELEASES" "$NEW/apps/server" "$NEW/apps/web"
rsync -a --delete "$SRC/apps/server/dist/" "$NEW/apps/server/dist/"
install -m 0644 "$SRC/apps/server/package.json" "$NEW/apps/server/package.json"
rsync -a --delete "$SRC/apps/web/dist/" "$NEW/apps/web/dist/"
for d in scripts deploy; do
  [[ -d "$SRC/$d" ]] && rsync -a --delete "$SRC/$d/" "$NEW/$d/"
done
chown -R root:root "$NEW"
chmod -R go-w "$NEW"

swap_to() {
  ln -sfn "$1" "$APP_DIR/current.new"
  mv -T "$APP_DIR/current.new" "$APP_DIR/current"
}

swap_to "$NEW"
info "current -> $NEW"

if ((RESTART)); then
  info "restarting $SERVICE_NAME"
  systemctl restart "$SERVICE_NAME"
  if wait_healthy 30; then
    info "healthcheck passed"
  else
    err "healthcheck failed after deploying $TS"
    if [[ -n "$PREVIOUS" && -d "$PREVIOUS" ]]; then
      warn "rolling back to $PREVIOUS"
      swap_to "$PREVIOUS"
      systemctl restart "$SERVICE_NAME"
      if wait_healthy 30; then
        warn "rollback succeeded; failed release kept at $NEW for inspection"
      else
        err "rollback also unhealthy: see 'scripts/logs.sh -e'"
      fi
    else
      err "no previous release to roll back to"
    fi
    exit 1
  fi
fi

# prune old releases (never the current one)
mapfile -t OLD < <(find "$RELEASES" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +"$((KEEP_RELEASES + 1))")
CUR="$(current_release)"
for r in "${OLD[@]}"; do
  [[ "$(readlink -f "$r")" == "$CUR" ]] && continue
  info "removing old release $(basename "$r")"
  rm -rf "$r"
done
info "deploy complete: $TS"
