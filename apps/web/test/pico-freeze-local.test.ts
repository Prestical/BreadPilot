// The Pico freeze (M22 U0), local part: course 1 (it ships in the app only) and the owner's saved
// projects (.local/saved-projects.json). Their golden files hold lesson and project content, so they
// live in the git-ignored .local/pico-freeze/ and this test skips where those files aren't present.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";
import type { Build } from "@breadpilot/circuit-core";
import { readCourseFolder } from "../../../packages/lessons/src/files";
import { codeOf, compareGolden, courseOf, uf2Of, wiringOf } from "./freeze/picoFreeze";

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const course1 = root("data/lessons/course-1/");
const saved = root(".local/saved-projects.json");
const golden = (name: string) => root(`.local/pico-freeze/${name}`);
const timed = process.env.CI ? 600_000 : 400_000;

describe("Pico freeze (local files)", () => {
  it.skipIf(!existsSync(`${course1}course.json`))("course 1: every circuit and program", async () => {
    compareGolden(golden("course-1.json"), await courseOf(readCourseFolder(course1)));
  }, timed);

  it.skipIf(!existsSync(saved))("the saved projects: wiring, steps, checker, simulator and UF2", async () => {
    const projects = JSON.parse(readFileSync(saved, "utf8")) as { id: string; build?: { build?: Build; code?: string } }[];
    const out: Record<string, unknown> = {};
    for (const p of projects) {
      const build = p.build?.build;
      if (!build) continue;
      out[`${p.id}/wiring`] = wiringOf(build);
      const code = p.build?.code;
      if (code) out[`${p.id}/code`] = { ...((await codeOf(code, build)) as object), uf2: await uf2Of(code, build) };
    }
    compareGolden(golden("saved-projects.json"), out);
  }, timed);
});
