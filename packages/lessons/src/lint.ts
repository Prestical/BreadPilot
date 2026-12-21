// The lesson linter: everything a course must pass before anyone learns from it. The same code
// runs on the built-in courses (npm run check:lessons, tests) and on a course a teacher imports, so
// a course gives the same result on every computer. Errors stop a course; warnings are advice
// (text length, unchecked claims); empty image slots are listed (placeholders until drawn).
import { buildSteps, checkCode, getBoard, getPack, parseConnections, pinByGpio, resolveBuild, validateBuild, type Board, type Build } from "@breadpilot/circuit-core";
import { LessonFormatError, parseCourse, parseLesson } from "./schema";
import { fillText, markupProblems } from "./text";
import type { Checks, Circuit, Claim, Course, ImageRef, Lesson, Page, TourStep } from "./types";

export interface LintIssue {
  severity: "error" | "warning";
  /** "00-breadboard › page 3 (practice)" or "course.json". */
  where: string;
  message: string;
}

/** What the simulator found running a program (the sim package's checkBehaviour, cut down). */
export interface BehaviourResult {
  findings: { code: string; severity: string; message: string }[];
  claims: { when: string; then: string; held: boolean | null }[];
}

/** Checks that need the simulator; passed in so this package stays free of it (browser + Node). */
export interface LintDeps {
  ledCurrents?: (build: Build) => Record<string, number>;
  behaviour?: (code: string, build: Build, claims: Claim[]) => Promise<BehaviourResult>;
  /** An Arduino Uno R3 program (its precompiled .hex) in the AVR simulator (M22). */
  unoBehaviour?: (hex: string, source: string, build: Build, claims: Claim[]) => Promise<BehaviourResult>;
}

/** An Uno course's precompiled programs (M22): the files of its hex/ folder, written by npm run gen:lesson-hex. */
export const HEX_FOLDER = "hex";
export const HEX_MANIFEST = "hex-manifest.json";
/** The sketch file of lesson `lesson`'s code entry `code` in the hex/ folder (its .hex has the same name). */
export const sketchFile = (lesson: string, code: string) => `${lesson}--${code}.ino`;

async function sha256(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The precompiled program of one Uno code entry, or why it can't be used. */
export async function precompiled(hexFiles: Readonly<Record<string, string>> | undefined, lesson: string, code: string, source: string): Promise<{ hex: string; sourceSha256: string } | { problem: string }> {
  const regen = "run npm run gen:lesson-hex -- <course folder>";
  const sketch = sketchFile(lesson, code);
  const hexName = sketch.replace(/\.ino$/, ".hex");
  let manifest: { programs?: { sketch: string; hex: string; sketchSha256: string; hexSha256: string }[] } | undefined;
  try {
    manifest = hexFiles?.[HEX_MANIFEST] ? JSON.parse(hexFiles[HEX_MANIFEST]!) : undefined;
  } catch {
    return { problem: `${HEX_FOLDER}/${HEX_MANIFEST} isn't valid JSON (${regen})` };
  }
  const entry = manifest?.programs?.find((p) => p.sketch === sketch);
  const hex = hexFiles?.[hexName];
  if (!entry || hex === undefined) return { problem: `no precompiled program ${HEX_FOLDER}/${hexName} (${regen})` };
  const sourceSha256 = await sha256(source);
  if (entry.sketchSha256 !== sourceSha256) return { problem: `${HEX_FOLDER}/${hexName} was made from older code (${regen})` };
  if (entry.hexSha256 !== (await sha256(hex))) return { problem: `${HEX_FOLDER}/${hexName} isn't the file the manifest lists (${regen})` };
  return { hex, sourceSha256 };
}

export interface CourseFiles {
  /** course.json, parsed JSON. */
  course: unknown;
  /** Lesson id → parsed JSON of <id>.lesson.json. */
  lessons: Record<string, unknown>;
  /** File names in images/. */
  images: ReadonlySet<string>;
  /** File names in files/ (teacher PDFs). */
  files?: ReadonlySet<string>;
  /** An Uno course's hex/ folder: file name → text (M22). */
  hex?: Readonly<Record<string, string>>;
}

export interface LintResult {
  issues: LintIssue[];
  /** "lesson-id: file.png" for every image slot whose file doesn't exist yet. */
  emptyImages: string[];
  course?: Course;
  lessons: Lesson[];
}

/** Read pages: 2-4 points, each short (balanced text, PLAN 20.4). Warnings only: teachers decide. */
export const READ_LIMITS = { minPoints: 2, maxPoints: 4, pointChars: 140, whyChars: 160, inARow: 5 };

/** Fields that hold text the learner reads (markup and values are checked in them). */
const TEXT_KEYS = new Set(["title", "summary", "points", "why", "more", "question", "choices", "reasons", "text", "try", "task", "goal", "hints", "expect", "troubleshoot", "caption", "alt", "success", "hint", "explain", "do"]);

const HOLE = /^\d{1,2}[a-j]$/;
const RAIL = /^R[LR][+-]$/;
const RAIL_ROW = /^R[LR][+-]:\d{1,2}$/;
const PIN = /^pin:(\d{1,2})$/;
const GP = /^GP\d{1,2}$/;
/** The Uno's pin names (M22). */
const ARDUINO_PIN = /^[DA]\d{1,2}$/;
const PART_REF = /^([A-Z][A-Z0-9_]*)(?:\.([A-Za-z0-9_+-]+))?$/;

export function circuitBuild(c: Circuit, boardId: string): { build: Build | null; problem?: string } {
  // The board decides how a wire's board end reads (the Uno's header sockets, M22).
  const board = getBoard(boardId);
  const parsed = board ? parseConnections(c.wires.join("\n"), board) : parseConnections(c.wires.join("\n"));
  if (parsed.errors.length) return { build: null, problem: `wire ${parsed.errors[0]!.line}: ${parsed.errors[0]!.message}` };
  return { build: { boardId, parts: c.parts, wires: parsed.wires, gpioModes: c.gpioModes ?? {} } };
}

function textsIn(v: unknown, key?: string): string[] {
  if (typeof v === "string") return key && TEXT_KEYS.has(key) ? [v] : [];
  if (Array.isArray(v)) return v.flatMap((x) => textsIn(x, key));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => textsIn(x, k));
  return [];
}

