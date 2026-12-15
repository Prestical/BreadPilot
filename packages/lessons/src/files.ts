// Reading a course folder from disk (Node only: the CLI and tests; the app reads its built-in
// course through the bundler and, later, imported courses from a zip).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { driversFor } from "@breadpilot/circuit-core";
import { checkBehaviour, checkUnoBehaviour, electricalModel, ledFullMa } from "@breadpilot/sim";
import { HEX_FOLDER, type CourseFiles, type LintDeps } from "./lint";

const LESSON_FILE = /^(.+)\.lesson\.json$/;

export function readCourseFolder(dir: string): CourseFiles {
  const json = (file: string) => {
    try {
      return JSON.parse(readFileSync(join(dir, file), "utf8")) as unknown;
    } catch (e) {
      throw new Error(`${file}: not valid JSON (${(e as Error).message})`);
    }
  };
  const lessons: Record<string, unknown> = {};
  for (const f of readdirSync(dir)) {
    const m = LESSON_FILE.exec(f);
    if (m) lessons[m[1]!] = json(f);
  }
  const names = (sub: string) => new Set(existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).filter((f) => !f.startsWith(".")) : []);
  // An Uno course's precompiled programs (M22): every text file of hex/.
  const hex = Object.fromEntries([...names(HEX_FOLDER)].filter((f) => /\.(ino|hex|json)$/.test(f)).map((f) => [f, readFileSync(join(dir, HEX_FOLDER, f), "utf8")]));
  return { course: json("course.json"), lessons, images: names("images"), files: names("files"), ...(Object.keys(hex).length ? { hex } : {}) };
}

/** The simulator-backed checks: LED currents from the solver, programs run with their claims. */
export const SIM_DEPS: LintDeps = {
  ledCurrents: (build) => ledFullMa(electricalModel(build)),
  behaviour: async (code, build, claims) => {
    // The parts' drivers (sh1106.py …) go on the simulated Pico, as Build for Pico puts them on the real one.
    const files = Object.fromEntries(driversFor(build.parts.map((p) => p.type)).map((d) => [d.file, d.source]));
    const r = await checkBehaviour({ code, circuit: build, claims, files });
    return { findings: r.findings.map((f) => ({ code: f.code, severity: f.severity, message: f.message })), claims: r.claims };
  },
  unoBehaviour: async (hex, source, build, claims) => {
    const r = await checkUnoBehaviour({ hex, source, circuit: build, claims });
    return { findings: r.findings.map((f) => ({ code: f.code, severity: f.severity, message: f.message })), claims: r.claims };
  },
};
