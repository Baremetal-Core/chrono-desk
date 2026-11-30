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
