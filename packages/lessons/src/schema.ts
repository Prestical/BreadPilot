// Reads course.json and *.lesson.json strictly: every field checked, unknown fields are errors (a
// typo is caught, not ignored), a newer format is refused. The result is typed data; deeper checks
// (circuits, code, references) are the linter's job (lint.ts).
import type { Checks, Circuit, Claim, CodeEntry, CodeStage, Course, Quantity, Expectation, ImageRef, Lesson, Page, Question, TourStep } from "./types";
import { LESSON_FORMAT } from "./types";

export class LessonFormatError extends Error {
  constructor(
    /** Where in the file, e.g. "pages[3].choices". */
    readonly path: string,
    readonly problem: string,
  ) {
    super(`${path}: ${problem}`);
    this.name = "LessonFormatError";
  }
}

type O = Record<string, unknown>;

const fail = (path: string, problem: string): never => {
  throw new LessonFormatError(path, problem);
};

/** An object with exactly these keys (`?` suffix = optional). */
function obj(v: unknown, path: string, keys: string[]): O {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(path, "must be an object");
  const o = v as O;
  const names = keys.map((k) => k.replace(/\?$/, ""));
  for (const k of Object.keys(o)) if (!names.includes(k)) fail(`${path}.${k}`, "unknown field");
  for (const k of keys) if (!k.endsWith("?") && o[k] === undefined) fail(`${path}.${k}`, "is missing");
  return o;
}

function str(v: unknown, path: string, opts: { pattern?: RegExp; empty?: boolean } = {}): string {
  if (typeof v !== "string") return fail(path, "must be text");
  if (!opts.empty && v.trim() === "") fail(path, "must not be empty");
  if (opts.pattern && !opts.pattern.test(v)) fail(path, `"${v}" doesn't have the right form`);
  return v;
}

function num(v: unknown, path: string, min: number, max: number, int = false): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fail(path, "must be a number");
  if (int && !Number.isInteger(v)) fail(path, "must be a whole number");
  if (v < min || v > max) fail(path, `must be between ${min} and ${max}`);
  return v;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") fail(path, "must be true or false");
  return v as boolean;
}

function list<T>(v: unknown, path: string, item: (x: unknown, p: string) => T, min = 0, max = Infinity): T[] {
  if (!Array.isArray(v)) return fail(path, "must be a list");
  if (v.length < min) fail(path, `needs at least ${min} item${min === 1 ? "" : "s"}`);
  if (v.length > max) fail(path, `can have at most ${max} items`);
  return v.map((x, i) => item(x, `${path}[${i}]`));
}

function record<T>(v: unknown, path: string, item: (x: unknown, p: string) => T, key?: RegExp): Record<string, T> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return fail(path, "must be an object");
  const out: Record<string, T> = {};
  for (const [k, x] of Object.entries(v as O)) {
    if (key && !key.test(k)) fail(`${path}.${k}`, "bad name");
    out[k] = item(x, `${path}.${k}`);
  }
  return out;
}

/** Copies only the fields that are present, so the typed result has no `undefined` keys. */
function opt<T>(o: O, k: string, read: (x: unknown, p: string) => T, path: string): T | undefined {
  return o[k] === undefined ? undefined : read(o[k], `${path}.${k}`);
}

function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o)) if ((o as O)[k] === undefined) delete (o as O)[k];
  return o;
}

export const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const IMAGE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp|svg)$/;
const PDF_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/;
const CHECK_CODE = /^[A-Z]\d{3}$/;

const text = (v: unknown, p: string) => str(v, p);
const texts = (v: unknown, p: string, min = 0, max = Infinity) => list(v, p, text, min, max);

function image(v: unknown, path: string): ImageRef {
  const o = obj(v, path, ["image", "alt", "caption?", "aspect?"]);
  return clean({ image: str(o.image, `${path}.image`, { pattern: IMAGE_FILE }), alt: text(o.alt, `${path}.alt`), caption: opt(o, "caption", text, path), aspect: opt(o, "aspect", (x, p) => num(x, p, 0.1, 10), path) });
}

function claim(v: unknown, path: string): Claim {
  const o = obj(v, path, ["when", "then"]);
  return { when: text(o.when, `${path}.when`), then: text(o.then, `${path}.then`) };
}

function checks(v: unknown, path: string): Checks {
  const o = obj(v, path, ["safe?", "same?", "claims?", "codeChecks?"]);
  const c = clean({ safe: opt(o, "safe", bool, path), same: opt(o, "same", (x, p) => str(x, p, { pattern: NAME }), path), claims: opt(o, "claims", (x, p) => list(x, p, claim, 1), path), codeChecks: opt(o, "codeChecks", bool, path) });
  if (Object.keys(c).length === 0) fail(path, "says nothing must work: give at least one check");
  return c;
}

