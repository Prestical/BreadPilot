// The Pico freeze (M22 U0), public part: the sidebar examples, the example course and the seeded
// random layouts with every break of them must give exactly the outputs written before the Uno work
// started (golden files in fixtures/pico-freeze/). See freeze/picoFreeze.ts.
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";
import { checkMicroPython, LayoutError, PACKS, PICO_2_W, validateBuild } from "@breadpilot/circuit-core";
import { readCourseFolder } from "../../../packages/lessons/src/files";
import { BREAKERS } from "../../../packages/circuit-core/test/breaks";
import { DEMOS } from "../src/demos";
import { codeOf, compareGolden, courseOf, layoutOf, POWER_MODES, randomRequests, uf2Of, wiringOf } from "./freeze/picoFreeze";

const golden = (name: string) => fileURLToPath(new URL(`./fixtures/pico-freeze/${name}`, import.meta.url));
const timed = process.env.CI ? 300_000 : 180_000;

describe("Pico freeze", () => {
  it("the examples: layout, issues and steps in both power modes, the checker, the simulator and the UF2", async () => {
    const out: Record<string, unknown> = {};
    for (const d of DEMOS) {
      for (const power of POWER_MODES) {
        try {
          out[`${d.id}/${power}`] = wiringOf(d.build(power));
        } catch (e) {
          if (!(e instanceof LayoutError)) throw e;
          out[`${d.id}/${power}`] = { layoutError: e.message }; // e.g. too many 3.3 V parts for direct wiring
        }
      }
      const build = d.build("rails");
      out[`${d.id}/code`] = { ...((await codeOf(d.code, build)) as object), uf2: await uf2Of(d.code, build) };
    }
    compareGolden(golden("examples.json"), out);
  }, timed);

  // The examples' own code is clean, so these give the checker's and the simulator's problem messages:
  // each program on wiring it wasn't written for.
  it("the checker: every example's code against every example's wiring", () => {
    const out: Record<string, unknown> = {};
    for (const code of DEMOS) for (const wiring of DEMOS) out[`${code.id} on ${wiring.id}`] = checkMicroPython(code.code, wiring.build("rails"), PICO_2_W);
    compareGolden(golden("checker-cross.json"), out, { hashed: true });
  });

  it("the simulator: each example's code on the next example's wiring", async () => {
    const out: Record<string, unknown> = {};
    for (const [i, d] of DEMOS.entries()) {
      const other = DEMOS[(i + 1) % DEMOS.length]!;
      out[`${d.id} on ${other.id}`] = await codeOf(d.code, other.build("rails"));
    }
    compareGolden(golden("simulator-cross.json"), out);
  }, timed);

  it("the example course: every circuit and program", async () => {
    const files = readCourseFolder(fileURLToPath(new URL("./fixtures/example-course/", import.meta.url)));
    compareGolden(golden("example-course.json"), await courseOf(files));
  }, timed);

  it("the seeded random layouts of every part kind, and each break of them", () => {
    const kinds = PACKS.flatMap((p) => (p.meta.kind && p.layout ? [p.meta.kind] : []));
    const out: Record<string, unknown> = {};
    for (const power of POWER_MODES) {
      randomRequests(kinds).forEach((reqs, i) => {
        const { build, out: base } = layoutOf(reqs, power);
        const breaks = build ? Object.entries(BREAKERS).flatMap(([name, brk]) => brk(build).map((x) => ({ name, what: x.what, issues: validateBuild(x.build).issues }))) : [];
        out[`${power}/${i}`] = { base, breaks };
      });
    }
    compareGolden(golden("random-layouts.json"), out, { hashed: true });
  }, timed);
});
