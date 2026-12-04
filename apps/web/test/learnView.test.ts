// M20 20.1: which Learn view a tutorial step uses (src/tutorial/views.ts).
import { describe, expect, it } from "vitest";
import { CHAPTERS } from "../src/tutorial/chapters";
import { learnViewForStep } from "../src/tutorial/views";

describe("Learn view per tutorial step", () => {
  it("a chapter opens at the whiteboard when its first step is reading; everything else is at the table", () => {
    for (const c of CHAPTERS)
      c.steps.forEach((s, i) => {
        const expected = i === 0 && s.expect.type === "next" ? "board" : "table";
        expect(learnViewForStep(s, i)).toBe(expected);
        // A step that asks for a click is never at the whiteboard (the board must be in view).
        if (s.expect.type !== "next") expect(learnViewForStep(s, i)).toBe("table");
      });
    // Both views are used, so the camera really moves between them.
    const views = new Set(CHAPTERS.flatMap((c) => c.steps.map((s, i) => learnViewForStep(s, i))));
    expect(views).toEqual(new Set(["board", "table"]));
  });

  it("the finished screen and a missing step are at the whiteboard", () => {
    expect(learnViewForStep(CHAPTERS[0]!.steps[1], 1, true)).toBe("board");
    expect(learnViewForStep(undefined, 0)).toBe("board");
  });
});
