# Chrono Desk metrics agent

A single Python file (standard library only, Python 3.7+, Linux) that lets Chrono Desk show CPU, memory, swap,
disk, temperature, load, uptime, network throughput and service health for a machine — light enough for a
BeagleBone Black. Machines without the agent can still be monitored by reachability (TCP/HTTP), by an existing
Prometheus `node_exporter`, or by Home Assistant sensors.

## Install on the monitored machine

```bash
sudo install -d /usr/local/lib/chrono-agent /etc/chrono-agent
sudo install -m 755 chrono-agent.py /usr/local/lib/chrono-agent/
openssl rand -hex 24 | sudo tee /etc/chrono-agent/token >/dev/null && sudo chmod 600 /etc/chrono-agent/token
sudo install -m 644 chrono-agent.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now chrono-agent
curl -s -H "Authorization: Bearer $(sudo cat /etc/chrono-agent/token)" http://localhost:9101/metrics
```

Then in Chrono Desk (admin display): **Settings → Servers → Add machine**, metrics source **Agent**, URL
`http://<machine>:9101/metrics`, and paste the token into **Agent token** (stored only on the Chrono Desk server,
in `secrets.json`, never sent to displays).

Allow port 9101 only from the Chrono Desk server, e.g. `sudo ufw allow from 192.168.1.74 to any port 9101 proto tcp`.

## Endpoints

| Method | Path | Body / response |
| --- | --- | --- |
| GET | `/metrics` | `{cpu, mem, swap, disk, tempC, load, uptimeSec, rxBytes, txBytes, services:[{name, ok}]}` — percentages, °C, byte counters; `null` when the machine does not expose a value |
| POST | `/restart` | `{"service": "smbd"}` → `{ok}`; 403 unless the unit is in `CHRONO_AGENT_RESTART` |

Every request needs `Authorization: Bearer <token>` (compared in constant time).

## Settings (environment)

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHRONO_AGENT_TOKEN` / `CHRONO_AGENT_TOKEN_FILE` | — | Shared secret, ≥ 16 characters (required) |
| `CHRONO_AGENT_BIND` / `CHRONO_AGENT_PORT` | `0.0.0.0` / `9101` | Listen address |
| `CHRONO_AGENT_SERVICES` | — | systemd units to report (`ssh,docker,smbd`) |
| `CHRONO_AGENT_RESTART` | — | Units Chrono Desk may restart. Empty = restarting disabled |
| `CHRONO_AGENT_DISK` | `/` | Mount point for disk usage |

## Restarting services

Off by default. A restart needs **all** of: the unit in the agent's `CHRONO_AGENT_RESTART`, the unit in the
device's "Services that may be restarted" list in Chrono Desk, an **admin** display, and a confirmation tap.
The agent then needs root (or a sudoers rule such as
`chrono ALL=(root) NOPASSWD: /usr/bin/systemctl restart smbd`), see the comments in `chrono-agent.service`.
There is deliberately no shutdown, reboot or arbitrary command endpoint.
