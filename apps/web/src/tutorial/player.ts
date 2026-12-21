// The lesson player's rules (M20 20.4b), pure and unit-tested: page keys, how many steps a page has,
// when Next is allowed, where the camera looks, and the progress saved on this computer.
import { buildSteps, type Build, type BuildStep } from "@breadpilot/circuit-core";
import type { Page, PageKind, TourPage } from "@breadpilot/lessons";
import type { LearnView } from "../scene/room/layout";
import type { CourseModel, LessonModel } from "../lessons/course";
import type { Chapter } from "./chapters";
import type { TurnState } from "./turn";

/** What the learner chose on a question page. */
export interface Answer {
  choice: number;
  /** The second tier: why (predict pages with reasons). */
  reason?: number;
  /** Answered in full: Next is open. */
  locked: boolean;
}

/** Page kinds this version plays; the rest show "needs a newer BreadPilot" and can be skipped. */
export const PLAYABLE: ReadonlySet<PageKind> = new Set(["tour", "read", "meet", "predict", "build", "run", "explain", "code", "real", "yourTurn"]);

/** A lesson's number: from its id when it starts with one ("00-breadboard" is Lesson 0), else its place. */
export function lessonNumber(lm: LessonModel, index: number): number {
  const m = /^(\d+)-/.exec(lm.lesson.id);
  return m ? Number(m[1]) : index + 1;
}

export const pageKey = (page: Page, index: number) => page.id ?? `p${index + 1}`;
export const answerKey = (lm: LessonModel, page: number) => `${lm.lesson.id}/${pageKey(lm.lesson.pages[page]!, page)}`;

const stepCache = new WeakMap<Build, BuildStep[]>();
/** The build steps of a circuit, made by the app (never hand-written). */
export function stepsOf(build: Build): BuildStep[] {
  let s = stepCache.get(build);
  if (!s) {
    s = buildSteps(build);
    stepCache.set(build, s);
  }
  return s;
}

/**
 * The build steps, or null for a circuit that has none: one wrong on purpose (a "what's wrong here?"
 * page), which the step maker refuses like every unsafe circuit. Such a circuit is only shown, finished.
 */
export function stepsOrNull(build: Build): BuildStep[] | null {
  try {
    return stepsOf(build);
  } catch {
    return null;
  }
}

/** The circuit a page shows on the learning table, if any. */
export function circuitOf(lm: LessonModel, page: Page): string | undefined {
  if ("circuit" in page && page.circuit) return page.circuit;
  if ((page.kind === "run" || page.kind === "code") && lm.lesson.code?.[page.code]) return lm.lesson.code[page.code]!.circuit;
  return undefined;
}

export function stepCount(lm: LessonModel, page: Page): number {
  if (page.kind === "tour") return page.steps.length;
  if (page.kind === "build" && lm.builds[page.circuit]) return stepsOf(lm.builds[page.circuit]!).length;
  return 1;
}

/** A tour page as the tutorial engine's chapter (its circuit's parts and wires, on the course's board). */
export function tourChapter(lm: LessonModel, page: TourPage, board?: string): Chapter {
  const c = page.circuit ? lm.lesson.circuits?.[page.circuit] : undefined;
  return { id: page.id, title: page.title, summary: page.summary, ...(board ? { board } : {}), ...(c ? { parts: c.parts, ...(c.wires.length ? { wires: c.wires } : {}), ...(c.gpioModes ? { gpioModes: c.gpioModes } : {}) } : {}), steps: page.steps };
}

/** The question a page asks (predict, explain, a code page's predict stage). */
export function questionOf(page: Page): { question: string; choices: string[]; answer: number } | undefined {
  if (page.kind === "predict" || page.kind === "explain") return page;
  if (page.kind === "code" && page.stage === "predict") return page.question;
  return undefined;
}