function imagesOf(page: Page): ImageRef[] {
  return [("image" in page ? page.image : undefined), ("symbol" in page ? page.symbol : undefined)].filter((x): x is ImageRef => !!x);
}

/** The circuit a page is about (for its targets and {…} values). */
function circuitOfPage(page: Page, lesson: Lesson): string | undefined {
  if ("circuit" in page && page.circuit) return page.circuit;
  if ((page.kind === "run" || page.kind === "code") && lesson.code?.[page.code]) return lesson.code[page.code]!.circuit;
  const names = Object.keys(lesson.circuits ?? {});
  return names.length === 1 ? names[0] : undefined;
}

export async function lintLesson(lesson: Lesson, course: Pick<Course, "board" | "glossary">, opts: { images?: ReadonlySet<string>; files?: ReadonlySet<string>; hex?: Readonly<Record<string, string>>; deps?: LintDeps } = {}): Promise<{ issues: LintIssue[]; emptyImages: string[] }> {
  const issues: LintIssue[] = [];
  const emptyImages: string[] = [];
  const err = (where: string, message: string) => issues.push({ severity: "error", where, message });
  const warn = (where: string, message: string) => issues.push({ severity: "warning", where, message });
  const deps = opts.deps ?? {};
  const L = lesson.id;
  const board: Board | undefined = getBoard(course.board);
  if (!board) {
    err(L, `unknown board "${course.board}"`);
    return { issues, emptyImages };
  }

  // Circuits: each resolves; passes the validator, or fails with exactly its `broken` code.
  const builds: Record<string, Build> = {};
  for (const [name, c] of Object.entries(lesson.circuits ?? {})) {
    const where = `${L} › circuit ${name}`;
    const { build, problem } = circuitBuild(c, board.id);
    if (!build) {
      err(where, problem!);
      continue;
    }
    const resolved = resolveBuild(build);
    if (resolved.issues.length) {
      err(where, resolved.issues[0]!.message);
      continue;
    }
    const found = validateBuild(build).issues;
    const errors = found.filter((i) => i.severity === "error");
    if (c.broken) {
      // Wrong on purpose: an error (no resistor) or a warning (an LED in backwards, a floating input).
      if (!found.some((i) => i.code === c.broken)) err(where, `is marked broken with ${c.broken}, but the validator doesn't find ${c.broken}${found.length ? ` (it finds ${found.map((i) => i.code).join(", ")})` : ""}`);
    } else if (errors.length) {
      err(where, `${errors[0]!.code}: ${errors[0]!.message}`);
      continue;
    }
    builds[name] = build;
  }
  const isBroken = (name: string) => !!lesson.circuits?.[name]?.broken;

  // Code: passes the code checker on its circuit; runs clean in the simulator; its claims hold.
  for (const [name, code] of Object.entries(lesson.code ?? {})) {
    const where = `${L} › code ${name}`;
    const build = builds[code.circuit];
    if (!lesson.circuits?.[code.circuit]) {
      err(where, `no circuit "${code.circuit}"`);
      continue;
    }
    if (!build || isBroken(code.circuit)) {
      err(where, `runs on circuit "${code.circuit}", which ${build ? "is broken on purpose" : "has errors"}`);
      continue;
    }
    // The board's own language: MicroPython on the Pico, Arduino C++ on the Uno (M22).
    const issuesBefore = issues.length;
    for (const i of checkCode(code.source, build, board).issues) {
      if (i.severity === "error") err(where, `${i.code}${i.line ? ` line ${i.line}` : ""}: ${i.message}`);
    }
    const arduino = board.codeLanguage === "arduino-cpp";
    let run: ((claims: Claim[]) => Promise<BehaviourResult>) | undefined;
    if (arduino) {
      // An Uno program runs from its precompiled .hex (the app ships those; nothing is compiled to learn).
      const pre = await precompiled(opts.hex, L, name, code.source);
      if ("problem" in pre) {
        err(where, pre.problem);
        continue;
      }
      if (issues.length > issuesBefore) continue;
      if (deps.unoBehaviour) run = (claims) => deps.unoBehaviour!(pre.hex, code.source, build, claims);
    } else if (deps.behaviour) run = (claims) => deps.behaviour!(code.source, build, claims);
    if (run) {
      const r = await run(code.claims ?? []);
      for (const f of r.findings) (f.severity === "error" ? err : warn)(where, `simulator ${f.code}: ${f.message}`);
      for (const c of r.claims) {
        if (c.held === false) err(where, `claim "when ${c.when}, ${c.then}" doesn't hold in the simulator`);
        if (c.held === null) warn(where, `claim "when ${c.when}, ${c.then}" couldn't be checked`);
      }
    } else if (code.claims?.length) warn(where, "claims not checked (no simulator here)");
  }

  // Pages.
  const ids = new Map<string, number>();
  lesson.pages.forEach((p, i) => {
    if (p.id === undefined) return;
    if (ids.has(p.id)) err(`${L} › page ${i + 1}`, `page id "${p.id}" is used twice`);
    ids.set(p.id, i);
  });
  const allRefs = new Set(Object.values(lesson.circuits ?? {}).flatMap((c) => c.parts.map((p) => p.ref)));

  // Reading pages (read, meet) one after another tire the learner: at most READ_LIMITS.inARow.
  let run = 0;
  for (const [i, page] of lesson.pages.entries()) {
    run = page.kind === "read" || page.kind === "meet" ? run + 1 : 0;
    if (run === READ_LIMITS.inARow + 1) warn(`${L} › page ${i + 1}`, `${run} reading pages in a row; keep it to ${READ_LIMITS.inARow} or fewer (put something to do between them)`);
  }

  for (const [i, page] of lesson.pages.entries()) {
    const where = `${L} › page ${i + 1}${page.id ? ` (${page.id})` : ""}`;
    const circuitName = circuitOfPage(page, lesson);
    const refs = circuitName && lesson.circuits?.[circuitName] ? new Set(lesson.circuits[circuitName]!.parts.map((p) => p.ref)) : allRefs;

    const circuitRef = (name: string | undefined, what = "circuit") => {
      if (name !== undefined && !lesson.circuits?.[name]) err(where, `no ${what} "${name}"`);
    };
    const codeRef = (name: string | undefined) => {
      if (name !== undefined && !lesson.code?.[name]) err(where, `no code "${name}"`);
    };
    const target = (key: string, answer = false) => {
      if (HOLE.test(key) || RAIL_ROW.test(key) || (answer && RAIL.test(key))) return;
      const pin = PIN.exec(key);
      if (pin) {
        if (!board.pins.some((p) => p.phys === Number(pin[1]))) err(where, board.gpioNaming === "arduino" ? `no pin ${pin[1]} on the ${board.name}` : `no Pico pin ${pin[1]}`);
        return;
      }
      if ((board.gpioNaming === "arduino" ? ARDUINO_PIN : GP).test(key)) {
        if (!pinByGpio(board, key)) err(where, `no ${key} on this board`);
        return;
      }
      if (board.gpioNaming === "arduino" && GP.test(key)) {
        err(where, `"${key}" is a Raspberry Pi Pico pin name; the ${board.name}'s pins are D0-D13 and A0-A5`);
        return;
      }
      const part = PART_REF.exec(key);
      if (part && !answer) {
        if (!refs.has(part[1]!)) err(where, `"${key}": no part ${part[1]} in the ${circuitName ? `circuit "${circuitName}"` : "lesson"}`);
        return;
      }
      const io = board.gpioNaming === "arduino" ? "board pin (D2, A0)" : "GPIO (GP16)";
      err(where, `"${key}" isn't a hole (30c), rail row (RR-:9), pin (pin:21)${answer ? " or rail (RR-)" : `, ${io} or part (LED1, LED1.anode)`}`);
    };
    const tourSteps = (steps: TourStep[]) => {
      for (const s of steps) {
        for (const k of [...(s.focus ?? []), ...(s.highlight ?? [])]) target(k);
        if (s.expect.type === "click") s.expect.accept.forEach((k) => target(k, true));
        if (s.expect.type === "wire") [...s.expect.from, ...s.expect.to].forEach((k) => target(k, true));
      }
    };
    const checks = (c: Checks | undefined) => {
      if (c?.same) circuitRef(c.same);
    };

    page.show?.forEach((k) => target(k));

    switch (page.kind) {
      case "read": {
        circuitRef(page.circuit);
        if (page.points.length < READ_LIMITS.minPoints || page.points.length > READ_LIMITS.maxPoints) warn(where, `${page.points.length} key point${page.points.length === 1 ? "" : "s"}; a page reads best with ${READ_LIMITS.minPoints}-${READ_LIMITS.maxPoints}`);
        page.points.forEach((p, n) => p.length > READ_LIMITS.pointChars && warn(where, `point ${n + 1} is ${p.length} characters; keep a point under ${READ_LIMITS.pointChars} (details go in "more")`));
        if (page.why && page.why.length > READ_LIMITS.whyChars) warn(where, `"why" is ${page.why.length} characters; keep it to one line`);
        break;
      }
      case "meet":
        if (!getPack(page.part)) err(where, `no part "${page.part}"`);
        break;
      case "predict":
        if (page.shownBy !== undefined) {
          const at = ids.get(page.shownBy);
          if (at === undefined) err(where, `shownBy: no page "${page.shownBy}"`);
          else if (at <= i) err(where, `shownBy: page "${page.shownBy}" must come after the prediction`);
        }
        break;
      case "build":
        circuitRef(page.circuit);
        if (builds[page.circuit] && !isBroken(page.circuit)) {
          try {
            const steps = buildSteps(builds[page.circuit]!);
            for (const n of page.notes ?? []) if (n.step > steps.length) err(where, `note for step ${n.step}, but the circuit has ${steps.length} steps`);
          } catch (e) {
            err(where, `the build steps can't be made: ${(e as Error).message}`);
          }
        }
        if (page.tasks) tourSteps(page.tasks);
        break;
      case "run":
        codeRef(page.code);
        break;
      case "explain": {
        const at = ids.get(page.predict);
        if (at === undefined || lesson.pages[at]!.kind !== "predict") err(where, `predict: no predict page "${page.predict}"`);
        else if (at >= i) err(where, `predict: page "${page.predict}" must come before this one`);
        break;
      }
      case "code":
        codeRef(page.code);
        checks(page.checks);
        if (page.lines && lesson.code?.[page.code]) {
          const n = lesson.code[page.code]!.source.split("\n").length;
          for (const l of page.lines) if (l.line > n) err(where, `note on line ${l.line}, but the program has ${n} lines`);
        }
        break;
      case "measure":
        circuitRef(page.circuit);
        page.probes?.forEach((k) => target(k));
        if (page.through && !refs.has(page.through)) err(where, `through: no part ${page.through}`);
        break;
      case "yourTurn":
        circuitRef(page.circuit);
        checks(page.checks);
        // A your-turn page checks the circuit (safe, same connections and values); code belongs to code pages.
        if (page.checks.claims?.length || page.checks.codeChecks) warn(where, "a your-turn page checks the circuit only; its claims and code checks aren't used (put them on a code page)");
        if (page.checks.same && page.checks.same !== page.circuit) warn(where, `checks.same is "${page.checks.same}" but the page's circuit is "${page.circuit}": the answer shown and the circuit checked differ`);
        if (!page.checks.same) warn(where, "a your-turn page without checks.same passes any safe circuit");
        break;
      case "challenge":
        for (const p of page.parts) if (!getPack(p)) err(where, `no part "${p}"`);
        checks(page.checks);
        break;
      case "real":
        circuitRef(page.circuit);
        codeRef(page.code);
        if (page.code && lesson.code?.[page.code] && lesson.code[page.code]!.circuit !== page.circuit) err(where, `code "${page.code}" runs on circuit "${lesson.code[page.code]!.circuit}", not "${page.circuit}"`);
        break;
      case "pdf":
        circuitRef(page.circuit);
        if (opts.files && !opts.files.has(page.file)) err(where, `the file "${page.file}" isn't in the course's files/ folder`);
        break;
      case "tour":
        circuitRef(page.circuit);
        tourSteps(page.steps);
        break;
    }

    for (const img of imagesOf(page)) if (!opts.images?.has(img.image)) emptyImages.push(`${L}: ${img.image}`);

    for (const t of textsIn(page)) {
      for (const m of markupProblems(t)) err(where, m);
      for (const e of fillText(t, { board, circuits: builds, ...(circuitName ? { circuit: circuitName } : {}), ...(deps.ledCurrents ? { ledCurrents: deps.ledCurrents } : {}) }).errors) {
        (e.includes("solver isn't available") ? warn : err)(where, e);
      }
    }
  }

  for (const t of textsIn(lesson.goals)) for (const m of markupProblems(t)) err(`${L} › goals`, m);
  return { issues, emptyImages };
}

