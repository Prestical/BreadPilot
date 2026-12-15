// M22 U5: the cut-down compiler the desktop app ships gives the same .hex as the full toolchain for every test sketch; skipped without the toolchain.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { folderBytes, makeBundle } from "../../../tools/arduino/bundle.mjs";
import { compile, findToolchain } from "../src";

const full = findToolchain();
const fixtures = new URL("./fixtures/", import.meta.url);
const work = mkdtempSync(join(tmpdir(), "bp-bundle-test-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe.skipIf(!full)(`the desktop app's compiler bundle${full ? "" : " (skipped: no toolchain, run npm run arduino:fetch)"}`, () => {
  it("is under 110 MB and compiles every test sketch to the same .hex as arduino-cli", async () => {
    const out = makeBundle(full!.root, join(work, "avr-toolchain"));
    expect(folderBytes(out)).toBeLessThan(110e6);
    // No links: one pointed back at the building computer's own toolchain, so this very test passed while
    // the compiler was broken on every other computer (found 15/12/2026).
    const links = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isSymbolicLink()).map((e) => e.name);
    expect(links).toEqual([]);
    const tc = findToolchain(out)!;
    expect(tc).not.toBeNull();
    for (const f of readdirSync(fixtures).filter((x) => x.endsWith(".ino"))) {
      const r = await compile(readFileSync(new URL(f, fixtures), "utf8"), { toolchain: tc, cacheDir: join(work, "cache") });
      expect([f, r.problems]).toEqual([f, []]);
      expect(r.hex).toBe(readFileSync(new URL(f.replace(/\.ino$/, ".hex"), fixtures), "utf8"));
    }
  }, 120_000);
});
