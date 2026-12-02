import os from "node:os";
import { readFile, statfs } from "node:fs/promises";
import { readFileSync } from "node:fs";
import type { SystemStatus } from "@chrono-desk/shared";

function readVersion(): string {
  try {
    const url = new URL("../package.json", import.meta.url);
    return (JSON.parse(readFileSync(url, "utf8")) as { version?: string }).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export const APP_VERSION = readVersion();

async function cpuTemp(): Promise<number | null> {
  try {
    const v = Number((await readFile("/sys/class/thermal/thermal_zone0/temp", "utf8")).trim());
    return Number.isFinite(v) ? v / 1000 : null;
  } catch {
    return null;
  }
}

type CpuTimes = { idle: number; total: number };
const cpuTimes = (): CpuTimes =>
  os.cpus().reduce(
    (acc, c) => {
      const t = c.times;
      acc.idle += t.idle;
      acc.total += t.user + t.nice + t.sys + t.irq + t.idle;
      return acc;
    },
    { idle: 0, total: 0 },
  );

/** Busy share between two samples, or null when there is nothing to compare. */
export function cpuPercent(a: CpuTimes, b: CpuTimes): number | null {
  const total = b.total - a.total;
  if (total <= 0) return null;
  return Math.min(100, Math.max(0, (1 - (b.idle - a.idle) / total) * 100));
}

let lastCpu: { at: number; times: CpuTimes } | null = null;

/** CPU utilisation since the previous request (sampling briefly on the first one). */
async function cpuUsage(): Promise<number | null> {
  if (!lastCpu || Date.now() - lastCpu.at > 5 * 60_000) {
    lastCpu = { at: Date.now(), times: cpuTimes() };
    await new Promise((r) => setTimeout(r, 250));
  }
  const now = cpuTimes();
  const pct = cpuPercent(lastCpu.times, now);
  lastCpu = { at: Date.now(), times: now };
  return pct;
}

/** MemAvailable counts reclaimable cache as free; os.freemem() does not and overstates usage on Linux. */
export function memAvailable(meminfo: string): number | null {
  const m = /^MemAvailable:\s+(\d+)\s+kB/m.exec(meminfo);
  return m ? Number(m[1]) * 1024 : null;
}

/** Swap total and used bytes from /proc/meminfo. */
export function swapOf(meminfo: string): { total: number; used: number } | null {
  const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)\\s+kB`, "m").exec(meminfo)?.[1] ?? NaN) * 1024;
  const total = kb("SwapTotal");
  const free = kb("SwapFree");
  return Number.isFinite(total) && Number.isFinite(free) ? { total, used: Math.max(0, total - free) } : null;
}

export async function getSystemStatus(dataDir: string): Promise<SystemStatus> {
  let diskTotal: number | null = null;
  let diskUsed: number | null = null;
  try {
    const s = await statfs(dataDir);
    diskTotal = s.blocks * s.bsize;
    diskUsed = (s.blocks - s.bfree) * s.bsize;
  } catch {
    /* data dir missing: leave null */
  }
  const [a = 0, b = 0, c = 0] = os.loadavg();
  const memTotal = os.totalmem();
  const meminfo = await readFile("/proc/meminfo", "utf8").catch(() => "");
  const available = memAvailable(meminfo);
  const swap = swapOf(meminfo);
  return {
    hostname: os.hostname(),
    uptimeSec: Math.round(os.uptime()),
    load: [a, b, c],
    cpuTempC: await cpuTemp(),
    memTotal,
    memUsed: memTotal - (available ?? os.freemem()),
    cpuPercent: await cpuUsage(),
    diskTotal,
    diskUsed,
    swapTotal: swap?.total ?? null,
    swapUsed: swap?.used ?? null,
    nodeVersion: process.version,
    appVersion: APP_VERSION,
  };
}
