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
  return {
    hostname: os.hostname(),
    uptimeSec: Math.round(os.uptime()),
    load: [a, b, c],
    cpuTempC: await cpuTemp(),
    memTotal,
    memUsed: memTotal - os.freemem(),
    diskTotal,
    diskUsed,
    nodeVersion: process.version,
    appVersion: APP_VERSION,
  };
}
