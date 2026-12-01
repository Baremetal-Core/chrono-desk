# Chrono Desk metrics agent

A single Python file (standard library only, Python 3.7+, Linux) that lets Chrono Desk show CPU, memory, swap,
disk, temperature, load, uptime, network throughput and service health for a machine — light enough for a
BeagleBone Black. Machines without the agent can still be monitored by reachability (TCP/HTTP), by an existing
Prometheus `node_exporter`, or by Home Assistant sensors.

## How it connects

The agent **connects out** to Chrono Desk every ~15 s and reports its numbers (push mode). Nothing has to reach the
monitored machine: no open port, no firewall rule, and it works behind NAT or on another network as long as the machine
can reach `https://falcon.local`. If a machine goes quiet for 90 s, the dashboard shows it as unreachable. Restart
requests ride on the reply to its next report.

1. **Chrono Desk (admin display):** Settings › Servers › Add machine, metrics source **Agent (push)**, Save, then
   **Create agent token**. The token is shown once; the server keeps only its hash. Creating a new one revokes the old.
2. **The machine:** put the token in a file, copy Chrono Desk's local root certificate next to it (the same
   `chrono-root-ca.crt` as in docs/TRUST-CERTIFICATE.md; on falcon:
   `sudo cat /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`), and start the agent one of two ways.

### A. Docker (any machine with Docker; the image is multi-arch: amd64, arm64, armv7)

```bash
mkdir -p ~/chrono-agent && cd ~/chrono-agent
curl -fsSLO https://raw.githubusercontent.com/Baremetal-Core/chrono-desk/main/agent/compose.yaml
printf '%s' 'cda_…paste the token…' > token && chmod 600 token
cp /path/to/chrono-root-ca.crt .
docker compose up -d && docker compose logs -f     # "chrono-agent 2 pushing to https://falcon.local/…"
```

`restart: unless-stopped` brings it back after reboots (Docker itself must be enabled at boot:
`sudo systemctl enable docker`). The container reads the host's `/proc`, `/sys` and `/` read-only. It cannot check or
restart **systemd services** (that needs the host's init); use B for those.

The image is published to `ghcr.io/baremetal-core/chrono-agent` by `.github/workflows/agent-image.yml`. GitHub creates
new packages as private: make it public once (GitHub › Packages › chrono-agent › Package settings › Change
visibility) or `docker login ghcr.io` on each machine.

### B. systemd (no Docker; also needed for service checks and restarts)

```bash
sudo install -d /usr/local/lib/chrono-agent /etc/chrono-agent
sudo install -m 755 chrono-agent.py /usr/local/lib/chrono-agent/
printf '%s' 'cda_…paste the token…' | sudo tee /etc/chrono-agent/token >/dev/null && sudo chmod 600 /etc/chrono-agent/token
sudo install -m 644 /path/to/chrono-root-ca.crt /etc/chrono-agent/
sudo install -m 644 chrono-agent.service /etc/systemd/system/   # edit CHRONO_AGENT_SERVER if not falcon.local
sudo systemctl daemon-reload && sudo systemctl enable --now chrono-agent
journalctl -u chrono-agent -f
```

`enable` starts it at every boot and `Restart=always` restarts it if it ever exits.

### Older pull mode

Without `CHRONO_AGENT_SERVER` the agent listens on port 9101 instead and Chrono Desk polls it (metrics source
**Agent (pull)** with a URL and token). Existing setups keep working; new ones should use push.

## Endpoints (pull mode)

| Method | Path | Body / response |
| --- | --- | --- |
| GET | `/metrics` | `{cpu, mem, swap, disk, tempC, load, uptimeSec, rxBytes, txBytes, services:[{name, ok}]}` — percentages, °C, byte counters; `null` when the machine does not expose a value |
| POST | `/restart` | `{"service": "smbd"}` → `{ok}`; 403 unless the unit is in `CHRONO_AGENT_RESTART` |

Every request needs `Authorization: Bearer <token>` (compared in constant time).

## Settings (environment)

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHRONO_AGENT_SERVER` | — | Chrono Desk address (`https://falcon.local`); enables push mode |
| `CHRONO_AGENT_CA` | system CAs | CA certificate to trust for the server (Caddy's local root) |
| `CHRONO_AGENT_TOKEN` / `CHRONO_AGENT_TOKEN_FILE` | — | Token, ≥ 16 characters (required) |
| `CHRONO_AGENT_HOST_PROC` / `CHRONO_AGENT_HOST_SYS` | `/proc` / `/sys` | Host paths (the image sets `/host/proc`, `/host/sys`) |
| `CHRONO_AGENT_BIND` / `CHRONO_AGENT_PORT` | `0.0.0.0` / `9101` | Pull mode only: listen address |
| `CHRONO_AGENT_SERVICES` | — | systemd units to report (`ssh,docker,smbd`) |
| `CHRONO_AGENT_RESTART` | — | Units Chrono Desk may restart. Empty = restarting disabled |
| `CHRONO_AGENT_DISK` | `/` | Mount point for disk usage |

## Restarting services

Off by default. A restart needs **all** of: the unit in the agent's `CHRONO_AGENT_RESTART`, the unit in the
device's "Services that may be restarted" list in Chrono Desk, an **admin** display, and a confirmation tap. In push
mode the request is delivered with the agent's next report (within ~15 s).
The agent then needs root (or a sudoers rule such as
`chrono ALL=(root) NOPASSWD: /usr/bin/systemctl restart smbd`), see the comments in `chrono-agent.service`.
There is deliberately no shutdown, reboot or arbitrary command endpoint.
