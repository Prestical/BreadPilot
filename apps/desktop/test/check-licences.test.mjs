// M22 U8: the licence check places every file the app ships and fails on any it can't, on a missing
// license text, on an unnamed component and on a development-only Arduino tool. Each kind is planted
// in a small stage; the real staged app (apps/desktop/.stage, after npm run stage) is checked too.
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { checkLicences } from "../scripts/check-licences.mjs";

const NOTICES = "MicroPython, littlefs, avr8js, Arduino AVR core, avr-gcc, avr-libc, GMP";
const GCC = "compiler/avr-gcc/7.3.0-atmel3.6.1-arduino7";
let root;
let stage;

const put = async (rel, text = "x") => {
  await mkdir(dirname(join(stage, rel)), { recursive: true });
  await writeFile(join(stage, rel), text);
};

beforeEach(async () => {
  root ??= await mkdtemp(join(tmpdir(), "breadpilot-licences-"));
  stage = await mkdtemp(join(root, "stage-"));
  for (const f of ["LICENSE", "NOTICE", "main.mjs", "package.json", "engine/desktop.js", "engine/sim/avr/uno.mjs", "web/index.html", "web/third-party-licenses.txt", "migrations/0001_init.sql"]) await put(f);
  await put("THIRD_PARTY_NOTICES.md", NOTICES);
  await put("node_modules/avr8js/package.json", JSON.stringify({ name: "avr8js", version: "0.21.1", license: "MIT" }));
  await put("node_modules/avr8js/LICENSE", "MIT, Copyright (c) Uri Shaked");
  await put("node_modules/avr8js/dist/cjs/index.js");
  await put("node_modules/@scope/pkg/package.json", JSON.stringify({ name: "@scope/pkg", version: "1.0.0", license: "Apache-2.0" }));
  await put("node_modules/@scope/pkg/node_modules/inner/package.json", JSON.stringify({ name: "inner", version: "2.0.0", license: "ISC" }));
  await put("node_modules/@scope/pkg/node_modules/inner/index.js");
  await put("node_modules/@scope/pkg/test/fixtures/node_modules/file1.js");
  for (const t of ["GPL-3.0", "GCC-exception-3.1", "LGPL-2.1", "LGPL-3.0", "avr-libc", "mingw-w64-runtime", "mingw-w64-winpthreads"]) await put(`compiler/licenses/${t}.txt`);
  await put("compiler/installed.json");
  await put("compiler/avr-core/1.8.8/cores/arduino/wiring.c", "/* GNU Lesser General Public License */");
  await put("compiler/avr-core/1.8.8/cores/arduino/CDC.cpp", "/* Permission to use, copy, modify, and/or distribute this software */");
  await put(`${GCC}/bin/avr-gcc`);
  await put(`${GCC}/libexec/gcc/avr/7.3.0/cc1plus`);
  await put(`${GCC}/lib/gcc/avr/7.3.0/avr5/libgcc.a`);
  await put(`${GCC}/avr/lib/avr5/libc.a`);
  await put(`${GCC}/avr/include/avr/io.h`);
  await put(`${GCC}/avr/lib/ldscripts/avr5.x`);
});
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

const licence = (files, rel) => files.find(([f]) => f === rel)?.[1];

