# Agent runbook

How to get CPU, memory, disk, temperature and network numbers from another machine onto the dashboard. The agent runs
in Docker on that machine and **connects out** to Chrono Desk. Nothing on the machine has to be reachable.

Five steps: **build/upload** the image (usually automatic), **install Docker** on the machine, **create a token** on
the server, **start** the container, **check** it.

## 1. Build and upload the image

### Automatic (normal case)

Every push to `main` that touches `agent/` makes GitHub Actions (`.github/workflows/agent-image.yml`) build the image
for amd64, arm64 and armv7 and upload it as:

```
ghcr.io/baremetal-core/chrono-agent:latest
ghcr.io/baremetal-core/chrono-agent:<commit sha>
```

To rebuild without a code change: GitHub → Actions → *Agent image* → Run workflow.

### Make the image public (once)

GitHub creates new packages as **private**, so machines cannot download it without logging in. Change it once:
GitHub → Baremetal-Core → Packages → `chrono-agent` → Package settings → Change visibility → Public.
(The image contains no secrets; the token is passed when the container starts.)

### Manual (no GitHub Actions)

On any machine with Docker, in the repository:

```bash
# A GitHub token (classic) with the write:packages scope
echo "$GITHUB_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin
docker buildx create --use --name multi 2>/dev/null || docker buildx use multi
docker buildx build --platform linux/amd64,linux/arm64,linux/arm/v7 \
  -t ghcr.io/baremetal-core/chrono-agent:latest --push agent
```

For a quick single-architecture image to test locally: `docker build -t chrono-agent:test agent`.

## 2. Install Docker on a fresh machine

Ubuntu, Debian and Raspberry Pi OS (amd64, arm64, armv7):

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker       # start now and at every boot
sudo usermod -aG docker "$USER"          # optional: use docker without sudo (log out and in again)
docker run --rm hello-world              # check (with sudo if you skipped the line above)
```

Then download the image to check that it can be pulled:

```bash
docker pull ghcr.io/baremetal-core/chrono-agent:latest
```

`denied` or `unauthorized` here means the package is still private (step 1).

## 3. Create a token (on the Chrono Desk server, e.g. falcon)

```bash
cd ~/dev/repos/chrono-desk
sudo ./scripts/agent-token.sh "NAS" --note "Storage server"
```

This adds the machine to Infrastructure with metrics source *Agent (push)*, creates its token, and prints the full
`docker run` command with the token and the server's local certificate already filled in:

```
docker run -d --name chrono-agent --restart unless-stopped \
  --read-only \
  -v /proc:/host/proc:ro -v /sys:/host/sys:ro -v /:/host:ro \
  --add-host falcon.local:192.168.1.74 \
  -e CHRONO_AGENT_SERVER=https://falcon.local \
  -e CHRONO_AGENT_TOKEN=cda_… \
  -e CHRONO_AGENT_CA_B64=LS0tLS1CRUdJTi… \
  ghcr.io/baremetal-core/chrono-agent:latest
```

- The token is shown **only once**. If you lose it, run the script again for the same name: you get a new token and
  the old one stops working.
- `--server URL` if the machine should use another address (e.g. a Tailscale name); `--ip ADDR` if the LAN IP it
  guessed is wrong.
- Same thing from an admin display: Settings → Servers → Add machine → metrics *Agent (Docker)* → Save →
  *Create agent token*. It shows the same command with a Copy button.
- The falcon entry ("This server") needs none of this: Chrono Desk reads its own machine directly.

## 4. Start the container (on the machine)

Paste the printed command. `--restart unless-stopped` together with Docker being enabled at boot (step 2) keeps the
agent running after reboots and crashes.

## 5. Check

```bash
docker logs -f chrono-agent
# chrono-agent 2 pushing to https://falcon.local/api/infra/agent/report
```

No more lines means it is working (it only logs problems). The machine turns *online* in Infrastructure within ~15 s.

## macOS (MacBook, Mac mini…)

Docker on a Mac runs containers in a hidden Linux VM, so the container would report that VM, not the Mac. Macs run
the agent natively instead, as a launchd agent of the logged-in user (no Docker, no sudo):

1. Python 3 must be there: `xcode-select --install` (Apple's Command Line Tools) or `brew install python`.
2. On falcon: `sudo ./scripts/agent-token.sh "MBP 16" --macos` (or Settings › Servers › Create agent token › macOS).
3. Paste the printed line into Terminal on the Mac:
   ```
   curl -fsSL --cacert <(echo '…' | base64 -D) https://falcon.local/api/infra/agent/install-macos.sh | bash -s -- --server https://falcon.local --token cda_…
   ```
   falcon serves the installer with the agent and its certificate inside; `--cacert` makes curl trust only falcon.

It reports CPU, memory (as Activity Monitor counts it), swap, disk (the data volume), network, uptime, load and the
battery. Not available: CPU temperature (needs root on Apple Silicon). It starts at login and reports while the Mac is
awake; a sleeping or closed MacBook shows as *unreachable* after 90 s and comes back on its own.

| Task (on the Mac) | Command |
| --- | --- |
| Log | `tail -f ~/Library/Logs/chrono-agent.log` |
| Update / new token | run the step 3 line again (from step 2) |
| Stop / start | `launchctl bootout gui/$(id -u)/com.baremetal.chrono-agent` / run step 3 again |
| Remove | `curl -fsSL --cacert … https://falcon.local/api/infra/agent/install-macos.sh \| bash -s -- --uninstall` |

## Maintenance

| Task | Command (on the machine) |
| --- | --- |
| Update to the newest image | `docker pull ghcr.io/baremetal-core/chrono-agent:latest`, then `docker rm -f chrono-agent` and run the step 3 command again |
| Stop / start | `docker stop chrono-agent` / `docker start chrono-agent` |
| Remove | `docker rm -f chrono-agent` (and delete the machine in Settings → Servers) |
| New token | step 3 again, then `docker rm -f chrono-agent` and run the new command |

Keep the printed command somewhere private (it contains the token) if you want to repeat updates without making a new
token. `docker inspect chrono-agent` also shows it to anyone allowed to use Docker on that machine.

## Troubleshooting

| `docker logs` says | Cause and fix |
| --- | --- |
| `server refused the report: HTTP 401` | Wrong or replaced token: step 3 again |
| `cannot reach https://falcon.local: … Name or service not known` | Name does not resolve: rerun step 3 with `--ip <server LAN IP>` (adds `--add-host`) |
| `… CERTIFICATE_VERIFY_FAILED` | The certificate was not embedded (script warned "Caddy root certificate not found"), or `--server` uses an IP/name that the certificate does not cover. Use `falcon.local` |
| `cannot reach …: timed out` | A firewall or another network: test with `curl -k https://falcon.local/api/health` from the machine |
| Machine shows *unreachable* in Chrono Desk | No report for 90 s: is the container running (`docker ps`)? |
