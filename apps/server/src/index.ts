import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR ?? "./data");

// `node dist/index.js pair-code [--role admin|control]`: prints a one-time pairing code (valid 10 minutes).
// Being able to write the data directory is what authorizes it; see scripts/pair.sh.
if (process.argv[2] === "pair-code") {
  const i = process.argv.indexOf("--role");
  const role = i > 0 ? process.argv[i + 1] : "admin";
  if (role !== "admin" && role !== "control") {
    console.error("usage: pair-code [--role admin|control]");
    process.exit(2);
  }
  const { AuthStore } = await import("./auth.js");
  const { code, expiresAt } = await new AuthStore(dataDir).createCode(role);
  console.log(`${code.slice(0, 4)} ${code.slice(4)}`);
  console.error(`role: ${role}; expires ${new Date(expiresAt).toLocaleTimeString()}. Enter it in Settings → Devices on the display.`);
  process.exit(0);
}

// `node dist/index.js agent-token --name NAME --server URL [--note TEXT] [--ip ADDR]`: adds (or switches) a machine to
// a push agent through the running server's local API and prints {"id","name","token","command","caFound","replaced"} as JSON (replaced: an older token was revoked). Authorized the same way as pair-code: a
// one-time admin pairing (revoked again at the end) that only someone able to write the data directory can create.
if (process.argv[2] === "agent-token") {
  const arg = (k: string) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const name = (arg("--name") ?? "").trim();
  const serverUrl = arg("--server");
  if (!name || name.length > 40 || !serverUrl) {
    console.error("usage: agent-token --name NAME --server URL [--note TEXT] [--ip ADDR]   (name: 1–40 characters)");
    process.exit(2);
  }
  const id = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "machine";
  if (id === "host") {
    console.error('agent-token: "host" is reserved; choose another name');
    process.exit(2);
  }
  const base = `http://127.0.0.1:${process.env.PORT ?? 8080}`;
  const { AuthStore } = await import("./auth.js");
  const { code } = await new AuthStore(dataDir).createCode("admin");
  const call = async (method: string, url: string, body?: unknown, cookie = "") => {
    const r = await fetch(base + url, {
      method,
      headers: { "x-chrono-desk": "1", ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(`${method} ${url}: HTTP ${r.status} ${await r.text()}`);
    return r;
  };
  let cookie = "";
  let selfId = "";
  try {
    const paired = await call("POST", "/api/auth/pair", { code, name: "agent-token script" });
    cookie = (paired.headers.get("set-cookie") ?? "").split(";")[0]!;
    selfId = ((await (await call("GET", "/api/auth/me", undefined, cookie)).json()) as { device: { id: string } }).device.id;
    const cfg = (await (await call("GET", "/api/infra/config", undefined, cookie)).json()) as { infra: { showHost: boolean; devices: Record<string, unknown>[] }; tokens: Record<string, boolean> };
    const existing = cfg.infra.devices.find((d) => d.id === id);
    const note = arg("--note");
    const device = { ...(existing ?? { id, kind: "server", host: "", tcpPort: null }), name, ...(note !== undefined ? { note } : {}), metrics: { ...((existing?.metrics as object) ?? {}), provider: "push" } };
    const devices = existing ? cfg.infra.devices.map((d) => (d.id === id ? device : d)) : [...cfg.infra.devices, device];
    await call("PUT", "/api/infra/config", { infra: { ...cfg.infra, devices } }, cookie);
    const ip = arg("--ip");
    const r = (await (await call("POST", `/api/infra/${id}/agent-token`, { server: serverUrl, ...(ip ? { ip } : {}) }, cookie)).json()) as { token: string; command: string; macCommand: string; caFound: boolean };
    console.log(JSON.stringify({ id, name, token: r.token, command: r.command, macCommand: r.macCommand, caFound: r.caFound, replaced: !!cfg.tokens[id] }));
  } catch (e) {
    console.error(`agent-token: ${e instanceof Error ? e.message : String(e)}`);
    if (e instanceof TypeError) console.error(`Is Chrono Desk running on ${base}?`);
    process.exitCode = 1;
  } finally {
    // The temporary admin pairing is never left behind.
    if (selfId) await call("DELETE", `/api/auth/devices/${selfId}`, undefined, cookie).catch(() => undefined);
  }
  process.exit();
}

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "127.0.0.1";

const app = await buildApp({
  dataDir,
  webDist: process.env.WEB_DIST ?? path.resolve(here, "../../web/dist"),
  logger: true,
  startWeather: true,
  haLive: true,
  infraPolling: true,
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    app.log.info({ sig }, "shutting down");
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
