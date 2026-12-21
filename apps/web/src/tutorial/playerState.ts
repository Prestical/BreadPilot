// The lesson player's state and its moves (M20 20.4b), pure: the store calls these and saves the
// progress. A tour page plays exactly like a tutorial chapter did (click and wire tasks checked by
// the real validator); other pages have one step, a build page one per build step.
import type { Wire } from "@breadpilot/circuit-core";
import type { TourPage } from "@breadpilot/lessons";
import type { CourseModel, LessonModel } from "../lessons/course";
import type { Target } from "../scene/targets";
import { checkClick, checkWire, type Feedback } from "./engine";
import { chapterBuild } from "./engine";
import type { ExplainTarget } from "./explain";
import { answerKey, canAdvance, circuitOf, lessonDone, revealsLater, stepCount, tourChapter, type Answer, type Progress } from "./player";
import { checkTurn, moreHint, NEW_TURN, toggleAnswer, type TurnState } from "./turn";
import type { Build } from "@breadpilot/circuit-core";

export interface TutorialState {
  course: number;
  lesson: number;
  page: number;
  step: number;
  /** The lesson's start screen (title, goals, Start). */
  intro: boolean;
  /** The lesson's end screen. */
  finished: boolean;
  feedback: Feedback | null;
  passed: boolean;
  pending: Target | null;
  attempt: { wire: Wire; dsl: string; ok: boolean; blocked: boolean } | null;
  /** What the learner clicked to have explained (20.4e): a part, wire, pin or code line. */
  explain: ExplainTarget | null;
  /** Answer keys of finished pages. */
  completed: string[];
  answers: Record<string, Answer>;
  /** Your-turn pages (20.6e). */
  turns: Record<string, TurnState>;
}

export const freshStep = { feedback: null, passed: false, pending: null, attempt: null, explain: null } as const;

export function initialTut(course: number, p: Progress): TutorialState {
  return { course, lesson: p.lesson, page: p.page, step: 0, intro: true, finished: false, ...freshStep, completed: p.completed, answers: p.answers, turns: p.turns ?? {} };
}

export const progressOf = (t: TutorialState): Progress => ({ completed: t.completed, answers: t.answers, turns: t.turns, lesson: t.lesson, page: t.page });

const lm = (c: CourseModel, t: TutorialState): LessonModel => c.lessons[t.lesson]!;

export function goLesson(t: TutorialState, lesson: number): TutorialState {
  return { ...t, lesson, page: 0, step: 0, intro: true, finished: false, ...freshStep };
}

/** Starts the lesson from its intro: at the saved page when it is part way through. */
export function start(t: TutorialState, fromPage = 0): TutorialState {
  return { ...t, intro: false, finished: false, page: fromPage, step: 0, ...freshStep };
}

/** The page a lesson's start screen continues at: 0 for a new or finished lesson. */
export const resumePage = (c: CourseModel, t: TutorialState) => (t.page > 0 && !lessonDone(lm(c, t), t.completed) ? t.page : 0);

/** The → key: what the highlighted button of the start screen, a page or the end screen does (the last lesson's end stays). */
export function forward(c: CourseModel, t: TutorialState): TutorialState {
  if (t.intro) return start(t, resumePage(c, t));
  if (t.finished) return t.lesson + 1 < c.lessons.length ? goLesson(t, t.lesson + 1) : t;
  return next(c, t);
}

export function goPage(t: TutorialState, page: number): TutorialState {
  return { ...t, intro: false, finished: false, page, step: 0, ...freshStep };
}

export function next(c: CourseModel, t: TutorialState): TutorialState {
  const l = lm(c, t);
  if (t.intro) return start(t);
  if (t.finished) return t;
  if (!canAdvance(l, t.page, t.step, t.passed, t.answers, t.turns)) return t;
  if (t.step + 1 < stepCount(l, l.lesson.pages[t.page]!)) return { ...t, step: t.step + 1, ...freshStep };
  const key = answerKey(l, t.page);
  const completed = t.completed.includes(key) ? t.completed : [...t.completed, key];
  if (t.page + 1 < l.lesson.pages.length) return { ...t, page: t.page + 1, step: 0, ...freshStep, completed };
  return { ...t, ...freshStep, completed, finished: true };
}

export function back(c: CourseModel, t: TutorialState): TutorialState {
  const l = lm(c, t);
  if (t.intro) return t;
  if (t.finished) return { ...t, finished: false, step: stepCount(l, l.lesson.pages[t.page]!) - 1, ...freshStep };
  if (t.step > 0) return { ...t, step: t.step - 1, ...freshStep };
  if (t.page > 0) return { ...t, page: t.page - 1, step: stepCount(l, l.lesson.pages[t.page - 1]!) - 1, ...freshStep };
  return { ...t, intro: true, ...freshStep };
}

