import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { pageLicenses } from "./tools/page-licenses";

// In dev, /api is proxied to the API running on the host (npm run dev:api).
// In the desktop app the API serves the built page itself (apps/api/src/app.ts).
// Cross-origin isolation, as the app's server sends it (apps/api/src/app.ts): the Code tab's preview
// needs SharedArrayBuffer (M8 8.C3).
// The app's version (the desktop package's), shown next to the logo.
const { version } = JSON.parse(readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8")) as { version: string };

// The built-in course (data/lessons/course-1) is kept out of the repository and ships inside the
// app only. A checkout without it (CI) builds with the example course instead (src/lessons/course.ts).
const hasCourse1 = existsSync(new URL("../../data/lessons/course-1/course.json", import.meta.url));

const ISOLATION = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

/**
 * MicroPython's loader imports a few Node modules, but only after it has seen that it runs in Node,
 * which a page never does. The browser build gets an empty module for them, by name, so Vite's warning
 * about Node modules stays meaningful: it now shows only when something new pulls one in.
 */
const NODE_ONLY = new Set(["node:module", "path", "url", "fs"]);
const micropythonNodeModules = (): Plugin => ({
  name: "micropython-node-modules",
  enforce: "pre",
  resolveId: (id, importer) => (NODE_ONLY.has(id) && importer?.includes("micropython-webassembly-pyscript") ? "\0micropython-node-only" : null),
  load: (id) => (id === "\0micropython-node-only" ? "export default {};" : null),
});

const licenses = pageLicenses();

export default defineConfig({
  plugins: [react(), micropythonNodeModules(), licenses.page],
  define: { __APP_VERSION__: JSON.stringify(version), __HAS_COURSE_1__: JSON.stringify(hasCourse1) },
  // The 3D chunk (three.js + drei, ~265 kB gzipped) is lazy-loaded after the page shell.
  build: { chunkSizeWarningLimit: 1100 },
  // Both servers answer this computer only (never --host / server.host on a network address): the
  // dev server's code paths are what attackers reach when it is exposed (CVE-2026-140097, fixed in
  // Vite 7.3.8; test/viteSafety.test.ts keeps both).
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:3000" },
    headers: ISOLATION,
  },
  preview: { host: "127.0.0.1", headers: ISOLATION },
  // The preview's Web Worker (packages/sim browser-worker.mjs) is an ES module: it imports MicroPython.
  worker: { format: "es", plugins: () => [micropythonNodeModules(), licenses.worker()] },
  // MicroPython's loader finds its .wasm by URL; pre-bundling it would move it away from that file.
  optimizeDeps: { exclude: ["@micropython/micropython-webassembly-pyscript"] },
});
