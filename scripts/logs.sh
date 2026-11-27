#!/usr/bin/env bash
#: Usage: logs.sh [options]
#:
#: journalctl wrapper for the chrono-desk service.
#:
#: Options:
#:   -f, --follow       follow new output
#:   -s, --since WHEN   e.g. "1 hour ago", "today", "2026-01-31 08:00"
#:   -e, --errors       only priority "err" and above
#:   -n, --lines N      last N lines (default 100)
#:   -c, --caddy        show the Caddy reverse proxy log instead
#:   -h, --help         show this help
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

UNIT="$SERVICE_NAME"
ARGS=(--no-pager)
LINES=100
SINCE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -f | --follow) ARGS+=(-f); shift ;;
    -s | --since) SINCE="${2:?}"; shift 2 ;;
    -e | --errors) ARGS+=(-p err); shift ;;
    -n | --lines) LINES="${2:?}"; shift 2 ;;
    -c | --caddy) UNIT="caddy"; shift ;;
    -h | --help) usage_from_header; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
done

if [[ -n "$SINCE" ]]; then
  ARGS+=(--since "$SINCE")
else
  ARGS+=(-n "$LINES")
fi
exec journalctl -u "$UNIT" "${ARGS[@]}"