/** A prediction's answer is shown on its explain page; with none, right after it's chosen. */
export function revealsLater(lm: LessonModel, page: number): boolean {
  const p = lm.lesson.pages[page]!;
  return p.kind === "predict" && !!p.id && lm.lesson.pages.some((q) => q.kind === "explain" && q.predict === p.id);
}

/** Next is open: a tour task done, a question answered, a your-turn circuit checked; reading and building pages always. */
export function canAdvance(lm: LessonModel, page: number, step: number, passed: boolean, answers: Record<string, Answer>, turns: Record<string, TurnState> = {}): boolean {
  const p = lm.lesson.pages[page];
  if (!p) return false;
  if (p.kind === "tour") return p.steps[step]?.expect.type === "next" || passed;
  if (p.kind === "yourTurn") return !!turns[answerKey(lm, page)]?.passed;
  if (questionOf(p) && PLAYABLE.has(p.kind)) return !!answers[answerKey(lm, page)]?.locked;
  return true;
}

/**
 * Where the camera looks. A page's own `where` wins; otherwise reading and questions at the
 * whiteboard, hands-on pages at the table. Tour pages keep the tutorial's rule: a chapter's opening
 * reading step at the whiteboard, the rest at the table. The lesson's start and end: the whiteboard.
 */
export function learnViewFor(page: Page | undefined, step: number, intro = false, finished = false): LearnView {
  if (intro || finished || !page) return "board";
  if (page.where) return page.where;
  switch (page.kind) {
    case "tour":
      return step === 0 && page.steps[0]?.expect.type === "next" ? "board" : "table";
    case "build":
    case "run":
    case "real":
    case "measure":
    case "yourTurn":
    case "challenge":
      return "table";
    case "code":
      return "table";
    default:
      return "board";
  }
}

// ---------- Progress, on this computer only ----------

export interface Progress {
  /** Answer keys ("<lesson>/<page key>") of pages finished. */
  completed: string[];
  answers: Record<string, Answer>;
  /** Your-turn pages: hints shown and whether the circuit passed (20.6e; missing in older saves). */
  turns?: Record<string, TurnState>;
  /** Where the learner was. */
  lesson: number;
  page: number;
}

export const progressKey = (c: CourseModel) => `breadpilot.lessons.${c.course.id}@${c.course.version}`;

export function emptyProgress(): Progress {
  return { completed: [], answers: {}, turns: {}, lesson: 0, page: 0 };
}

/** Reads a saved progress; anything odd gives an empty one (it's only a convenience). */
export function readProgress(raw: string | null, c: CourseModel): Progress {
  const p = emptyProgress();
  try {
    if (raw) {
      const v = JSON.parse(raw) as Partial<Progress>;
      if (Array.isArray(v.completed)) p.completed = v.completed.filter((x): x is string => typeof x === "string");
      if (v.answers && typeof v.answers === "object") p.answers = v.answers as Record<string, Answer>;
      if (v.turns && typeof v.turns === "object") p.turns = v.turns as Record<string, TurnState>;
      if (typeof v.lesson === "number" && c.lessons[v.lesson]) p.lesson = v.lesson;
      if (typeof v.page === "number" && v.page >= 0 && v.page < c.lessons[p.lesson]!.lesson.pages.length) p.page = v.page;
    }
  } catch {
    /* start fresh */
  }
  return p;
}

/** The lesson is finished when every one of its pages is. */
export function lessonDone(lm: LessonModel, completed: readonly string[]): boolean {
  return lm.lesson.pages.every((_, i) => completed.includes(answerKey(lm, i)));
}

export type LessonState = "done" | "started" | "new";

/** A lesson's state for the lessons tree: every page done, some (or a saved place in it), or none. */
export function lessonState(lm: LessonModel, index: number, p: Progress): LessonState {
  if (lessonDone(lm, p.completed)) return "done";
  const some = lm.lesson.pages.some((_, i) => p.completed.includes(answerKey(lm, i)));
  return some || (p.lesson === index && p.page > 0) ? "started" : "new";
}
