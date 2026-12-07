#!/usr/bin/env bash
# Chrono Desk agent for macOS: installs it as a launchd agent for the logged-in user (no sudo, no Docker; Docker on a
# Mac would only see its Linux VM). Starts at login and is restarted if it ever stops.
#
# Normally fetched from Chrono Desk itself, which fills in the agent and its certificate; Settings › Servers or
# `sudo scripts/agent-token.sh NAME --macos` print the full command:
#   curl -fsSL --cacert <(echo '<ca>' | base64 -D) https://falcon.local/api/infra/agent/install-macos.sh | bash -s -- --server https://falcon.local --token cda_…
# From a checkout:  bash agent/install-macos.sh --server URL --token cda_… [--ca-b64 B64]
# Remove:           bash install-macos.sh --uninstall
set -euo pipefail

LABEL="com.baremetal.chrono-agent"
DIR="$HOME/Library/Application Support/ChronoAgent"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/chrono-agent.log"
# Filled in when served by Chrono Desk (left as-is in the repository copy).
EMBEDDED_CA_B64="__CHRONO_CA_B64__"
EMBEDDED_AGENT_B64="__CHRONO_AGENT_B64__"

die() {
  echo "chrono-agent: $*" >&2
  exit 1
}

server="" token="" ca="" uninstall=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --server) server="${2:-}"; shift 2 ;;
    --token) token="${2:-}"; shift 2 ;;
    --ca-b64) ca="${2:-}"; shift 2 ;;
    --uninstall) uninstall=1; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done
[[ $(uname -s) == Darwin ]] || die "this installer is for macOS; on Linux use the Docker command"

if ((uninstall)); then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -rf "$PLIST" "$DIR"
  echo "Chrono Desk agent removed (also delete the machine in Settings › Servers)."
  exit 0
fi

[[ $server == http://* || $server == https://* ]] || die "--server URL is required (e.g. https://falcon.local)"
[[ $token == cda_* ]] || die "--token cda_… is required"
[[ -z $ca && $EMBEDDED_CA_B64 != __CHRONO_* ]] && ca="$EMBEDDED_CA_B64"

# Python 3 with ssl and ctypes: Homebrew's, or Apple's once the Command Line Tools are installed.
py=""
for p in /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  [[ -x $p ]] || continue
  [[ $p == /usr/bin/python3 ]] && ! xcode-select -p >/dev/null 2>&1 && continue # only a stub without the tools
  "$p" -c 'import ssl, ctypes' 2>/dev/null && py="$p" && break
done
[[ -n $py ]] || die "Python 3 not found: run 'xcode-select --install' (or 'brew install python'), then this command again"

mkdir -p "$DIR" "$(dirname "$PLIST")" "$(dirname "$LOG")"
if [[ $EMBEDDED_AGENT_B64 != __CHRONO_* ]]; then
  echo "$EMBEDDED_AGENT_B64" | base64 -D >"$DIR/chrono-agent.py"
else
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/chrono-agent.py"
  [[ -f $src ]] || die "chrono-agent.py not found next to this script"
  cp "$src" "$DIR/chrono-agent.py"
fi

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }
umask 077 # the plist holds the token
cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$(xml "$py")</string><string>$(xml "$DIR/chrono-agent.py")</string></array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CHRONO_AGENT_SERVER</key><string>$(xml "$server")</string>
    <key>CHRONO_AGENT_TOKEN</key><string>$(xml "$token")</string>
    <key>CHRONO_AGENT_CA_B64</key><string>$(xml "$ca")</string>
    <key>PYTHONUNBUFFERED</key><string>1</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardErrorPath</key><string>$(xml "$LOG")</string>
  <key>StandardOutPath</key><string>$(xml "$LOG")</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 3
echo "Chrono Desk agent installed ($py). It reports while you are logged in and the Mac is awake."
echo "Log: tail -f ~/Library/Logs/chrono-agent.log"
tail -n 3 "$LOG" 2>/dev/null || true
