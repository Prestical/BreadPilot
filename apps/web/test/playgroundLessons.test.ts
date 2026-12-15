// 20.6d: every circuit of the lessons can be built by hand in the Playground (the same clicks a
// learner makes: each part into its holes, each wire end to end) and its programs pass the
// Playground's code check and run in the simulator with every claim holding. Course 1 when it is
// here (it ships in the app only), else the example course.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { driversFor, resolveBuild, type Build, type ResolvedEnd } from "@breadpilot/circuit-core";
import { circuitBuild, parseCourse, parseLesson, sameConnections } from "@breadpilot/lessons";
import { checkBehaviour } from "@breadpilot/sim";
import { readCourseFolder } from "../../../packages/lessons/src/files";
import type { Target } from "../src/scene/targets";
import { addPart, addWire, check, circuitOf, codeCheck, EMPTY_BUILD, runBlocked, starterCode } from "../src/playground/playground";

const course1 = fileURLToPath(new URL("../../../data/lessons/course-1/", import.meta.url));
const dir = existsSync(`${course1}course.json`) ? course1 : fileURLToPath(new URL("./fixtures/example-course/", import.meta.url));
const files = readCourseFolder(dir);
const course = parseCourse(files.course);
const timed = process.env.CI ? it.skip : it;

const targetOf = (end: ResolvedEnd, other: ResolvedEnd): Target => {
  if (end.kind === "rail") return { kind: "rail", rail: end.rail, row: end.row ?? (other.kind === "hole" ? other.hole.row : 30) };
  if (end.kind === "socket") return { kind: "pin", phys: end.phys };
  if (end.picoPin !== undefined) return { kind: "pin", phys: end.picoPin };
  return { kind: "hole", key: `${end.hole.row}${end.hole.col}` };
};

/** The lesson circuit rebuilt click by click in the Playground. */
function byHand(target: Build): Build {
  let b = EMPTY_BUILD;
  for (const p of target.parts) {
    const r = addPart(b, p.type, p.legs, p.props);
    if (!r.ok) throw new Error(`${p.ref}: ${r.message}`);
    b = r.build;
  }
  const { resolved } = resolveBuild(target);
  for (const w of resolved!.wires) {
    const r = addWire(b, targetOf(w.ends[0], w.ends[1]), targetOf(w.ends[1], w.ends[0]));
    if (!r.ok) throw new Error(`wire ${w.index}: ${r.message}`);
    b = r.build;
  }
  return b;
}

const cases = course.lessons.flatMap((id) => {
  const lesson = parseLesson(files.lessons[id]);
  return Object.entries(lesson.circuits ?? {})
    .filter(([, c]) => !c.broken)
    .map(([name, c]) => ({ id, name, build: circuitBuild(c, "pico-2-w").build!, code: Object.values(lesson.code ?? {}).filter((e) => e.circuit === name) }));
});

describe(`the lesson circuits built by hand (${course.id})`, () => {
  it("has circuits to try", () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    describe(`${c.id} / ${c.name}`, () => {
      const hand = byHand(c.build);

      it("has the same connections, is safe, and its pins get the lesson's modes", () => {
        expect(sameConnections(hand, c.build).same).toBe(true);
        expect(check(hand).errors).toBe(0);
        // An LED's pin is an output either way: switched (out) or dimmed (pwm) is the code's choice.
        const same = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === "pwm" ? "out" : v]));
        expect(same(circuitOf(hand).gpioModes)).toEqual(same(c.build.gpioModes));
      });

      it("the starter program passes the code check", () => {
        expect(codeCheck(starterCode(hand), hand).issues.filter((i) => i.severity === "error")).toEqual([]);
      });

      for (const [n, entry] of c.code.entries()) {
        timed(`program ${n + 1} passes the code check and runs with its claims holding`, async () => {
          expect(codeCheck(entry.source, hand).issues.filter((i) => i.severity === "error")).toEqual([]);
          expect(runBlocked(hand, entry.source)).toBeNull();
          const files = Object.fromEntries(driversFor(hand.parts.map((p) => p.type)).map((d) => [d.file, d.source]));
          const r = await checkBehaviour({ code: entry.source, circuit: circuitOf(hand), claims: entry.claims ?? [], files });
          expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
          expect(r.claims.filter((x) => !x.held)).toEqual([]);
        }, 60000);
      }
    });
  }
});
