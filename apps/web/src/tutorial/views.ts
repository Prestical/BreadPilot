// M20 20.1: where the camera looks in Learn for a tutorial step (pure, unit-tested). The tutorial
// (Lesson 0) is hands-on: every step points at the board. So each chapter's opening reading step is
// its introduction at the whiteboard, and the rest is done at the learning table (the whiteboard's
// text docks beside the view there). The finished screen is at the whiteboard.
import type { LearnView } from "../scene/room/layout";
import type { TutorialStep } from "./chapters";

export function learnViewForStep(step: TutorialStep | undefined, index: number, finished = false): LearnView {
  if (finished || !step) return "board";
  return index === 0 && step.expect.type === "next" ? "board" : "table";
}
