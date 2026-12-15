// The packaged app holds the whole Arduino compiler: electron-builder once left out its .a and .o files.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { missingCompilerFiles, packagedApps } from "../scripts/check-packaged.mjs";

let root;
const put = async (rel, text = "x") => {
  await mkdir(dirname(join(root, rel)), { recursive: true });
  await writeFile(join(root, rel), text);
};
const MAC = "release/mac-arm64/BreadPilot.app/Contents/Resources/app";
const WIN = "release/win-unpacked/resources/app";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "breadpilot-packaged-"));
  for (const f of ["bin/avr-gcc", "avr/lib/avr5/libm.a", "avr/lib/avr5/crtatmega328p.o"]) {
    await put(`stage/compiler/${f}`);
    await put(`${MAC}/compiler/${f}`);
  }
  await put(`${WIN}/compiler/bin/avr-gcc`);
  await put(`${WIN}/compiler/avr/lib/avr5/libm.a`, "");
  await put("release/SHA256SUMS.txt");
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe("check-packaged", () => {
  it("finds each system's app and the compiler files it lacks or has empty", () => {
    expect(packagedApps(join(root, "release")).sort()).toEqual([join(root, MAC), join(root, WIN)].sort());
    expect(missingCompilerFiles(join(root, "stage"), join(root, MAC))).toEqual([]);
    expect(missingCompilerFiles(join(root, "stage"), join(root, WIN)).sort()).toEqual(["avr/lib/avr5/crtatmega328p.o", "avr/lib/avr5/libm.a"]);
  });

  it("runs in every command that makes installers", async () => {
    const { scripts } = JSON.parse(await readFile(resolve(import.meta.dirname, "../package.json"), "utf8"));
    for (const [name, cmd] of Object.entries(scripts)) if (cmd.includes("electron-builder")) expect([name, /electron-builder .*&& node scripts\/check-packaged\.mjs/.test(cmd)]).toEqual([name, true]);
  });
});
