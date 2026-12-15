// The licence texts of the packages built into the page (tools/page-licenses.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CREDITS } from "../src/ui/creditList";
import { allTexts, licenseOf, licensesText, packageFolder } from "../tools/page-licenses";

const modules = fileURLToPath(new URL("../../../node_modules", import.meta.url)).replaceAll("\\", "/");

describe("the licences of the packages built into the page", () => {
  it("finds a module's package, the innermost one, and none for our own code", () => {
    expect(packageFolder("/x/node_modules/@react-three/fiber/dist/a.js?v=1")).toBe("/x/node_modules/@react-three/fiber");
    expect(packageFolder("\0/x/node_modules/a/node_modules/b/i.js")).toBe("/x/node_modules/a/node_modules/b");
    expect(packageFolder("/x/apps/web/src/main.tsx")).toBeNull();
  });

  it("writes each package once with its full text, also those published without a licence file", () => {
    const text = licensesText(["react", "@react-three/fiber", "@micropython/micropython-webassembly-pyscript", "react"].map((p) => `${modules}/${p}`));
    expect(text.match(/^react \d\S* \(MIT\)$/gm)).toHaveLength(2); // the list and its heading
    for (const owner of ["Meta Platforms", "Poimandres", "Damien P. George"]) expect(text).toContain(owner);
    expect(text).toContain("Permission is hereby granted, free of charge");
  });

  it("gives Settings → Credits every text the app ships, the engine's packages included", () => {
    const texts = allTexts("the page's packages");
    const of = (title: string) => texts.find((t) => t.title === title)?.text ?? "";
    expect(of("BreadPilot (Apache-2.0)")).toContain("Apache License");
    expect(of("Third-party notices")).toContain("avr8js");
    const engine = of("Packages the engine runs");
    for (const p of ["fastify", "zod", "pdfjs-dist", "@electric-sql/pglite", "pino", "glob", "abstract-logging"]) expect(engine).toMatch(new RegExp(`^${p} \\d`, "m"));
    for (const t of ["GPL-3.0", "GCC-exception-3.1", "LGPL-2.1", "LGPL-3.0", "avr-libc", "mingw-w64-runtime", "mingw-w64-winpthreads"]) expect(of(`Arduino compiler: ${t}`).length).toBeGreaterThan(500);
    for (const t of texts) expect(t.text.length, t.title).toBeGreaterThan(10);
  });

  it("names every credit once, with a secure link and a licence", () => {
    const all = CREDITS.flatMap((g) => g.items);
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length);
    for (const c of all) {
      expect(c.url).toMatch(/^https:\/\//);
      expect(c.by && c.licence).toBeTruthy();
    }
  });

  it("refuses a package with no licence text", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "breadpilot-lic-")), "nolicence");
    mkdirSync(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "nolicence", version: "1.0.0" }));
    expect(() => licenseOf(dir)).toThrow(/nolicence ships with the app but has no licence text/);
    rmSync(dir, { recursive: true });
  });
});
