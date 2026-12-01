#!/usr/bin/env python3
"""Chrono Desk metrics agent for one machine. Python 3.7+, Linux, standard library only.

Push mode (recommended): set CHRONO_AGENT_SERVER. The agent connects out to Chrono Desk every ~15 s and posts
  {"cpu", "mem", "swap", "disk", "tempC", "load", "uptimeSec", "rxBytes", "txBytes", "services"}
to <server>/api/infra/agent/report; nothing has to reach the machine (no open port). The reply may ask it to restart
services, which it does only for units in its own CHRONO_AGENT_RESTART list.

Pull mode (older setups): without CHRONO_AGENT_SERVER it listens instead (GET /metrics, POST /restart).

Every request carries "Authorization: Bearer <token>" (CHRONO_AGENT_TOKEN or CHRONO_AGENT_TOKEN_FILE). In push mode
the token comes from Chrono Desk (Settings > Servers > the machine > Create agent token). Missing values are null.

Environment:
  CHRONO_AGENT_SERVER    Chrono Desk address, e.g. https://falcon.local (enables push mode)
  CHRONO_AGENT_CA        CA certificate file to trust for the server (e.g. Caddy's local root); default: system CAs
  CHRONO_AGENT_CA_B64    the same certificate inline, base64 of the PEM file (what scripts/agent-token.sh prints)
  CHRONO_AGENT_TOKEN / CHRONO_AGENT_TOKEN_FILE   token (required, >= 16 characters)
  CHRONO_AGENT_SERVICES  comma list of systemd units to report as ok / not ok
  CHRONO_AGENT_RESTART   comma list of systemd units that may be restarted (needs root or a sudoers rule)
  CHRONO_AGENT_DISK      mount point for disk usage (default /; /host in the container image)
  CHRONO_AGENT_HOST_PROC / CHRONO_AGENT_HOST_SYS   where the host's /proc and /sys are (container: /host/proc, /host/sys)
  CHRONO_AGENT_BIND / CHRONO_AGENT_PORT            pull mode only (default 0.0.0.0:9101)
"""

import base64
import glob
import hmac
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def env_list(name):
    return [s.strip() for s in os.environ.get(name, "").split(",") if s.strip()]


def load_token():
    tok = os.environ.get("CHRONO_AGENT_TOKEN", "")
    path = os.environ.get("CHRONO_AGENT_TOKEN_FILE")
    if path:
        with open(path) as f:
            tok = f.read().strip()
    if len(tok) < 16:
        sys.exit("CHRONO_AGENT_TOKEN (>= 16 characters) is required")
    return tok


TOKEN = load_token()
SERVICES = env_list("CHRONO_AGENT_SERVICES")
RESTARTABLE = set(env_list("CHRONO_AGENT_RESTART"))
DISK = os.environ.get("CHRONO_AGENT_DISK", "/")
PROC = os.environ.get("CHRONO_AGENT_HOST_PROC", "/proc").rstrip("/")
SYS = os.environ.get("CHRONO_AGENT_HOST_SYS", "/sys").rstrip("/")
VERSION = "2"
_cpu_lock = threading.Lock()
_cpu_prev = None


def cpu_times():
    with open(PROC + "/stat") as f:
        parts = [int(x) for x in f.readline().split()[1:]]
    idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
    return idle, sum(parts[:8])


def cpu_percent():
    """Busy share since the previous request (the first request samples 0.25 s)."""
    global _cpu_prev
    with _cpu_lock:
        if _cpu_prev is None:
            _cpu_prev = cpu_times()
            time.sleep(0.25)
        cur = cpu_times()
        d_idle, d_total = cur[0] - _cpu_prev[0], cur[1] - _cpu_prev[1]
        _cpu_prev = cur
    return None if d_total <= 0 else round(100.0 * (1 - d_idle / d_total), 1)


def meminfo():
    out = {}
    with open(PROC + "/meminfo") as f:
        for line in f:
            k, v = line.split(":", 1)
            out[k] = int(v.split()[0]) * 1024
    return out


def pct(used, total):
    return round(100.0 * used / total, 1) if total else None


def temperature():
    temps = []
    for p in glob.glob(SYS + "/class/thermal/thermal_zone*/temp") + glob.glob(SYS + "/class/hwmon/hwmon*/temp*_input"):
        try:
            with open(p) as f:
                temps.append(int(f.read().strip()) / 1000.0)
        except (OSError, ValueError):
            pass
    temps = [t for t in temps if -40 < t < 150]
    return round(max(temps), 1) if temps else None


def network():
    rx = tx = 0
    with open(PROC + "/1/net/dev" if PROC != "/proc" else "/proc/net/dev") as f:  # host netns via PID 1
        for line in f.readlines()[2:]:
            name, data = line.split(":", 1)
            name = name.strip()
            if name == "lo" or name.startswith(("veth", "docker", "br-")):
                continue
            cols = data.split()
            rx += int(cols[0])
            tx += int(cols[8])
    return rx, tx