function circuit(v: unknown, path: string): Circuit {
  const o = obj(v, path, ["parts", "wires", "gpioModes?", "broken?"]);
  const parts = list(o.parts, `${path}.parts`, (x, p) => {
    const q = obj(x, p, ["ref", "type", "legs", "props?"]);
    return clean({
      ref: str(q.ref, `${p}.ref`, { pattern: /^[A-Z][A-Z0-9_]*$/ }),
      type: str(q.type, `${p}.type`, { pattern: ID }),
      legs: record(q.legs, `${p}.legs`, (h, hp) => str(h, hp)),
      props: opt(q, "props", (r, rp) => record(r, rp, (x2, p2) => (typeof x2 === "number" ? x2 : str(x2, p2))), p),
    });
  });
  const gpioModes = opt(o, "gpioModes", (x, p) => record(x, p, (m, mp) => str(m, mp, { pattern: /^(out|pwm|in|in_pullup|in_pulldown|adc|i2c[01]_(sda|scl)|spi[01]_(rx|tx|sck|csn)|uart[01]_(tx|rx))$/ }) as never, /^(GP\d{1,2}|[DA]\d{1,2})$/), path);
  return clean({ parts, wires: texts(o.wires, `${path}.wires`), gpioModes, broken: opt(o, "broken", (x, p) => str(x, p, { pattern: CHECK_CODE }), path) });
}

function codeEntry(v: unknown, path: string): CodeEntry {
  const o = obj(v, path, ["circuit", "source", "claims?"]);
  return clean({ circuit: str(o.circuit, `${path}.circuit`, { pattern: NAME }), source: text(o.source, `${path}.source`), claims: opt(o, "claims", (x, p) => list(x, p, claim), path) });
}

function expectation(v: unknown, path: string): Expectation {
  const t = (v as O | null)?.type;
  if (t === "next") return (obj(v, path, ["type"]), { type: "next" });
  if (t === "click") {
    const o = obj(v, path, ["type", "accept", "hint", "success"]);
    return { type: "click", accept: texts(o.accept, `${path}.accept`, 1), hint: text(o.hint, `${path}.hint`), success: text(o.success, `${path}.success`) };
  }
  if (t === "wire") {
    const o = obj(v, path, ["type", "from", "to", "hint", "success", "mustFail?"]);
    return clean({ type: "wire" as const, from: texts(o.from, `${path}.from`, 1), to: texts(o.to, `${path}.to`, 1), hint: text(o.hint, `${path}.hint`), success: text(o.success, `${path}.success`), mustFail: opt(o, "mustFail", (x, p) => str(x, p, { pattern: CHECK_CODE }), path) });
  }
  return fail(`${path}.type`, `must be "next", "click" or "wire"`);
}

function tourStep(v: unknown, path: string): TourStep {
  const o = obj(v, path, ["text", "focus?", "highlight?", "showWires?", "expect"]);
  return clean({
    text: text(o.text, `${path}.text`),
    focus: opt(o, "focus", (x, p) => texts(x, p), path),
    highlight: opt(o, "highlight", (x, p) => texts(x, p), path),
    showWires: opt(o, "showWires", bool, path),
    expect: expectation(o.expect, `${path}.expect`),
  });
}

function question(o: O, path: string): Question {
  const choices = texts(o.choices, `${path}.choices`, 2, 4);
  return { question: text(o.question, `${path}.question`), choices, answer: num(o.answer, `${path}.answer`, 0, choices.length - 1, true) };
}

const BASE = ["kind", "id?", "where?", "show?"];
const ref = (x: unknown, p: string) => str(x, p, { pattern: NAME });
const pageId = (x: unknown, p: string) => str(x, p, { pattern: ID });

