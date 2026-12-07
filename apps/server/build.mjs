// Bundles the server and ALL dependencies (incl. @chrono-desk/shared) into one
// file so production needs no node_modules.
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  // The agent and its macOS installer are served by the server (GET /api/infra/agent/install-macos.sh).
  loader: { ".py": "text", ".sh": "text" },
  logLevel: "info",
});
