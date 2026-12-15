// M22 U5: precompiled programs are rebuildable from their sketch and the pinned core (LGPL-2.1). The test
// folder fixtures/shipped stands for a course's programs: its manifest must be current and every .hex must
// rebuild byte for byte; planted problems must each be found. Skipped (saying why) without the toolchain.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { checkManifest, findToolchain, MANIFEST_FILE } from "../src";

const tc = findToolchain();
const shipped = fileURLToPath(new URL("./fixtures/shipped/", import.meta.url));
const fixtures = new URL("./fixtures/", import.meta.url);
const work = mkdtempSync(join(tmpdir(), "bp-manifest-test-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));
/** A copy of the shipped folder to break. */
const copy = (name: string) => {
  const dir = join(work, name);
  cpSync(shipped, dir, { recursive: true });
  return dir;
};

describe.skipIf(!tc)(`precompiled programs${tc ? "" : " (skipped: no toolchain, run npm run arduino:fetch)"}`, () => {
  it("are current, rebuild byte for byte, and are what arduino-cli makes from the same sketch", async () => {
    expect(await checkManifest(shipped, tc!)).toEqual([]);
    for (const name of ["blink-builtin", "led-pattern"]) {
      expect(readFileSync(join(shipped, `${name}.hex`), "utf8"), name).toBe(readFileSync(new URL(`${name}.hex`, fixtures), "utf8"));
    }
  }, 120_000);

  it("finds a sketch changed after its build, a changed .hex, a sketch with no entry, and another core", async () => {
    const edited = copy("edited");
    writeFileSync(join(edited, "blink-builtin.ino"), readFileSync(join(edited, "blink-builtin.ino"), "utf8").replace("500", "250"));
    expect(await checkManifest(edited, tc!)).toEqual(["blink-builtin.ino changed since its .hex was built (npm run gen:hex)", "blink-builtin.hex doesn't rebuild byte for byte from blink-builtin.ino"]);

    const tampered = copy("tampered");
    writeFileSync(join(tampered, "led-pattern.hex"), readFileSync(join(tampered, "led-pattern.hex"), "utf8").replace(":10000000", ":10000001"));
    expect(await checkManifest(tampered, tc!)).toEqual(["led-pattern.hex isn't the file the manifest lists", "led-pattern.hex doesn't rebuild byte for byte from led-pattern.ino"]);

    const extra = copy("extra");
    writeFileSync(join(extra, "new.ino"), "void setup() {}\nvoid loop() {}\n");
    expect(await checkManifest(extra, tc!, { rebuild: false })).toEqual(["new.ino has no entry (npm run gen:hex)"]);

    const other = copy("other-core");
    const m = JSON.parse(readFileSync(join(other, MANIFEST_FILE), "utf8"));
    writeFileSync(join(other, MANIFEST_FILE), JSON.stringify({ ...m, core: "1.8.6" }));
    expect(await checkManifest(other, tc!, { rebuild: false })).toEqual(["built with core 1.8.6, the pinned toolchain has 1.8.8"]);
  }, 180_000);
});
