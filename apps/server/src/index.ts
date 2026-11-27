import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "127.0.0.1";

const app = await buildApp({
  dataDir: path.resolve(process.env.DATA_DIR ?? "./data"),
  webDist: process.env.WEB_DIST ?? path.resolve(here, "../../web/dist"),
  logger: true,
  startWeather: true,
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
