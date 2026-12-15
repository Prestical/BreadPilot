// Vite's dev server must stay on this computer and on a fixed version: CVE-2026-140097 (GHSA-p4f5-76q4-ffq7,
// critical, exploited) lets anyone who reaches a Vite dev server run code on it; Vite 7.0.0-7.3.7 are
// affected, 7.3.8 is fixed. Attacks need a server reachable from the network (--host / server.host).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import config from "../vite.config";

const require = createRequire(import.meta.url);
const newerOrSame = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split("-")[0]!.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return x![i]! > y![i]!;
  return true;
};

describe("the Vite dev and preview servers", () => {
  it("listen on this computer only", () => {
    expect(config.server?.host).toBe("127.0.0.1");
    expect(config.preview?.host).toBe("127.0.0.1");
    for (const script of Object.values(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts as Record<string, string>)) expect(script).not.toMatch(/--host\b/);
  });

  it("run a Vite with the CVE-2026-140097 fix (7.3.8 or newer), and package.json can't install an older one", () => {
    const installed = (require("vite/package.json") as { version: string }).version;
    expect(newerOrSame(installed, "7.3.8"), `Vite ${installed} is installed`).toBe(true);
    const wanted = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).devDependencies.vite as string;
    expect(newerOrSame(wanted.replace(/^[\^~]/, ""), "7.3.8"), `package.json allows Vite ${wanted}`).toBe(true);
  });
});
