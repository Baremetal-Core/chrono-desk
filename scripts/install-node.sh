#!/usr/bin/env bash
#: Usage: install-node.sh [--major N]
#:
#: Installs Node.js (default major 22, LTS) system-wide from the NodeSource apt
#: repository and enables corepack (pnpm). Idempotent: does nothing if the
#: requested major version is already installed. Run as root.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

MAJOR=22
while [[ $# -gt 0 ]]; do
  case "$1" in
    --major) MAJOR="${2:?--major needs a value}"; shift 2 ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

require_root "$@"

installed_major() {
  have node && node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true
}

if [[ "$(installed_major)" == "$MAJOR" ]]; then
  info "Node $(node -v) already installed"
else
  info "installing Node ${MAJOR}.x from NodeSource"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key |
    gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  chmod 0644 /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${MAJOR}.x nodistro main" \
    >/etc/apt/sources.list.d/nodesource.list
  # Ubuntu ships its own (newer) nodejs, which apt would otherwise prefer over NodeSource.
  cat >/etc/apt/preferences.d/nodesource <<EOF2
Package: nodejs
Pin: origin deb.nodesource.com
Pin-Priority: 1001
EOF2
  apt-get update -qq
  apt-get install -y -qq --allow-downgrades nodejs
  [[ "$(installed_major)" == "$MAJOR" ]] || die "Node ${MAJOR} not active after install (found: $(node -v 2>&1))"
  info "installed Node $(node -v)"
fi

if have corepack; then
  corepack enable
  info "corepack enabled (pnpm available)"
else
  warn "corepack not found; install pnpm manually (npm i -g pnpm)"
fi
