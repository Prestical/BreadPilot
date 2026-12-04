// Tour pages as tutorial chapters: the tutorial engine (engine.ts) checks clicks and wires against a
// chapter's parts and wires (player.ts tourChapter makes one from a tour page).
import type { GpioMode, Part } from "@breadpilot/circuit-core";
import type { Expectation, TourStep } from "@breadpilot/lessons";

export type { Expectation };
export type TutorialStep = TourStep;

export interface Chapter {
  id: string;
  title: string;
  summary: string;
  parts?: Part[];
  /** Connection DSL lines. */
  wires?: string[];
  gpioModes?: Record<string, GpioMode>;
  steps: TutorialStep[];
}
