// v0.6.1: every page of every course can be shown on the table and its parts and wires clicked. A
// "what's wrong here?" circuit is wrong on purpose and has no build steps: it is shown finished.
// (The app crashed on those pages before: the table asked the step maker, which refuses unsafe circuits.)
import { describe, expect, it } from "vitest";
import { COURSES } from "../src/lessons/course";
import { explainPart, explainWire } from "../src/tutorial/explain";
import { circuitOf } from "../src/tutorial/player";
import { emptyProgress } from "../src/tutorial/player";
import { initialTut } from "../src/tutorial/playerState";
import { tutorialScene } from "../src/tutorial/scene";

describe.each(COURSES.map((c, i) => [c.course.id, i] as const))("%s: every page on the table", (_, ci) => {
  const c = COURSES[ci]!;
  it.each(c.lessons.map((l, li) => [l.lesson.id, li] as const))("%s", (_, li) => {
    const lm = c.lessons[li]!;
    lm.lesson.pages.forEach((page, pi) => {
      const t = { ...initialTut(ci, emptyProgress()), lesson: li, page: pi, intro: false };
      const { model } = tutorialScene(t);
      const name = circuitOf(lm, page);
      const build = name ? lm.builds[name] : undefined;
      if (!build) return;
      // A circuit shown on a page has every part on the table (a build page shows them step by step).
      if (page.kind !== "build" && page.kind !== "tour") expect(model.parts.length, `${lm.lesson.id} page ${pi + 1}`).toBe(build.parts.length);
      for (const p of build.parts) expect(() => explainPart(build, p.ref)).not.toThrow();
      build.wires.forEach((_, wi) => expect(() => explainWire(build, wi)).not.toThrow());
    });
  });
});
