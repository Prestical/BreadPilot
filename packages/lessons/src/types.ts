// The lesson and course format (M20 20.4, format version 1). One open format for the built-in
// courses and for lessons teachers write: plain data, no scripts or HTML. The format reference for
// authors is data/lessons/README.md; keep the two in step.
import type { GpioMode, Part } from "@breadpilot/circuit-core";

/** The newest format version this code reads. A course with a newer one is refused, not guessed at. */
export const LESSON_FORMAT = 1;

export interface Course {
  format: number;
  /** Folder name and the key progress is saved under, e.g. "course-1". */
  id: string;
  /** The course's own version ("1.0.0"); progress is kept per id + version. */
  version: string;
  title: string;
  summary: string;
  /** The board the lessons are written for, e.g. "pico-2-w". */
  board: string;
  /** Language of the texts, e.g. "en" or "tr". */
  language: string;
  /** Licence of the lesson texts and images, e.g. "CC-BY-4.0". */
  licence: string;
  authors: string[];
  /** Open works the course's facts were checked with, named in the list of lessons. */
  credits?: { title: string; by: string; licence: string; url: string }[];
  /** Words with a one-line meaning, shown when a lesson writes the word in **bold**. Keys lower case. */
  glossary?: Record<string, string>;
  /** Lesson ids in order; lesson `<id>` is the file `<id>.lesson.json` next to course.json. */
  lessons: string[];
}

/** A picture on a page. Until the file exists the app shows a placeholder frame of the same size. */
export interface ImageRef {
  /** File name inside the course's images/ folder. */
  image: string;
  /** What the picture shows, for screen readers. */
  alt: string;
  caption?: string;
  /** Width ÷ height (default 16 / 9). */
  aspect?: number;
}

/** A circuit stored exactly: every part's legs in their holes, every wire as a connection line. */
export interface Circuit {
  parts: Part[];
  /** Connection DSL lines, e.g. "#33(GND) -> #31j(LED1.cathode)". */
  wires: string[];
  gpioModes?: Record<string, GpioMode>;
  /** A circuit that is wrong on purpose ("what's wrong here?"): the validator must find exactly this check code (an error, or a warning such as W009 for an LED in backwards). */
  broken?: string;
}

/** A sentence the simulator can test: when something happens, what the circuit does. */
export interface Claim {
  when: string;
  then: string;
}

export interface CodeEntry {
  /** The circuit (name in the lesson's `circuits`) this program runs on. */
  circuit: string;
  source: string;
  claims?: Claim[];
}

/** What must work for a task to pass. Only code decides: validator, code checker, simulator. */
export interface Checks {
  /** The wiring passes the validator with no errors. */
  safe?: boolean;
  /** The learner's circuit has the same connections as this circuit (holes may differ). */
  same?: string;
  /** The learner's code does this in the simulator. */
  claims?: Claim[];
  /** The learner's code passes the code checker. */
  codeChecks?: boolean;
}

export type Expectation =
  | { type: "next" }
  | { type: "click"; accept: string[]; hint: string; success: string }
  | { type: "wire"; from: string[]; to: string[]; hint: string; success: string; mustFail?: string };

/** One step of a guided tour on the board (Lesson 0's format). */
export interface TourStep {
  text: string;
  /** Target keys the camera frames. */
  focus?: string[];
  highlight?: string[];
  /** Reveal the circuit's wires from this step on. */
  showWires?: boolean;
  expect: Expectation;
}

export type Where = "board" | "table";
export type CodeStage = "predict" | "run" | "investigate" | "modify" | "make";
export type Quantity = "voltage" | "current" | "resistance";

interface PageBase {
  /** Needed when another page refers to this one. */
  id?: string;
  /** Where the camera goes: the whiteboard or the learning table. */
  where?: Where;
  /** What lights up while the page is shown: holes, pin:21, GP16, LED1, LED1.anode. */
  show?: string[];
}

