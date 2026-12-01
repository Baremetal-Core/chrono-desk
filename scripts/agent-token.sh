#!/usr/bin/env bash
#: Usage: sudo agent-token.sh NAME [--note TEXT] [--server URL] [--ip ADDR] [-h]
#:
#: Adds a machine to Infrastructure (or switches an existing one with the same
#: name to a push agent), creates its agent token and prints the full
#: `docker run` command to paste on that machine. See docs/AGENT-RUNBOOK.md.
#:
#:   NAME           display name, e.g. "NAS" or "Pi 5" (also gives the id: nas, pi-5)
#:   --note TEXT    short description under the name, e.g. "Storage server"
#:   --server URL   address the machine should reach (default https://<hostname>.local)
#:   --ip ADDR      this server's LAN IP, passed as --add-host so the container
#:                  does not depend on mDNS (default: first address of hostname -I)
#:
#: Running it again for the same NAME replaces the token (the old one stops working).
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

name="" note="" note_set=0 server="" ip=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --note)
      note="${2:-}" note_set=1
      shift 2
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
curl -fsS "$HEALTH_URL" >/dev/null || die "Chrono Desk is not answering on $HEALTH_URL (systemctl status $SERVICE_NAME)"

[[ -n $server ]] || server="https://$(hostname -s).local"
[[ -n $ip ]] || ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
host="$(sed -E 's#^[a-z]+://##; s#[:/].*$##' <<<"$server")"

args=(agent-token --name "$name")
((note_set)) && args+=(--note "$note")
out="$(sudo -u "$SERVICE_USER" env DATA_DIR="$DATA_DIR" PORT="$APP_PORT" node "$entry" "${args[@]}")" ||
  die "could not create the token (see the message above)"
id="$(jq -r .id <<<"$out")"
token="$(jq -r .token <<<"$out")"
[[ $(jq -r .replaced <<<"$out") == true ]] && warn "\"$id\" already existed: its previous token no longer works"

# Caddy's local CA, inlined so nothing has to be copied to the machine.
ca_file="${CADDY_ROOT_CA:-/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt}"
ca_env=""
if [[ $server == https://* && -f $ca_file ]]; then
  ca_env="  -e CHRONO_AGENT_CA_B64=$(base64 -w0 "$ca_file") \\"$'\n'
elif [[ $server == https://* ]]; then
  warn "Caddy root certificate not found at $ca_file; the agent will only trust public CAs"
fi
add_host=""
if [[ -n $ip && ! $host =~ ^[0-9.]+$ ]]; then
  add_host="  --add-host $host:$ip \\"$'\n'
fi

cat <<EOF

Machine "$name" (id: $id) is in Infrastructure. On that machine, with Docker installed, run:

docker run -d --name chrono-agent --restart unless-stopped \\
  --read-only \\
  -v /proc:/host/proc:ro -v /sys:/host/sys:ro -v /:/host:ro \\
${add_host}  -e CHRONO_AGENT_SERVER=$server \\
  -e CHRONO_AGENT_TOKEN=$token \\
${ca_env}  ghcr.io/baremetal-core/chrono-agent:latest

The token is shown only once. It should turn up in Infrastructure within ~15 seconds.
EOF
