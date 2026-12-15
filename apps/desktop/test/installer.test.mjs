// The installed app must contain every file main.mjs imports: scripts/stage.mjs copies a fixed list
// (a new file once went missing from it, so the installed app wouldn't have started).
import { describe, expect, it } from "vitest";

describe("the installer ships every file the app imports", () => {
  it("scripts/stage.mjs lists each ./*.mjs that main.mjs needs", async () => {
    const { readFile } = await import("node:fs/promises");
    const { resolve } = await import("node:path");
    const src = resolve(import.meta.dirname, "../src");
    const listed = JSON.parse(/const APP_FILES = (\[[^\]]*\])/.exec(await readFile(resolve(import.meta.dirname, "../scripts/stage.mjs"), "utf8"))[1]);
    const seen = new Set(["main.mjs"]);
    const queue = ["main.mjs"];
    while (queue.length) {
      const file = queue.pop();
      for (const m of (await readFile(resolve(src, file), "utf8")).matchAll(/from "\.\/([\w.-]+\.mjs)"/g)) {
        if (!seen.has(m[1])) {
          seen.add(m[1]);
          queue.push(m[1]);
        }
      }
    }
    expect([...seen].sort().filter((f) => !listed.includes(f))).toEqual([]);
  });

  // M22 U8: the Uno simulator's worker imports avr8js by name; it was missing from the installed app's packages.
  it("the installed engine has every package the simulator's worker files import", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const { join, resolve } = await import("node:path");
    const stage = await readFile(resolve(import.meta.dirname, "../scripts/stage.mjs"), "utf8");
    const packages = JSON.parse(/const ENGINE_PACKAGES = (\[[^\]]*\])/.exec(stage)[1]);
    const sim = resolve(import.meta.dirname, "../../../packages/sim/src");
    const needed = new Set();
    const walk = async (dir) => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        if (e.isDirectory()) await walk(join(dir, e.name));
        else if (e.name.endsWith(".mjs")) {
          for (const m of (await readFile(join(dir, e.name), "utf8")).matchAll(/(?:from|import\()\s*"([^".][^"]*)"/g)) {
            if (!m[1].startsWith("node:")) needed.add(m[1].startsWith("@") ? m[1].split("/").slice(0, 2).join("/") : m[1].split("/")[0]);
          }
        }
      }
    };
    await walk(sim);
    expect(needed.size).toBeGreaterThan(0);
    expect([...needed].filter((p) => !packages.includes(p))).toEqual([]);
  });
});