export async function lintCourse(files: CourseFiles, deps: LintDeps = {}): Promise<LintResult> {
  const issues: LintIssue[] = [];
  const emptyImages: string[] = [];
  const lessons: Lesson[] = [];
  let course: Course;
  try {
    course = parseCourse(files.course);
  } catch (e) {
    if (e instanceof LessonFormatError) return { issues: [{ severity: "error", where: "course.json", message: e.message }], emptyImages, lessons };
    throw e;
  }
  if (!getBoard(course.board)) issues.push({ severity: "error", where: "course.json", message: `unknown board "${course.board}"` });
  for (const id of course.lessons) {
    const raw = files.lessons[id];
    const where = `${id}.lesson.json`;
    if (raw === undefined) {
      issues.push({ severity: "error", where, message: "is listed in course.json but the file is missing" });
      continue;
    }
    let lesson: Lesson;
    try {
      lesson = parseLesson(raw, where);
    } catch (e) {
      if (e instanceof LessonFormatError) {
        issues.push({ severity: "error", where, message: e.message.replace(`${where}.`, "").replace(`${where}: `, "") });
        continue;
      }
      throw e;
    }
    if (lesson.id !== id) issues.push({ severity: "error", where, message: `its id is "${lesson.id}"; it must match the file name ("${id}")` });
    lessons.push(lesson);
    const r = await lintLesson(lesson, course, { images: files.images, ...(files.files ? { files: files.files } : {}), ...(files.hex ? { hex: files.hex } : {}), deps });
    issues.push(...r.issues);
    emptyImages.push(...r.emptyImages);
  }
  // An Uno course's hex/ folder holds a program for every code entry and nothing else.
  if (getBoard(course.board)?.codeLanguage === "arduino-cpp") {
    const wanted = new Set(lessons.flatMap((l) => Object.keys(l.code ?? {}).map((c) => sketchFile(l.id, c))));
    for (const f of Object.keys(files.hex ?? {})) {
      const sketch = f.replace(/\.hex$/, ".ino");
      if (f !== HEX_MANIFEST && !wanted.has(sketch)) issues.push({ severity: "warning", where: `${HEX_FOLDER}/${f}`, message: "belongs to no lesson's code (npm run gen:lesson-hex removes it)" });
    }
  }
  for (const id of Object.keys(files.lessons)) if (!course.lessons.includes(id)) issues.push({ severity: "warning", where: `${id}.lesson.json`, message: "isn't listed in course.json, so it isn't shown" });
  return { issues, emptyImages, course, lessons };
}