def load1():
    try:
        with open(PROC + "/loadavg") as f:
            return round(float(f.read().split()[0]), 2)
    except (OSError, ValueError, IndexError):
        return None


def service_ok(unit):
    try:
        return subprocess.run(["systemctl", "is-active", "--quiet", unit], timeout=5).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def metrics():
    m = meminfo()
    st = os.statvfs(DISK)
    with open(PROC + "/uptime") as f:
        uptime = float(f.read().split()[0])
    rx, tx = network()
    return {
        "cpu": cpu_percent(),
        "mem": pct(m.get("MemTotal", 0) - m.get("MemAvailable", m.get("MemFree", 0)), m.get("MemTotal", 0)),
        "swap": pct(m.get("SwapTotal", 0) - m.get("SwapFree", 0), m.get("SwapTotal", 0)),
        "disk": pct((st.f_blocks - st.f_bavail) * st.f_frsize, st.f_blocks * st.f_frsize),
        "tempC": temperature(),
        "load": load1(),
        "uptimeSec": int(uptime),
        "rxBytes": rx,
        "txBytes": tx,
        "services": [{"name": s, "ok": service_ok(s)} for s in SERVICES],
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "chrono-agent/1"

    def _authorized(self):
        got = self.headers.get("Authorization", "")
        return hmac.compare_digest(got.encode(), ("Bearer " + TOKEN).encode())

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if not self._authorized():
            return self._send(401, {"error": "unauthorized"})
        if self.path.split("?")[0] != "/metrics":
            return self._send(404, {"error": "not found"})
        self._send(200, metrics())

    def do_POST(self):
        if not self._authorized():
            return self._send(401, {"error": "unauthorized"})
        if self.path != "/restart":
            return self._send(404, {"error": "not found"})
        try:
            length = min(int(self.headers.get("Content-Length", "0")), 1024)
            service = json.loads(self.rfile.read(length) or b"{}").get("service", "")
        except (ValueError, AttributeError):
            return self._send(400, {"error": "bad request"})
        if service not in RESTARTABLE:
            return self._send(403, {"error": "service not allowed"})
        ok = restart(service)
        self._send(200 if ok else 500, {"ok": ok})

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))


def restart(service):
    if service not in RESTARTABLE:
        log("restart %s refused: not in CHRONO_AGENT_RESTART" % service)
        return False
    cmd = ["systemctl", "restart", service] if os.geteuid() == 0 else ["sudo", "-n", "systemctl", "restart", service]
    try:
        ok = subprocess.run(cmd, timeout=60).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        ok = False
    log("restart %s: %s" % (service, "ok" if ok else "failed"))
    return ok


def log(msg):
    sys.stderr.write(msg + "\n")
    sys.stderr.flush()


def push(server):
    """Report forever; back off (up to 2 min) while the server is unreachable, and say so only when it changes."""
    import ssl
    import urllib.error
    import urllib.request

    url = server.rstrip("/") + "/api/infra/agent/report"
    ca = os.environ.get("CHRONO_AGENT_CA")
    ca_b64 = os.environ.get("CHRONO_AGENT_CA_B64", "").strip()
    if ca_b64:
        ctx = ssl.create_default_context(cadata=base64.b64decode(ca_b64).decode())
    elif ca:
        ctx = ssl.create_default_context(cafile=ca)
    else:
        ctx = ssl.create_default_context()
    interval, delay, failing = 15, 15, None
    log("chrono-agent %s pushing to %s" % (VERSION, url))
    while True:
        try:
            body = json.dumps(metrics()).encode()
            req = urllib.request.Request(url, data=body, method="POST", headers={"Content-Type": "application/json", "Authorization": "Bearer " + TOKEN, "X-Chrono-Desk": "1", "User-Agent": "chrono-agent/" + VERSION})
            with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
                reply = json.loads(r.read() or b"{}")
            if failing:
                log("connected again")
            failing = None
            interval = max(5, min(300, int(reply.get("intervalSec", interval))))
            delay = interval
            for service in reply.get("restart", []) or []:
                restart(str(service))
        except urllib.error.HTTPError as e:
            msg = "server refused the report: HTTP %d%s" % (e.code, " (wrong or replaced token?)" if e.code == 401 else "")
            if msg != failing:
                log(msg)
            failing = msg
            delay = min(120, delay * 2)
        except Exception as e:  # network down, TLS, DNS...
            msg = "cannot reach %s: %s" % (server, e)
            if msg != failing:
                log(msg)
            failing = msg
            delay = min(120, delay * 2)
        time.sleep(delay)


def main():
    server = os.environ.get("CHRONO_AGENT_SERVER")
    if server:
        return push(server)
    bind = os.environ.get("CHRONO_AGENT_BIND", "0.0.0.0")
    port = int(os.environ.get("CHRONO_AGENT_PORT", "9101"))
    srv = ThreadingHTTPServer((bind, port), Handler)
    sys.stderr.write("chrono-agent listening on %s:%d\n" % (bind, port))
    srv.serve_forever()


if __name__ == "__main__":
    main()
