#!/usr/bin/env python3
"""Chrono Desk metrics agent for one machine. Python 3.7+, Linux and macOS, standard library only. Runs in Docker, see
docs/AGENT-RUNBOOK.md (scripts/agent-token.sh prints the complete `docker run` command). On macOS it runs natively
under launchd instead (agent/install-macos.sh; Docker on a Mac would only see its Linux VM).

The agent connects out to Chrono Desk every ~15 s and posts
  {"cpu", "mem", "swap", "disk", "tempC", "load", "uptimeSec", "rxBytes", "txBytes",
   "memUsed", "memTotal", "swapUsed", "swapTotal", "diskUsed", "diskTotal",   (percentages, °C, bytes)
   "battery": {"pct", "charging", "onAc"} | null, "os": "linux" | "macos"}
to <server>/api/infra/agent/report with "Authorization: Bearer <token>"; nothing has to reach the machine. Values the
machine does not expose are null.

Environment:
  CHRONO_AGENT_SERVER    Chrono Desk address, e.g. https://falcon.local (required)
  CHRONO_AGENT_TOKEN / CHRONO_AGENT_TOKEN_FILE   the machine's token (cda_..., required)
  CHRONO_AGENT_CA_B64    extra CA to trust, base64 of a PEM (Caddy's local root); CHRONO_AGENT_CA: the same as a file.
                         Added to the system CAs, so public certificates keep working.
  CHRONO_AGENT_DISK      mount point for disk usage (default /; /host in the container image)
  CHRONO_AGENT_HOST_PROC / CHRONO_AGENT_HOST_SYS   where the host's /proc and /sys are (container: /host/proc, /host/sys)
"""

import base64
import glob
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request


def load_token():
    tok = os.environ.get("CHRONO_AGENT_TOKEN", "")
    path = os.environ.get("CHRONO_AGENT_TOKEN_FILE")
    if path:
        with open(path) as f:
            tok = f.read().strip()
    if len(tok) < 16:
        sys.exit("CHRONO_AGENT_TOKEN (>= 16 characters) is required")
    return tok


TOKEN = ""  # set in main()
DISK = os.environ.get("CHRONO_AGENT_DISK", "/")
PROC = os.environ.get("CHRONO_AGENT_HOST_PROC", "/proc").rstrip("/")
SYS = os.environ.get("CHRONO_AGENT_HOST_SYS", "/sys").rstrip("/")
VERSION = "5"
_cpu_prev = None


def cpu_times():
    with open(PROC + "/stat") as f:
        parts = [int(x) for x in f.readline().split()[1:]]
    idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
    return idle, sum(parts[:8])


def cpu_percent():
    """Busy share since the previous report (the first one samples 0.25 s)."""
    global _cpu_prev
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


def linux_metrics():
    m = meminfo()
    st = os.statvfs(DISK)
    with open(PROC + "/uptime") as f:
        uptime = float(f.read().split()[0])
    rx, tx = network()
    mem_total = m.get("MemTotal", 0)
    mem_used = mem_total - m.get("MemAvailable", m.get("MemFree", 0))
    swap_total = m.get("SwapTotal", 0)
    swap_used = swap_total - m.get("SwapFree", 0)
    disk_total = st.f_blocks * st.f_frsize
    disk_used = (st.f_blocks - st.f_bavail) * st.f_frsize
    return {
        "cpu": cpu_percent(),
        "mem": pct(mem_used, mem_total),
        "swap": pct(swap_used, swap_total),
        "disk": pct(disk_used, disk_total),
        "memUsed": mem_used,
        "memTotal": mem_total,
        "swapUsed": swap_used,
        "swapTotal": swap_total,
        "diskUsed": disk_used,
        "diskTotal": disk_total,
        "tempC": temperature(),
        "load": load1(),
        "uptimeSec": int(uptime),
        "rxBytes": rx,
        "txBytes": tx,
    }


# ---------- macOS (runs natively under launchd; see install-macos.sh) ----------


def run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def mac_cpu_ticks():
    """(idle, total) CPU ticks from host_statistics(HOST_CPU_LOAD_INFO), the source Activity Monitor uses."""
    import ctypes

    libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    libc.mach_host_self.restype = ctypes.c_uint32
    ticks = (ctypes.c_uint32 * 4)()  # user, system, idle, nice
    count = ctypes.c_uint32(4)
    if libc.host_statistics(libc.mach_host_self(), 3, ctypes.byref(ticks), ctypes.byref(count)) != 0:
        raise OSError("host_statistics failed")
    return ticks[2], sum(ticks)


_mac_prev = None


def mac_cpu_percent():
    global _mac_prev
    try:
        if _mac_prev is None:
            _mac_prev = mac_cpu_ticks()
            time.sleep(0.25)
        cur = mac_cpu_ticks()
    except (OSError, AttributeError):
        return None
    d_idle, d_total = cur[0] - _mac_prev[0], cur[1] - _mac_prev[1]
    _mac_prev = cur
    return None if d_total <= 0 else round(100.0 * (1 - d_idle / d_total), 1)