function page(v: unknown, path: string): Page {
  const kind = (v as O | null)?.kind;
  const base = (o: O) =>
    clean({
      id: opt(o, "id", pageId, path),
      where: opt(o, "where", (x, p) => str(x, p, { pattern: /^(board|table)$/ }) as "board" | "table", path),
      show: opt(o, "show", (x, p) => texts(x, p, 1), path),
    });
  switch (kind) {
    case "read": {
      const o = obj(v, path, [...BASE, "title", "points", "image?", "why?", "more?", "circuit?"]);
      return clean({ kind, ...base(o), title: text(o.title, `${path}.title`), points: texts(o.points, `${path}.points`, 1, 6), image: opt(o, "image", image, path), why: opt(o, "why", text, path), more: opt(o, "more", (x, p) => texts(x, p, 1), path), circuit: opt(o, "circuit", ref, path) });
    }
    case "meet": {
      const o = obj(v, path, [...BASE, "part", "title?", "points?", "image?", "symbol?"]);
      return clean({ kind, ...base(o), part: str(o.part, `${path}.part`, { pattern: ID }), title: opt(o, "title", text, path), points: opt(o, "points", (x, p) => texts(x, p, 1, 6), path), image: opt(o, "image", image, path), symbol: opt(o, "symbol", image, path) });
    }
    case "predict": {
      const o = obj(v, path, [...BASE, "question", "choices", "answer", "reasons?", "reasonAnswer?", "sure?", "shownBy?"]);
      const reasons = opt(o, "reasons", (x, p) => texts(x, p, 2, 4), path);
      if ((reasons === undefined) !== (o.reasonAnswer === undefined)) fail(path, "reasons and reasonAnswer go together");
      return clean({ kind, ...base(o), ...question(o, path), reasons, reasonAnswer: reasons ? num(o.reasonAnswer, `${path}.reasonAnswer`, 0, reasons.length - 1, true) : undefined, sure: opt(o, "sure", bool, path), shownBy: opt(o, "shownBy", pageId, path) });
    }
    case "build": {
      const o = obj(v, path, [...BASE, "circuit", "notes?", "tasks?"]);
      const notes = opt(o, "notes", (x, p) => list(x, p, (n, np) => { const q = obj(n, np, ["step", "text"]); return { step: num(q.step, `${np}.step`, 1, 500, true), text: text(q.text, `${np}.text`) }; }, 1), path);
      return clean({ kind, ...base(o), circuit: ref(o.circuit, `${path}.circuit`), notes, tasks: opt(o, "tasks", (x, p) => list(x, p, tourStep, 1), path) });
    }
    case "run": {
      const o = obj(v, path, [...BASE, "code", "try?"]);
      return clean({ kind, ...base(o), code: ref(o.code, `${path}.code`), try: opt(o, "try", (x, p) => texts(x, p, 1), path) });
    }
    case "explain": {
      const o = obj(v, path, [...BASE, "predict", "question", "choices", "answer"]);
      return clean({ kind, ...base(o), predict: pageId(o.predict, `${path}.predict`), ...question(o, path) });
    }
    case "code": {
      const o = obj(v, path, [...BASE, "code", "stage", "question?", "lines?", "task?", "checks?"]);
      const stage = str(o.stage, `${path}.stage`, { pattern: /^(predict|run|investigate|modify|make)$/ }) as CodeStage;
      const q = opt(o, "question", (x, p) => question(obj(x, p, ["question", "choices", "answer"]), p), path);
      const lines = opt(o, "lines", (x, p) => list(x, p, (n, np) => { const l = obj(n, np, ["line", "text"]); return { line: num(l.line, `${np}.line`, 1, 10000, true), text: text(l.text, `${np}.text`) }; }, 1), path);
      const task = opt(o, "task", text, path);
      const c = opt(o, "checks", checks, path);
      if (stage === "predict" && !q) fail(path, "a predict stage needs a question");
      if (stage === "investigate" && !lines) fail(path, "an investigate stage needs line notes");
      if ((stage === "modify" || stage === "make") && !task) fail(path, `a ${stage} stage needs a task`);
      if (stage === "make" && !c) fail(path, "a make stage needs checks");
      return clean({ kind, ...base(o), code: ref(o.code, `${path}.code`), stage, question: q, lines, task, checks: c });
    }
    case "measure": {
      const o = obj(v, path, [...BASE, "circuit", "quantity", "probes?", "through?", "question?", "tolerance?"]);
      const quantity = str(o.quantity, `${path}.quantity`, { pattern: /^(voltage|current|resistance)$/ }) as Quantity;
      const probes = opt(o, "probes", (x, p) => list(x, p, text, 2, 2) as [string, string], path);
      const through = opt(o, "through", text, path);
      if (quantity === "current" ? !through || probes : !probes || through) fail(path, quantity === "current" ? "current needs `through` (a part), not probes" : `${quantity} needs two probes, not \`through\``);
      return clean({ kind, ...base(o), circuit: ref(o.circuit, `${path}.circuit`), quantity, probes, through, question: opt(o, "question", text, path), tolerance: opt(o, "tolerance", (x, p) => num(x, p, 0, 1), path) });
    }
    case "yourTurn": {
      const o = obj(v, path, [...BASE, "circuit", "goal", "hints", "checks"]);
      return clean({ kind, ...base(o), circuit: ref(o.circuit, `${path}.circuit`), goal: text(o.goal, `${path}.goal`), hints: texts(o.hints, `${path}.hints`, 1, 5), checks: checks(o.checks, `${path}.checks`) });
    }
    case "challenge": {
      const o = obj(v, path, [...BASE, "goal", "parts", "hints", "checks"]);
      return clean({ kind, ...base(o), goal: text(o.goal, `${path}.goal`), parts: list(o.parts, `${path}.parts`, (x, p) => str(x, p, { pattern: ID }), 1), hints: texts(o.hints, `${path}.hints`, 1, 5), checks: checks(o.checks, `${path}.checks`) });
    }
    case "real": {
      const o = obj(v, path, [...BASE, "circuit", "code?", "expect", "troubleshoot?"]);
      return clean({ kind, ...base(o), circuit: ref(o.circuit, `${path}.circuit`), code: opt(o, "code", ref, path), expect: texts(o.expect, `${path}.expect`, 1), troubleshoot: opt(o, "troubleshoot", (x, p) => texts(x, p, 1), path) });
    }
    case "pdf": {
      const o = obj(v, path, [...BASE, "file", "pages", "circuit?"]);
      return clean({ kind, ...base(o), file: str(o.file, `${path}.file`, { pattern: PDF_FILE }), pages: list(o.pages, `${path}.pages`, (x, p) => num(x, p, 1, 10000, true), 1), circuit: opt(o, "circuit", ref, path) });
    }
    case "tour": {
      const o = obj(v, path, ["kind", "id", "where?", "show?", "title", "summary", "circuit?", "steps"]);
      return clean({ kind, ...base(o), id: pageId(o.id, `${path}.id`), title: text(o.title, `${path}.title`), summary: text(o.summary, `${path}.summary`), circuit: opt(o, "circuit", ref, path), steps: list(o.steps, `${path}.steps`, tourStep, 1) });
    }
    default:
      return fail(`${path}.kind`, `unknown page kind ${JSON.stringify(kind)}`);
  }
}

