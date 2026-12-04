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
import { answerKey, canAdvance, circuitOf, stepCount, tourChapter, type Answer, type Progress } from "./player";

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
}

export const freshStep = { feedback: null, passed: false, pending: null, attempt: null, explain: null } as const;

export function initialTut(course: number, p: Progress): TutorialState {
  return { course, lesson: p.lesson, page: p.page, step: 0, intro: true, finished: false, ...freshStep, completed: p.completed, answers: p.answers };
}

export const progressOf = (t: TutorialState): Progress => ({ completed: t.completed, answers: t.answers, lesson: t.lesson, page: t.page });

const lm = (c: CourseModel, t: TutorialState): LessonModel => c.lessons[t.lesson]!;

export function goLesson(t: TutorialState, lesson: number): TutorialState {
  return { ...t, lesson, page: 0, step: 0, intro: true, finished: false, ...freshStep };
}

/** Starts the lesson from its intro: at the saved page when it is part way through. */
export function start(t: TutorialState, fromPage = 0): TutorialState {
  return { ...t, intro: false, finished: false, page: fromPage, step: 0, ...freshStep };
}

export function goPage(t: TutorialState, page: number): TutorialState {
  return { ...t, intro: false, finished: false, page, step: 0, ...freshStep };
}

export function next(c: CourseModel, t: TutorialState): TutorialState {
  const l = lm(c, t);
  if (t.intro) return start(t);
  if (t.finished) return t;
  if (!canAdvance(l, t.page, t.step, t.passed, t.answers)) return t;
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

/** Choosing on a question page; a locked answer doesn't change. */
export function answer(c: CourseModel, t: TutorialState, a: Partial<Answer>): TutorialState {
  const key = answerKey(lm(c, t), t.page);
  const old = t.answers[key];
  if (old?.locked) return t;
  const merged: Answer = { choice: -1, locked: false, ...old, ...a };
  return { ...t, answers: { ...t.answers, [key]: merged } };
}

/** The circuit on the learning table for the current page (a tour page's chapter, or the page's circuit). */
export function tableBuild(c: CourseModel, t: TutorialState) {
  const l = lm(c, t);
  const page = t.intro ? undefined : l.lesson.pages[t.page];
  if (!page) return undefined;
  if (page.kind === "tour") return chapterBuild(tourChapter(l, page));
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
  const r = checkWire(tourChapter(l, page as TourPage), expect, t.pending, tg);
  const blocked = !!expect.mustFail || !r.ok;
  return { ...t, pending: null, feedback: r, passed: r.ok, attempt: { wire: r.wire, dsl: r.dsl, ok: r.ok, blocked } };
}