/**
 * Choosing on a question page saves the answer (with its reason, where the page asks for one). Once the
 * right answer shows it doesn't change; a prediction explained on a later page can still be changed.
 */
export function answer(c: CourseModel, t: TutorialState, a: Pick<Partial<Answer>, "choice" | "reason">): TutorialState {
  const l = lm(c, t);
  const page = l.lesson.pages[t.page];
  const key = answerKey(l, t.page);
  const old = t.answers[key];
  if (old?.locked && !revealsLater(l, t.page)) return t;
  const merged: Answer = { choice: -1, ...old, ...a, locked: false };
  merged.locked = merged.choice >= 0 && (page?.kind !== "predict" || !page.reasons || (merged.reason ?? -1) >= 0);
  return { ...t, answers: { ...t.answers, [key]: merged } };
}

/** The circuit on the learning table for the current page (a tour page's chapter, or the page's circuit). */
export function tableBuild(c: CourseModel, t: TutorialState) {
  const l = lm(c, t);
  const page = t.intro ? undefined : l.lesson.pages[t.page];
  if (!page) return undefined;
  if (page.kind === "tour") return chapterBuild(tourChapter(l, page, c.course.board));
  const name = circuitOf(l, page);
  return name ? l.builds[name] : undefined;
}

/** Explain something (or nothing: null). A second click on the same thing closes it. */
export function explainAt(t: TutorialState, e: ExplainTarget | null): TutorialState {
  const same = e && t.explain && JSON.stringify(e) === JSON.stringify(t.explain);
  return { ...t, explain: same ? null : e };
}

/**
 * A click in the 3D view: a tour page's click or wire task while one is open; otherwise it asks
 * why (a Pico pin, or the part with a leg in that hole).
 */
export function target(c: CourseModel, t: TutorialState, tg: Target): TutorialState {
  const l = lm(c, t);
  const page = l.lesson.pages[t.page];
  if (t.intro || t.finished || !page) return t;
  const task = page.kind === "tour" ? page.steps[t.step]!.expect : undefined;
  if (!task || task.type === "next" || t.passed) {
    if (tg.kind === "pin") return explainAt(t, { kind: "pin", phys: tg.phys });
    if (tg.kind === "hole") {
      const part = tableBuild(c, t)?.parts.find((p) => Object.values(p.legs).includes(tg.key));
      if (part) return explainAt(t, { kind: "part", ref: part.ref });
    }
    return t;
  }
  const expect = task;
  if (expect.type === "click") {
    const feedback = checkClick(expect, tg);
    return { ...t, feedback, passed: feedback.ok };
  }
  if (!t.pending) return { ...t, pending: tg, attempt: null, feedback: { ok: false, message: "Good. Now click where the other end of the wire goes." } };
  const r = checkWire(tourChapter(l, page as TourPage, c.course.board), expect, t.pending, tg);
  const blocked = !!expect.mustFail || !r.ok;
  return { ...t, pending: null, feedback: r, passed: r.ok, attempt: { wire: r.wire, dsl: r.dsl, ok: r.ok, blocked } };
}

// ---------- Your turn (20.6e) ----------

/** The current page's your-turn state (a fresh one before the first hint or check). */
export function turnOf(c: CourseModel, t: TutorialState): TurnState {
  return t.turns[answerKey(lm(c, t), t.page)] ?? NEW_TURN;
}

function withTurn(c: CourseModel, t: TutorialState, f: (x: TurnState, hintCount: number) => TurnState): TutorialState {
  const l = lm(c, t);
  const page = l.lesson.pages[t.page];
  if (t.intro || t.finished || page?.kind !== "yourTurn") return t;
  const key = answerKey(l, t.page);
  return { ...t, turns: { ...t.turns, [key]: f(t.turns[key] ?? NEW_TURN, page.hints.length) } };
}

/** "Check my circuit": the page's checks on the learner's build. A pass stays passed. */
export function turnCheck(c: CourseModel, t: TutorialState, build: Build): TutorialState {
  const l = lm(c, t);
  const page = l.lesson.pages[t.page];
  if (page?.kind !== "yourTurn") return t;
  const result = checkTurn(build, page.checks, l.builds);
  return withTurn(c, t, (x) => ({ ...x, result, passed: x.passed || result.passed }));
}

export const turnHint = (c: CourseModel, t: TutorialState) => withTurn(c, t, moreHint);
export const turnAnswer = (c: CourseModel, t: TutorialState) => withTurn(c, t, toggleAnswer);