export function parseCourse(v: unknown, path = "course.json"): Course {
  const head = obj(v, path, ["format", "id", "version", "title", "summary", "board", "language", "licence", "authors", "credits?", "glossary?", "lessons"]);
  const format = num(head.format, `${path}.format`, 1, Number.MAX_SAFE_INTEGER, true);
  if (format > LESSON_FORMAT) fail(`${path}.format`, `this course needs a newer BreadPilot (format ${format}; this version reads up to ${LESSON_FORMAT})`);
  const lessons = list(head.lessons, `${path}.lessons`, (x, p) => str(x, p, { pattern: ID }), 1);
  const dup = lessons.find((l, i) => lessons.indexOf(l) !== i);
  if (dup) fail(`${path}.lessons`, `"${dup}" is listed twice`);
  return clean({
    format,
    id: str(head.id, `${path}.id`, { pattern: ID }),
    version: str(head.version, `${path}.version`, { pattern: SEMVER }),
    title: text(head.title, `${path}.title`),
    summary: text(head.summary, `${path}.summary`),
    board: str(head.board, `${path}.board`, { pattern: ID }),
    language: str(head.language, `${path}.language`, { pattern: LANGUAGE }),
    licence: text(head.licence, `${path}.licence`),
    authors: texts(head.authors, `${path}.authors`, 1),
    credits: opt(
      head,
      "credits",
      (x, p) =>
        list(x, p, (v, at) => {
          const c = obj(v, at, ["title", "by", "licence", "url"]);
          return { title: text(c.title, `${at}.title`), by: text(c.by, `${at}.by`), licence: text(c.licence, `${at}.licence`), url: str(c.url, `${at}.url`, { pattern: /^https:\/\/[^\s"<>]+$/ }) };
        }, 1),
      path,
    ),
    glossary: opt(head, "glossary", (x, p) => record(x, p, text, /^[a-z0-9][a-z0-9 '-]*$/), path),
    lessons,
  });
}

export function parseLesson(v: unknown, path = "lesson"): Lesson {
  const o = obj(v, path, ["id", "title", "summary", "minutes", "goals", "circuits?", "code?", "pages"]);
  const goals = obj(o.goals, `${path}.goals`, ["explain", "do"]);
  return clean({
    id: str(o.id, `${path}.id`, { pattern: ID }),
    title: text(o.title, `${path}.title`),
    summary: text(o.summary, `${path}.summary`),
    minutes: num(o.minutes, `${path}.minutes`, 1, 240, true),
    goals: { explain: texts(goals.explain, `${path}.goals.explain`), do: texts(goals.do, `${path}.goals.do`) },
    circuits: opt(o, "circuits", (x, p) => record(x, p, circuit, NAME), path),
    code: opt(o, "code", (x, p) => record(x, p, codeEntry, NAME), path),
    pages: list(o.pages, `${path}.pages`, page, 1),
  });
}