def parse_vm_stat(text, total):
    """Memory used as Activity Monitor counts it: app memory (anonymous − purgeable) + wired + compressed."""
    m = re.search(r"page size of (\d+) bytes", text)
    page = int(m.group(1)) if m else 4096
    pages = {k.strip(): int(v.strip().rstrip(".")) for k, v in re.findall(r"^([^:\n]+):\s+(\d+)\.?$", text, re.M)}
    wired = pages.get("Pages wired down", 0)
    compressed = pages.get("Pages occupied by compressor", 0)
    if "Anonymous pages" in pages:
        app = pages["Anonymous pages"] - pages.get("Pages purgeable", 0)
    else:
        app = pages.get("Pages active", 0)
    used = (max(0, app) + wired + compressed) * page
    return min(used, total) if total else used


def parse_swapusage(text):
    """'total = 2048.00M  used = 1024.50M  free = …' -> (total, used) bytes."""
    unit = {"K": 1024, "M": 1024**2, "G": 1024**3}
    vals = {k: float(n) * unit.get(u, 1) for k, n, u in re.findall(r"(total|used) = ([\d.]+)([KMG]?)", text)}
    return int(vals.get("total", 0)), int(vals.get("used", 0))


def parse_netstat(text):
    """Bytes in/out of physical interfaces (en*) from `netstat -ibn` (one <Link#> row per interface)."""
    rx = tx = 0
    for line in text.splitlines()[1:]:
        cols = line.split()
        if len(cols) < 8 or not cols[0].startswith("en") or not cols[2].startswith("<Link#"):
            continue
        try:
            rx += int(cols[-5])
            tx += int(cols[-2])
        except ValueError:
            pass
    return rx, tx


def parse_boottime(text, now):
    m = re.search(r"sec = (\d+)", text)
    return int(now - int(m.group(1))) if m else None


def parse_battery(text):
    """`pmset -g batt` -> {"pct", "charging", "onAc"}, or None on a Mac without a battery."""
    m = re.search(r"(\d+)%;\s*([^;]+);", text)
    if not m:
        return None
    state = m.group(2).strip().lower()
    on_ac = "'ac power'" in text.lower()
    return {"pct": int(m.group(1)), "charging": state in ("charging", "finishing charge"), "onAc": on_ac}


def mac_metrics():
    total = int(run(["sysctl", "-n", "hw.memsize"]).strip() or 0)
    used = parse_vm_stat(run(["vm_stat"]), total)
    swap_total, swap_used = parse_swapusage(run(["sysctl", "-n", "vm.swapusage"]))
    # The writable data volume (the sealed system volume is always nearly full).
    disk_path = "/System/Volumes/Data" if os.path.isdir("/System/Volumes/Data") else "/"
    st = os.statvfs(disk_path)
    disk_total = st.f_blocks * st.f_frsize
    disk_used = (st.f_blocks - st.f_bavail) * st.f_frsize
    rx, tx = parse_netstat(run(["netstat", "-ibn"]))
    return {
        "cpu": mac_cpu_percent(),
        "mem": pct(used, total),
        "swap": pct(swap_used, swap_total),
        "disk": pct(disk_used, disk_total),
        "memUsed": used,
        "memTotal": total,
        "swapUsed": swap_used,
        "swapTotal": swap_total,
        "diskUsed": disk_used,
        "diskTotal": disk_total,
        "tempC": None,  # needs root (powermetrics) on Apple Silicon
        "load": round(os.getloadavg()[0], 2),
        "uptimeSec": parse_boottime(run(["sysctl", "-n", "kern.boottime"]), time.time()),
        "rxBytes": rx,
        "txBytes": tx,
        "battery": parse_battery(run(["pmset", "-g", "batt"])),
        "os": "macos",
    }


def linux_battery():
    for b in glob.glob(SYS + "/class/power_supply/BAT*"):
        try:
            with open(b + "/capacity") as f:
                cap = int(f.read().strip())
            with open(b + "/status") as f:
                status = f.read().strip().lower()
        except (OSError, ValueError):
            continue
        return {"pct": cap, "charging": status == "charging", "onAc": status != "discharging"}
    return None


def metrics():
    if sys.platform == "darwin":
        return mac_metrics()
    m = linux_metrics()
    m["battery"] = linux_battery()
    m["os"] = "linux"
    return m


def log(msg):
    sys.stderr.write(msg + "\n")
    sys.stderr.flush()


def push(server):
    """Report forever; back off (up to 2 min) while the server is unreachable, and say so only when it changes."""
    url = server.rstrip("/") + "/api/infra/agent/report"
    ctx = ssl.create_default_context()
    ca_b64 = os.environ.get("CHRONO_AGENT_CA_B64", "").strip()
    if ca_b64:
        ctx.load_verify_locations(cadata=base64.b64decode(ca_b64).decode())
    elif os.environ.get("CHRONO_AGENT_CA"):
        ctx.load_verify_locations(cafile=os.environ["CHRONO_AGENT_CA"])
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
    global TOKEN
    TOKEN = load_token()
    server = os.environ.get("CHRONO_AGENT_SERVER", "").strip()
    if not server.startswith(("https://", "http://")):
        sys.exit("CHRONO_AGENT_SERVER (e.g. https://falcon.local) is required")
    push(server)


if __name__ == "__main__":
    main()
