import { defineConfig } from "vitest/config";

// .py/.sh files are imported as text (esbuild's text loader in build.mjs does the same for production).
const text = { name: "text", transform: (code: string, id: string) => (/\.(py|sh)$/.test(id) ? { code: `export default ${JSON.stringify(code)};`, map: null } : undefined) };

export default defineConfig({ plugins: [text], test: { include: ["test/**/*.test.ts"] } });