export interface ReadPage extends PageBase {
  kind: "read";
  title: string;
  /** 2-4 short key points, one idea each. */
  points: string[];
  image?: ImageRef;
  /** One line on why it matters for the circuit. */
  why?: string;
  /** Details behind a "more" fold. */
  more?: string[];
  /** A circuit shown on the learning table with the page (e.g. a "what's wrong here?" circuit). */
  circuit?: string;
}

export interface MeetPage extends PageBase {
  kind: "meet";
  /** The part pack id, e.g. "led-5mm". */
  part: string;
  title?: string;
  points?: string[];
  image?: ImageRef;
  /** The part's schematic symbol. */
  symbol?: ImageRef;
}

export interface Question {
  question: string;
  choices: string[];
  /** Index of the right choice. */
  answer: number;
}

export interface PredictPage extends PageBase, Question {
  kind: "predict";
  /** Optional second tier: why. */
  reasons?: string[];
  reasonAnswer?: number;
  /** How sure the learner is (third tier); lessons may have it, the app no longer asks. */
  sure?: boolean;
  /** The page that shows what really happens. */
  shownBy?: string;
}

export interface BuildPage extends PageBase {
  kind: "build";
  circuit: string;
  /** Extra notes on numbered build steps (the steps themselves are made by the app). */
  notes?: { step: number; text: string }[];
  tasks?: TourStep[];
}

export interface RunPage extends PageBase {
  kind: "run";
  code: string;
  /** What to try while it runs ("Press BTN1"). */
  try?: string[];
}

export interface ExplainPage extends PageBase, Question {
  kind: "explain";
  /** The predict page this one looks back at. */
  predict: string;
}

export interface CodePage extends PageBase {
  kind: "code";
  code: string;
  stage: CodeStage;
  /** predict stage: a question about the program. */
  question?: Question;
  /** investigate stage: notes on lines (1-based). */
  lines?: { line: number; text: string }[];
  /** modify / make stage: what to change or make. */
  task?: string;
  checks?: Checks;
}

export interface MeasurePage extends PageBase {
  kind: "measure";
  circuit: string;
  quantity: Quantity;
  /** Two targets for volts or ohms (red probe first). */
  probes?: [string, string];
  /** A part ref for current. */
  through?: string;
  question?: string;
  /** Allowed difference as a fraction (0.05 = 5 %). */
  tolerance?: number;
}

export interface YourTurnPage extends PageBase {
  kind: "yourTurn";
  /** The circuit to build (shown only by the last hint). */
  circuit: string;
  goal: string;
  /** Hints from the idea, to where, to the answer. */
  hints: string[];
  checks: Checks;
}

export interface ChallengePage extends PageBase {
  kind: "challenge";
  goal: string;
  /** Part pack ids the learner may use. */
  parts: string[];
  hints: string[];
  checks: Checks;
}

export interface RealPage extends PageBase {
  kind: "real";
  circuit: string;
  code?: string;
  /** What the learner should see on the real board. */
  expect: string[];
  /** If it doesn't work: what to check, one line each. */
  troubleshoot?: string[];
}

export interface PdfPage extends PageBase {
  kind: "pdf";
  /** File name inside the course folder's files/ folder. */
  file: string;
  /** Page numbers (1-based) shown in order. */
  pages: number[];
  circuit?: string;
}

export interface TourPage extends PageBase {
  kind: "tour";
  id: string;
  title: string;
  summary: string;
  circuit?: string;
  steps: TourStep[];
}

export type Page =
  | ReadPage
  | MeetPage
  | PredictPage
  | BuildPage
  | RunPage
  | ExplainPage
  | CodePage
  | MeasurePage
  | YourTurnPage
  | ChallengePage
  | RealPage
  | PdfPage
  | TourPage;

export type PageKind = Page["kind"];

export interface Lesson {
  id: string;
  title: string;
  summary: string;
  /** About how long it takes. */
  minutes: number;
  /** What the learner can explain and do afterwards. */
  goals: { explain: string[]; do: string[] };
  circuits?: Record<string, Circuit>;
  code?: Record<string, CodeEntry>;
  pages: Page[];
}