describe("check-licences", () => {
  it("passes a stage where every file has a known licence, and says which", () => {
    const { files, problems } = checkLicences(stage);
    expect(problems).toEqual([]);
    expect(licence(files, "node_modules/avr8js/dist/cjs/index.js")).toBe("MIT (npm avr8js@0.21.1)");
    expect(licence(files, "node_modules/@scope/pkg/node_modules/inner/index.js")).toBe("ISC (npm inner@2.0.0)");
    // A folder called node_modules inside a package (test fixtures) belongs to that package.
    expect(licence(files, "node_modules/@scope/pkg/test/fixtures/node_modules/file1.js")).toBe("Apache-2.0 (npm @scope/pkg@1.0.0)");
    expect(licence(files, "compiler/avr-core/1.8.8/cores/arduino/wiring.c")).toBe("LGPL-2.1-or-later (Arduino AVR core)");
    expect(licence(files, "compiler/avr-core/1.8.8/cores/arduino/CDC.cpp")).toBe("ISC-style (notice in the file), Arduino AVR core");
    expect(licence(files, `${GCC}/lib/gcc/avr/7.3.0/avr5/libgcc.a`)).toMatch(/^GPL-3.0-or-later WITH GCC-exception-3.1/);
    expect(licence(files, `${GCC}/bin/avr-gcc`)).toMatch(/^GPL-3.0-or-later \(GCC, binutils/);
    expect(licence(files, `${GCC}/avr/lib/avr5/libc.a`)).toMatch(/^BSD-3-Clause/);
    expect(licence(files, `${GCC}/avr/lib/ldscripts/avr5.x`)).toMatch(/^FSF all-permissive/);
  });

  it("fails on a file nobody can place, and on an npm package without a licence", async () => {
    await put("extras/mystery.bin");
    await put("node_modules/nolicence/package.json", JSON.stringify({ name: "nolicence", version: "1.0.0" }));
    await put("node_modules/nolicence/index.js");
    await put(`${GCC}/bin/libiconv-2.dll`);
    const { problems } = checkLicences(stage);
    expect([...problems].sort()).toEqual(
      [
        "extras/mystery.bin: no licence known for this file",
        // A Windows build's libraries are known one by one, by name.
        "THIRD_PARTY_NOTICES.md: doesn't name mingw-w64, which ships",
        `${GCC}/bin/libiconv-2.dll: no licence known for this file`,
        "node_modules/nolicence/index.js: no licence known for this file",
        "node_modules/nolicence/package.json: no licence known for this file",
      ].sort(),
    );
  });

  it("knows the two libraries a Windows build's compiler needs", async () => {
    await put("THIRD_PARTY_NOTICES.md", `${NOTICES} mingw-w64`);
    await put(`${GCC}/bin/avr-gcc.exe`);
    await put(`${GCC}/bin/libwinpthread-1.dll`);
    await put(`${GCC}/libexec/gcc/avr/7.3.0/liblto_plugin-0.dll`);
    const { files, problems } = checkLicences(stage);
    expect(problems).toEqual([]);
    expect(licence(files, `${GCC}/bin/libwinpthread-1.dll`)).toBe("MIT AND BSD-3-Clause (mingw-w64 winpthreads)");
    expect(licence(files, `${GCC}/libexec/gcc/avr/7.3.0/liblto_plugin-0.dll`)).toMatch(/^GPL-3.0-or-later/);
  });

  it("refuses every development-only Arduino tool (D16)", async () => {
    await put(`${GCC}/bin/avrdude`);
    await put("compiler/bin/arduino-cli");
    await put("tools/ctags/5.8-arduino12/ctags.exe");
    const { problems } = checkLicences(stage);
    expect(problems).toEqual(
      expect.arrayContaining([
        `${GCC}/bin/avrdude: a development-only Arduino tool, never shipped (D16)`,
        "compiler/bin/arduino-cli: a development-only Arduino tool, never shipped (D16)",
        "tools/ctags/5.8-arduino12/ctags.exe: a development-only Arduino tool, never shipped (D16)",
      ]),
    );
  });

  it("fails when a license text the compiler needs is missing, or the notices don't name what ships", async () => {
    await rm(join(stage, "compiler/licenses/GPL-3.0.txt"));
    await rm(join(stage, "web/third-party-licenses.txt"));
    await put("THIRD_PARTY_NOTICES.md", NOTICES.replace("avr-gcc, ", "").replace("avr8js, ", ""));
    await rm(join(stage, "node_modules/avr8js/LICENSE"));
    const { problems } = checkLicences(stage);
    expect(problems).toEqual([
      "web/third-party-licenses.txt: missing (the licenses of the packages built into the page)",
      "compiler/licenses/GPL-3.0.txt: missing (the compiler must ship with it)",
      "THIRD_PARTY_NOTICES.md: doesn't name avr-gcc, which ships",
      "THIRD_PARTY_NOTICES.md: doesn't name avr8js, which ships",
      "node_modules/avr8js: its license file is missing (MIT: keep the copyright notice)",
    ]);
  });

  it("takes a precompiled .hex only when its folder's hex-manifest.json lists it", async () => {
    // The pictures the page bundles: the parts tray and the lessons (WebP).
    await put("web/assets/resistor-Ab12.webp");
    expect(checkLicences(stage).problems).toEqual([]);
    await put("web/lessons/blink.hex", ":00000001FF\n");
    expect(checkLicences(stage).problems).toEqual(["web/lessons/blink.hex: no licence known for this file"]);
    await put("web/lessons/hex-manifest.json", JSON.stringify({ programs: [{ hex: "blink.hex", sourceSha256: "0".repeat(64) }] }));
    const { files, problems } = checkLicences(stage);
    expect(problems).toEqual([]);
    expect(licence(files, "web/lessons/blink.hex")).toMatch(/LGPL-2.1-or-later Arduino AVR core \(rebuildable/);
  });

  const STAGED = resolve(import.meta.dirname, "../.stage");
  it.skipIf(!existsSync(join(STAGED, "compiler")))("passes on the staged app (run npm run stage first)", () => {
    const { files, problems } = checkLicences(STAGED);
    expect(problems).toEqual([]);
    expect(files.length).toBeGreaterThan(1000);
    expect(files.some(([f]) => f.startsWith("compiler/avr-gcc/"))).toBe(true);
  });
});
