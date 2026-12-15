// The Pico freeze (M22 U0): every output the engine gives for the Pico, written once as golden files
// before the Uno work starts, and compared byte for byte after every step of it. Adding a second board
// must not change a single Pico message, wire, step, check, simulator result or UF2 byte.
//
// A changed golden file is never updated to make the test pass: a difference is a stop-and-ask.
// PICO_FREEZE_WRITE=1 writes the golden files (only on purpose, with the owner's OK);
// PICO_FREEZE_DUMP=<folder> writes the full outputs of the hashed sets there, for a diff.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import littlefs from "littlefs";
import { expect } from "vitest";
import {
  buildSteps,
  canonicalJson,
  checkMicroPython,
  driversFor,
  formatWire,
  layoutProject,
  LayoutError,
  PICO_2_W,
  POWER_MODES,
  validateBuild,
  type Build,
  type BlockRequest,
  type PowerMode,
} from "@breadpilot/circuit-core";
import { circuitBuild, parseCourse, parseLesson, type CourseFiles } from "@breadpilot/lessons";
import { checkBehaviour, type Claim } from "@breadpilot/sim";
import { assemblePicoUf2, FIRMWARE, picoFiles } from "../../src/pico/build";
import type { LittleFsModule } from "../../src/pico/fsImage";

const ROOT = new URL("../../../../", import.meta.url);
export const WRITE = process.env.PICO_FREEZE_WRITE === "1";
const DUMP = process.env.PICO_FREEZE_DUMP;

export const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
/** Canonical JSON (sorted keys), so key order never counts as a change. */
const plain = (v: unknown): unknown => JSON.parse(canonicalJson(v));

/** What the wiring side gives for one build: wires, issues with their messages, and the build steps. */
export function wiringOf(build: Build) {
  let steps: unknown;
  try {
    steps = buildSteps(build);
  } catch (e) {
    steps = { refused: (e as Error).message };
  }
  return plain({ parts: build.parts, wires: build.wires.map(formatWire), gpioModes: build.gpioModes, issues: validateBuild(build).issues, steps });
}

/** A layout from requests in one power mode, or the layout engine's refusal. */
export function layoutOf(requests: BlockRequest[], power: PowerMode): { build?: Build; out: unknown } {
  try {
    const layout = layoutProject(requests, undefined, { power });
    return { build: layout.build, out: plain({ blocks: layout.blocks, ...(wiringOf(layout.build) as object) }) };
  } catch (e) {
    if (e instanceof LayoutError) return { out: { layoutError: e.message } };
    throw e;
  }
}

const driverFiles = (build: Build) => driversFor(build.parts.map((p) => p.type));

/** The code side: the MicroPython checker's report and the behaviour simulator's result (virtual-time fields only). */
export async function codeOf(code: string, build: Build, claims?: Claim[]) {
  const check = checkMicroPython(code, build, PICO_2_W);
  const files = Object.fromEntries(driverFiles(build).map((f) => [f.file, f.source]));
  const sim = await checkBehaviour({ code, circuit: build, files, claims });
  const { wallMs: _wall, ...result } = sim.result;
  return plain({ check, sim: { findings: sim.findings, notes: sim.notes, claims: sim.claims, result } });
}

let tools: { lfsm: LittleFsModule; firmware: Uint8Array } | undefined;
/** SHA-256 of the UF2 that Build for Pico makes for this code and these parts' drivers. */
export async function uf2Of(code: string, build: Build): Promise<string> {
  if (!tools) {
    const wasmBinary = readFileSync(new URL("node_modules/littlefs/dist/littlefs.wasm", ROOT));
    tools = { lfsm: (await littlefs({ wasmBinary })) as LittleFsModule, firmware: new Uint8Array(readFileSync(new URL(`data/firmware/${FIRMWARE.file}`, ROOT))) };
  }
  const files = picoFiles(code, driverFiles(build).map((d) => ({ name: d.file, content: d.source })));
  return sha256(assemblePicoUf2(tools.lfsm, tools.firmware, files).uf2);
}

/** Every circuit and program of a course: wiring per circuit, checker + simulator per program. */
export async function courseOf(files: CourseFiles) {
  const course = parseCourse(files.course);
  const out: Record<string, unknown> = {};
  for (const [id, raw] of Object.entries(files.lessons).sort(([a], [b]) => a.localeCompare(b))) {
    const lesson = parseLesson(raw);
    const builds: Record<string, Build> = {};
    for (const [name, c] of Object.entries(lesson.circuits ?? {})) {
      const { build, problem } = circuitBuild(c, course.board);
      out[`${id}/circuit/${name}`] = build ? wiringOf(build) : { problem };
      if (build) builds[name] = build;
    }
    for (const [name, entry] of Object.entries(lesson.code ?? {})) {
      const build = builds[entry.circuit];
      out[`${id}/code/${name}`] = build ? { ...((await codeOf(entry.source, build, entry.claims)) as object), uf2: await uf2Of(entry.source, build) } : { noCircuit: entry.circuit };
    }
  }
  return out;
}

/** Seeded random part lists, the same as the break tests use (breaks.test.ts). */
export function randomRequests(kinds: string[]): BlockRequest[][] {
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const lists: BlockRequest[][] = Array.from({ length: 400 }, () => Array.from({ length: 1 + Math.floor(rand() * 6) }, () => ({ kind: kinds[Math.floor(rand() * kinds.length)]! })));
  lists.push([...Array.from({ length: 9 }, () => ({ kind: "button" })), { kind: "led" }]);
  lists.push([...Array.from({ length: 5 }, () => ({ kind: "button" })), { kind: "slide-switch" }, { kind: "led" }, { kind: "led" }]);
  return lists;
}

export { POWER_MODES };

/**
 * Compares `actual` with the golden file (or writes it in write mode). Full outputs are kept as they
 * are; `hashed` keeps one SHA-256 per entry (for the big sets) and names every entry that changed.
 */
export function compareGolden(file: string, actual: Record<string, unknown>, opts: { hashed?: boolean } = {}) {
  const value = opts.hashed ? Object.fromEntries(Object.entries(actual).map(([k, v]) => [k, sha256(canonicalJson(v))])) : (plain(actual) as Record<string, unknown>);
  if (DUMP) {
    mkdirSync(DUMP, { recursive: true });
    writeFileSync(join(DUMP, file.split(/[\\/]/).pop()!.replace(/\.json$/, ".full.json")), `${JSON.stringify(plain(actual), null, 1)}\n`);
  }
  if (WRITE) {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);
    return;
  }
  expect(existsSync(file), `golden file missing: ${file} (write it once with PICO_FREEZE_WRITE=1)`).toBe(true);
  const golden = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  const changed = [...new Set([...Object.keys(golden), ...Object.keys(value)])].filter((k) => canonicalJson(golden[k]) !== canonicalJson(value[k]));
  expect(changed, `Pico output changed in ${file.split(/[\\/]/).slice(-2).join("/")}`).toEqual([]);
}
