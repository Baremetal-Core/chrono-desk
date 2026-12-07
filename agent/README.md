# Chrono Desk metrics agent

A small container that lets Chrono Desk show CPU, memory, swap, disk, temperature, load, uptime and network
throughput for another machine. It **connects out** to Chrono Desk every ~15 s, so nothing on the machine has to be
reachable (no open port, works behind NAT). A machine that is silent for 90 s shows as unreachable.

**Setup: [docs/AGENT-RUNBOOK.md](../docs/AGENT-RUNBOOK.md).** In short: install Docker on the machine, run
`sudo scripts/agent-token.sh NAME` on the server (or Settings › Servers › Create agent token on an admin display), and
paste the `docker run` command it prints.

| File | |
| --- | --- |
| `chrono-agent.py` | The agent (Python 3 standard library only) |
| `Dockerfile` | Image `ghcr.io/baremetal-core/chrono-agent` (amd64, arm64, armv7; non-root; host `/proc`, `/sys`, `/` read-only) built by `.github/workflows/agent-image.yml` |
| `compose.yaml` | Alternative to `docker run`, with the values in a `.env` file |
| `install-macos.sh` | Native install on a Mac as a launchd agent (served by Chrono Desk with the agent embedded; see the runbook's macOS section) |
| `test_chrono_agent.py` | Parser tests for the macOS readings (`python3 -m unittest agent/test_chrono_agent.py`) |

## Environment

| Variable | Meaning |
| --- | --- |
| `CHRONO_AGENT_SERVER` | Chrono Desk address, e.g. `https://falcon.local` (required) |
| `CHRONO_AGENT_TOKEN` / `CHRONO_AGENT_TOKEN_FILE` | The machine's `cda_…` token (required) |
| `CHRONO_AGENT_CA_B64` / `CHRONO_AGENT_CA` | Extra CA to trust (Caddy's local root), base64 PEM or file; added to the system CAs |
| `CHRONO_AGENT_HOST_PROC` / `CHRONO_AGENT_HOST_SYS` / `CHRONO_AGENT_DISK` | Host paths; the image sets `/host/proc`, `/host/sys`, `/host` |

Machines without the agent can still be watched by reachability (TCP port, HTTP URL), an existing Prometheus
`node_exporter`, or Home Assistant sensors. This server itself ("This server") is read directly by Chrono Desk and
needs no agent.
