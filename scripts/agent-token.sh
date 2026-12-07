#!/usr/bin/env bash
#: Usage: sudo agent-token.sh NAME [--macos] [--note TEXT] [--server URL] [--ip ADDR] [-h]
#:
#: Adds a machine to Infrastructure (or switches an existing one with the same
#: name to a push agent), creates its agent token and prints the full
#: `docker run` command to paste on that machine (or, with --macos, the one-line
#: installer for a Mac's Terminal). See docs/AGENT-RUNBOOK.md.
#:
#:   --macos        the machine is a Mac: print the native installer command (Docker on
#:                  a Mac would only measure its Linux VM)
#:
#:   NAME           display name, e.g. "NAS" or "Pi 5" (also gives the id: nas, pi-5)
#:   --note TEXT    short description under the name, e.g. "Storage server"
#:   --server URL   address the machine should reach (default https://<hostname>.local)
#:   --ip ADDR      map the server name to this IP inside the container (--add-host);
#:                  default: this server's LAN IP for .local names (no mDNS in containers)
#:
#: Running it again for the same NAME replaces the token (the old one stops working).
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

name="" note="" note_set=0 server="" ip="" macos=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --note)
      note="${2:-}" note_set=1
      shift 2
      ;;
    --macos)
      macos=1
      shift
      ;;
    --server)
      server="${2:-}"
      shift 2
      ;;
    --ip)
      ip="${2:-}"
      shift 2
      ;;
    -h | --help)
      usage_from_header
      exit 0
      ;;
    -*) die "unknown argument: $1 (see --help)" ;;
    *)
      [[ -z $name ]] || die "only one NAME, quote it if it has spaces"
      name="$1"
      shift
      ;;
  esac
done
[[ -n $name ]] || die "NAME is required (see --help)"
require_root "$@"
have jq || die "jq is required (apt install jq)"

entry="$APP_DIR/current/apps/server/dist/index.js"
[[ -f $entry ]] || die "no deployed release at $APP_DIR/current (run scripts/deploy.sh first)"
grep -q '"agent-token"' "$entry" ||
  die "the deployed release is older than this script: run sudo ./scripts/deploy.sh first"
curl -fsS "$HEALTH_URL" >/dev/null || die "Chrono Desk is not answering on $HEALTH_URL (systemctl status $SERVICE_NAME)"

[[ -n $server ]] || server="https://$(hostname -s).local"

args=(agent-token --name "$name" --server "$server")
((note_set)) && args+=(--note "$note")
[[ -n $ip ]] && args+=(--ip "$ip")
if ! out="$(sudo -u "$SERVICE_USER" env DATA_DIR="$DATA_DIR" PORT="$APP_PORT" node "$entry" "${args[@]}")"; then
  [[ -n $out ]] && printf '%s\n' "$out" | tail -5 >&2
  die "could not create the token (see the message above)"
fi
[[ $(jq -r .replaced <<<"$out") == true ]] && warn "\"$(jq -r .id <<<"$out")\" had a token already: the previous one no longer works"
[[ $server == https://* && $(jq -r .caFound <<<"$out") != true ]] &&
  warn "Caddy's root certificate was not available (admin API on 127.0.0.1:2019); the agent will only trust public CAs"

cat <<EOF

Machine "$name" (id: $(jq -r .id <<<"$out")) is in Infrastructure. On that machine, $( ((macos)) && echo "in Terminal (no Docker, no sudo)" || echo "with Docker installed"), run:

$( ((macos)) && jq -r .macCommand <<<"$out" || jq -r .command <<<"$out")

The token is shown only once. It should turn up in Infrastructure within ~15 seconds.
EOF
