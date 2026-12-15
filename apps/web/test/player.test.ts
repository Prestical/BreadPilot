// M20 20.4b: the lesson player (src/tutorial/player.ts, playerState.ts, scene.ts), played through
// the example course that has one page of every kind (test/fixtures/example-course).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { lintCourse } from "@breadpilot/lessons";
import { readCourseFolder, SIM_DEPS } from "../../../packages/lessons/src/files";
import { COURSES, courseFrom, type CourseModel } from "../src/lessons/course";
import { answerKey, canAdvance, learnViewFor, lessonDone, lessonState, PLAYABLE, readProgress, stepCount } from "../src/tutorial/player";
import { lessonKey } from "../src/tutorial/keys";
import * as player from "../src/tutorial/playerState";
import { tutorialScene } from "../src/tutorial/scene";

const dir = fileURLToPath(new URL("./fixtures/example-course/", import.meta.url));
const read = (f: string) => JSON.parse(readFileSync(dir + f, "utf8")) as unknown;
const EXAMPLE: CourseModel = courseFrom({ "x/course.json": read("course.json"), "x/01-every-page.lesson.json": read("01-every-page.lesson.json") });
const lm = EXAMPLE.lessons[0]!;
const kinds = lm.lesson.pages.map((p) => p.kind);

/** Plays the whole lesson: answers every question (right), does the tour's click, presses Next. */
function playThrough(c: CourseModel): player.TutorialState {
  let t = player.initialTut(0, readProgress(null, c));
  t = player.next(c, t); // leave the start screen
  for (let guard = 0; guard < 200 && !t.finished; guard++) {
    const page = c.lessons[t.lesson]!.lesson.pages[t.page]!;
    const before = t;
    if (page.kind === "tour" && page.steps[t.step]!.expect.type === "click") {
      const e = page.steps[t.step]!.expect as { accept: string[] };
      t = player.target(c, t, { kind: "hole", key: e.accept[0]! });
    }
    if (page.kind === "predict" || page.kind === "explain" || (page.kind === "code" && page.stage === "predict")) {
      const q = page.kind === "code" ? page.question! : page;
      t = player.answer(c, t, { choice: q.answer, ...(page.kind === "predict" && page.reasons ? { reason: page.reasonAnswer! } : {}) });
    }
    // Your turn: the lesson's own circuit is a right answer.
    if (page.kind === "yourTurn") t = player.turnCheck(c, t, c.lessons[t.lesson]!.builds[page.circuit]!);
    t = player.next(c, t);
    expect(t, `stuck on page ${before.page + 1} (${page.kind})`).not.toBe(before);
  }
  return t;
}

describe("the example course", () => {
  it("passes the lesson linter (with the simulator)", async () => {
    const r = await lintCourse(readCourseFolder(dir), SIM_DEPS);
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
  }, 60_000);

  it("has every playable page kind and one the player can't play yet", () => {
    for (const k of PLAYABLE) expect(kinds).toContain(k);
    expect(kinds.some((k) => !PLAYABLE.has(k))).toBe(true);
  });

  it("plays from start to end, and every page is then done", () => {
    const t = playThrough(EXAMPLE);
    expect(t.finished).toBe(true);
    expect(lessonDone(lm, t.completed)).toBe(true);
  });
});

