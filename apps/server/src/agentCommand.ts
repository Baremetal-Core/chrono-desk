import { createSocket } from "node:dgram";
import { get as httpGet } from "node:http";
import { networkInterfaces } from "node:os";
import agentSource from "../../../agent/chrono-agent.py";
import macInstaller from "../../../agent/install-macos.sh";

export const AGENT_IMAGE = "ghcr.io/baremetal-core/chrono-agent:latest";

/**
 * Caddy's local root certificate (base64 of the PEM) from its admin API, so agents can trust `tls internal`
 * without copying a file. Null when Caddy is not there or does not use a local CA.
 */
export function caddyRootCaB64(adminUrl = process.env.CADDY_ADMIN ?? "http://127.0.0.1:2019"): Promise<string | null> {
  // Plain node:http: fetch() adds Sec-Fetch-Mode, which makes Caddy's admin API demand a browser Origin.
  return new Promise((resolve) => {
    const req = httpGet(new URL("/pki/ca/local", adminUrl), { timeout: 2000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => (body = (body + c).slice(0, 64_000)));
      res.on("end", () => {
        try {
          const pem = res.statusCode === 200 ? (JSON.parse(body) as { root_certificate?: unknown }).root_certificate : null;
          resolve(typeof pem === "string" && pem.includes("BEGIN CERTIFICATE") ? Buffer.from(pem).toString("base64") : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

/** This machine's LAN IPv4 (skipping loopback, Docker bridges and Tailscale), or null. */
export async function lanIp(): Promise<string | null> {
  try {
    for (const [name, addrs] of Object.entries(networkInterfaces())) {
      if (/^(lo|docker|br-|veth|tailscale|virbr|cni|flannel)/.test(name)) continue;
      const a = addrs?.find((x) => x.family === "IPv4" && !x.internal);
      if (a) return a.address;
    }
    return null;
  } catch {
    // The systemd unit allows no AF_NETLINK, so listing interfaces fails there. Ask the kernel which source address
    // it would use towards the internet instead (a connected UDP socket sends nothing).
    return new Promise((resolve) => {
      const sock = createSocket("udp4");
      const done = (v: string | null) => (sock.close(), resolve(v));
      sock.once("error", () => done(null));
      sock.connect(53, "1.1.1.1", () => {
        const a = sock.address().address;
        done(a && a !== "0.0.0.0" && !a.startsWith("127.") ? a : null);
      });
    });
  }
}

/**
 * The `docker run` line for a push agent. `.local` names are mapped with --add-host because mDNS does not work inside
 * containers; an explicit `ip` always is.
 */
export function agentRunCommand(o: { server: string; token: string; caB64: string | null; ip?: string | null; mapHost?: boolean }): string {
  const host = new URL(o.server).hostname;
  const isIp = /^[\d.]+$/.test(host) || host.includes(":");
  const map = o.ip && !isIp && (o.mapHost || host.endsWith(".local"));
  return [
    "docker run -d --name chrono-agent --restart unless-stopped \\",
    "  --read-only \\",
    "  -v /proc:/host/proc:ro -v /sys:/host/sys:ro -v /:/host:ro \\",
    ...(map ? [`  --add-host ${host}:${o.ip} \\`] : []),
    `  -e CHRONO_AGENT_SERVER=${o.server.replace(/\/+$/, "")} \\`,
    `  -e CHRONO_AGENT_TOKEN=${o.token} \\`,
    ...(o.caB64 && o.server.startsWith("https:") ? [`  -e CHRONO_AGENT_CA_B64=${o.caB64} \\`] : []),
    `  ${AGENT_IMAGE}`,
  ].join("\n");
}

/** The macOS installer with the agent and this server's CA filled in (it contains no secrets). */
export function macInstallScript(caB64: string | null): string {
  return macInstaller.replace("__CHRONO_AGENT_B64__", Buffer.from(agentSource).toString("base64")).replace("__CHRONO_CA_B64__", caB64 ?? "");
}

/**
 * One line for Terminal on the Mac: downloads the installer from this server (trusting only its CA when it has one)
 * and runs it with the machine's token.
 */
export function agentMacCommand(o: { server: string; token: string; caB64: string | null }): string {
  const server = o.server.replace(/\/+$/, "");
  const ca = o.caB64 && server.startsWith("https:") ? `--cacert <(echo '${o.caB64}' | base64 -D) ` : "";
  return `curl -fsSL ${ca}${server}/api/infra/agent/install-macos.sh | bash -s -- --server ${server} --token ${o.token}`;
}