describe("Next waits for the learner", () => {
  const at = (kind: string) => lm.lesson.pages.findIndex((p) => p.kind === kind);

  it("a question page opens Next only once an answer is chosen, which saves it", () => {
    const q = at("predict");
    let t = player.goPage(player.initialTut(0, readProgress(null, EXAMPLE)), q);
    expect(canAdvance(lm, q, 0, false, t.answers)).toBe(false);
    t = player.answer(EXAMPLE, t, { choice: 1 });
    const page = lm.lesson.pages[q]!;
    if (page.kind === "predict" && page.reasons) {
      expect(player.next(EXAMPLE, t)).toBe(t); // the page also asks why
      t = player.answer(EXAMPLE, t, { reason: 0 });
    }
    expect(player.next(EXAMPLE, t).page).toBe(q + 1);
    // Its answer shows on a later page, so it can still be changed.
    expect(player.answer(EXAMPLE, t, { choice: 0 }).answers[answerKey(lm, q)]).toMatchObject({ choice: 0, locked: true });
  });

  it("the → key starts the lesson where it stopped, waits for an answer and goes on to the next lesson", () => {
    const q = at("predict");
    const begin = player.initialTut(0, readProgress(null, EXAMPLE));
    expect(player.forward(EXAMPLE, begin)).toMatchObject({ intro: false, page: 0 });
    const stopped = { ...player.goPage(begin, q), intro: true };
    const t = player.forward(EXAMPLE, stopped);
    expect(t).toMatchObject({ intro: false, page: q });
    expect(player.forward(EXAMPLE, t)).toBe(t);
    const two = { ...EXAMPLE, lessons: [lm, lm] };
    expect(player.forward(two, { ...t, finished: true })).toMatchObject({ lesson: 1, intro: true, finished: false });
    expect(player.forward(EXAMPLE, { ...t, finished: true })).toMatchObject({ lesson: 0, finished: true });
  });

  it("only a plain ← or → outside text fields, knobs and open windows turns the page", () => {
    const press = (key: string, more: object = {}, inField = false) => lessonKey({ key, target: { closest: () => (inField ? {} : null) }, ...more } as unknown as KeyboardEvent);
    let open = false;
    vi.stubGlobal("document", { querySelector: () => (open ? {} : null) });
    try {
      expect([press("ArrowRight"), press("ArrowLeft"), press("Enter")]).toEqual(["next", "back", null]);
      expect([press("ArrowRight", { repeat: true }), press("ArrowLeft", { metaKey: true }), press("ArrowLeft", { altKey: true }), press("ArrowRight", {}, true)]).toEqual([null, null, null, null]);
      open = true;
      expect(press("ArrowRight")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("an answer stays once the right one is shown", () => {
    const q = at("explain");
    let t = player.goPage(player.initialTut(0, readProgress(null, EXAMPLE)), q);
    t = player.answer(EXAMPLE, t, { choice: 1 });
    expect(t.answers[answerKey(lm, q)]!.locked).toBe(true);
    expect(player.answer(EXAMPLE, t, { choice: 0 })).toBe(t);
  });

  it("a tour click task opens Next only after the right click", () => {
    const tour = at("tour");
    let t = player.goPage(player.initialTut(0, readProgress(null, EXAMPLE)), tour);
    t = player.target(EXAMPLE, t, { kind: "hole", key: "31g" });
    expect(t.passed).toBe(false);
    expect(t.feedback?.message).toMatch(/Row 30, column g/);
    t = player.target(EXAMPLE, t, { kind: "hole", key: "30g" });
    expect(t.passed).toBe(true);
  });

  it("a build page has one step per build step, and Back walks them back", () => {
    const b = at("build");
    const n = stepCount(lm, lm.lesson.pages[b]!);
    expect(n).toBeGreaterThan(3);
    let t = player.goPage(player.initialTut(0, readProgress(null, EXAMPLE)), b);
    for (let i = 0; i < n - 1; i++) t = player.next(EXAMPLE, t);
    expect([t.page, t.step]).toEqual([b, n - 1]);
    t = player.next(EXAMPLE, t);
    expect([t.page, t.step]).toEqual([b + 1, 0]);
    t = player.back(EXAMPLE, t);
    expect([t.page, t.step]).toEqual([b, n - 1]);
  });

  it("Back from the first page returns to the start screen", () => {
    const t = player.back(EXAMPLE, player.start(player.initialTut(0, readProgress(null, EXAMPLE))));
    expect(t.intro).toBe(true);
  });
});

describe("the camera and the learning table follow the page", () => {
  it("reading and questions at the whiteboard, hands-on pages at the table", () => {
    const view = (kind: string) => learnViewFor(lm.lesson.pages.find((p) => p.kind === kind), 0);
    expect(["read", "meet", "predict", "explain"].map(view)).toEqual(["board", "board", "board", "board"]);
    expect(["build", "run", "code", "real", "measure"].map(view)).toEqual(["table", "table", "table", "table", "table"]);
    expect(learnViewFor(lm.lesson.pages[0], 0, true)).toBe("board");
    expect(learnViewFor(lm.lesson.pages[0], 0, false, true)).toBe("board");
  });

  it("a tour page keeps the tutorial's rule: its opening reading step at the whiteboard, tasks at the table", () => {
    const tour = lm.lesson.pages.find((p) => p.kind === "tour")!;
    if (tour.kind !== "tour") throw new Error();
    tour.steps.forEach((s, i) => expect(learnViewFor(tour, i)).toBe(i === 0 && s.expect.type === "next" ? "board" : "table"));
  });

  it("every page draws a table scene; a build page step by step, other pages the finished circuit", () => {
    // The scene reads COURSES, so use the built-in course's index with the example's lessons in place.
    COURSES.push(EXAMPLE);
    try {
      const course = COURSES.length - 1;
      let t = { ...player.initialTut(course, readProgress(null, EXAMPLE)), intro: false };
      const b = lm.lesson.pages.findIndex((p) => p.kind === "build");
      for (let page = 0; page < lm.lesson.pages.length; page++) expect(() => tutorialScene({ ...t, page })).not.toThrow();
      t = { ...t, page: b, step: 0 };
      const first = tutorialScene(t).model;
      const run = tutorialScene({ ...t, page: b + 1 }).model;
      expect(first.parts.length).toBe(0);
      expect(run.parts.map((p) => p.state)).toEqual(["done", "done"]);
      // The build page's `show` lights GP16's pin (pin 21); part names aren't holes and are left out.
      expect(tutorialScene({ ...t, step: 1 }).model.highlights).not.toContain("LED1.anode");
    } finally {
      COURSES.pop();
    }
  });
});

describe("progress on this computer", () => {
  it("reads saved progress, and ignores what doesn't fit the course", () => {
    const saved = JSON.stringify({ completed: ["01-every-page/p1", 5], answers: {}, lesson: 9, page: 99 });
    expect(readProgress(saved, EXAMPLE)).toEqual({ completed: ["01-every-page/p1"], answers: {}, turns: {}, lesson: 0, page: 0 });
    expect(readProgress("{not json", EXAMPLE)).toEqual({ completed: [], answers: {}, turns: {}, lesson: 0, page: 0 });
  });

  it("starts at the lesson's start screen, and can continue where it was", () => {
    const t = player.initialTut(0, { completed: [], answers: {}, lesson: 0, page: 3 });
    expect(t.intro).toBe(true);
    expect(player.start(t, 3).page).toBe(3);
  });
});

describe("the lessons tree", () => {
  it("a lesson is new, started or done from the saved progress", () => {
    const keys = lm.lesson.pages.map((_, i) => answerKey(lm, i));
    expect(lessonState(lm, 0, { completed: [], answers: {}, lesson: 0, page: 0 })).toBe("new");
    expect(lessonState(lm, 0, { completed: [], answers: {}, lesson: 0, page: 4 })).toBe("started");
    expect(lessonState(lm, 0, { completed: keys.slice(0, 2), answers: {}, lesson: 0, page: 0 })).toBe("started");
    expect(lessonState(lm, 0, { completed: keys, answers: {}, lesson: 0, page: 0 })).toBe("done");
  });

  it("any lesson can be opened directly, at its start screen", () => {
    const t = player.goLesson({ ...player.initialTut(0, readProgress(null, EXAMPLE)), intro: false, page: 5 }, 0);
    expect([t.lesson, t.page, t.intro]).toEqual([0, 0, true]);
  });
});

describe("clicks ask why (20.4e)", () => {
  const at = (kind: string) => lm.lesson.pages.findIndex((p) => p.kind === kind);
  const on = (kind: string) => ({ ...player.goPage(player.initialTut(0, readProgress(null, EXAMPLE)), at(kind)) });

  it("a Pico pin or a part's hole explains it; the same click again closes it", () => {
    let t = on("run");
    t = player.target(EXAMPLE, t, { kind: "pin", phys: 21 });
    expect(t.explain).toEqual({ kind: "pin", phys: 21 });
    t = player.target(EXAMPLE, t, { kind: "hole", key: "30g" });
    expect(t.explain).toEqual({ kind: "part", ref: "LED1" });
    t = player.target(EXAMPLE, t, { kind: "hole", key: "30g" });
    expect(t.explain).toBeNull();
    // An empty hole explains nothing.
    expect(player.target(EXAMPLE, t, { kind: "hole", key: "50a" }).explain).toBeNull();
  });

  it("an open tour task still takes the click", () => {
    const t = player.target(EXAMPLE, on("tour"), { kind: "hole", key: "30g" });
    expect(t.passed).toBe(true);
    expect(t.explain).toBeNull();
  });

  it("moving on closes the explanation", () => {
    const t = player.explainAt(on("read"), { kind: "part", ref: "LED1" });
    expect(player.next(EXAMPLE, t).explain).toBeNull();
  });

  it("the table circuit is the page's circuit (or a tour page's chapter)", () => {
    expect(player.tableBuild(EXAMPLE, on("run"))?.parts.map((p) => p.ref)).toEqual(["R1", "LED1"]);
    expect(player.tableBuild(EXAMPLE, on("read"))).toBeUndefined();
  });
});

