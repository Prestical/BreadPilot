// 20.6e golden tests: "Your turn" pages (src/tutorial/turn.ts, playerState turn moves). Any correct
// layout passes, wherever the parts sit; what is wrong is said gently; hints come one at a time and
// the answer only after the last one.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Build } from "@breadpilot/circuit-core";
import type { YourTurnPage } from "@breadpilot/lessons";
import { courseFrom, type CourseModel } from "../src/lessons/course";
import { parseTargetKey } from "../src/scene/targets";
import { addPart, addWire, EMPTY_BUILD, type Result } from "../src/playground/playground";
import { canAdvance, answerKey } from "../src/tutorial/player";
import * as player from "../src/tutorial/playerState";
import { canShowAnswer, checkTurn, moreHint, NEW_TURN, toggleAnswer } from "../src/tutorial/turn";

const dir = fileURLToPath(new URL("./fixtures/example-course/", import.meta.url));
const read = (f: string) => JSON.parse(readFileSync(dir + f, "utf8")) as unknown;
const C: CourseModel = courseFrom({ "x/course.json": read("course.json"), "x/01-every-page.lesson.json": read("01-every-page.lesson.json") });
const lm = C.lessons[0]!;
const turnIndex = lm.lesson.pages.findIndex((p) => p.kind === "yourTurn");
const page = lm.lesson.pages[turnIndex] as YourTurnPage;

const ok = (r: Result): Build => {
  if (!r.ok) throw new Error(r.message);
  return r.build;
};
const t = (k: string) => parseTargetKey(k)!;
/** The example's LED circuit (R1 330 Ω from GP16 to LED1, LED1 to GND) somewhere else on the board. */
function led(rows = 40, opts: { ohms?: number; noGround?: boolean; backwards?: boolean } = {}): Build {
  let b = ok(addPart(EMPTY_BUILD, "resistor", { a: `${rows}j`, b: `${rows + 3}j` }, { ohms: opts.ohms ?? 330 }));
  b = ok(addPart(b, "led-5mm", opts.backwards ? { anode: `${rows + 4}i`, cathode: `${rows + 3}i` } : { anode: `${rows + 3}i`, cathode: `${rows + 4}i` }));
  b = ok(addWire(b, t("pin:21"), t(`${rows}h`)));
  return opts.noGround ? b : ok(addWire(b, t(`${rows + 4}h`), t("pin:23")));
}
const checkIt = (b: Build) => checkTurn(b, page.checks, lm.builds);

describe("checking a your-turn circuit", () => {
  it("the example has a your-turn page on its LED circuit", () => {
    expect(turnIndex).toBeGreaterThan(-1);
    expect(page.checks.same).toBe("c1");
  });

  it("passes with any correct layout: other rows, the other half's wiring", () => {
    expect(checkIt(led(40))).toEqual({ passed: true, problems: [] });
    expect(checkIt(led(50)).passed).toBe(true);
    expect(checkIt(lm.builds.c1!).passed).toBe(true);
  });

  it("an empty board says so", () => {
    expect(checkIt(EMPTY_BUILD).problems[0]).toMatch(/empty/);
  });

  it("a missing wire is counted and one end is named, not the whole answer", () => {
    const r = checkIt(led(40, { noGround: true }));
    expect(r.passed).toBe(false);
    // One join missing, and nothing "too many": the GND net is only short of the LED.
    expect(r.problems).toEqual(["1 join is still missing, for example GND and LED1's cathode."]);
  });

  it("the wrong resistor value fails, with both values in words", () => {
    const r = checkIt(led(40, { ohms: 10000 }));
    expect(r.passed).toBe(false);
    expect(r.problems[0]).toMatch(/R1 should be 330 Ω; yours is 10 kΩ/);
  });

  it("an extra part fails; a missing part is named", () => {
    const extra = ok(addPart(led(40), "button-6mm", { "1a": "55e", "1b": "55f", "2a": "57e", "2b": "57f" }));
    expect(checkIt(extra).problems.join(" ")).toMatch(/BTN1 isn't part of this circuit/);
    const onlyLed = ok(addPart(EMPTY_BUILD, "led-5mm", { anode: "40j", cathode: "41j" }));
    expect(checkIt(onlyLed).problems.join(" ")).toMatch(/R1 \(Resistor\) isn't on the board yet/);
  });

  it("an LED in backwards joins the same holes the other way round: not the same circuit", () => {
    expect(checkIt(led(40, { backwards: true })).passed).toBe(false);
  });

  it("a wire to the wrong place: one join missing, one too many", () => {
    let b = ok(addPart(EMPTY_BUILD, "resistor", { a: "40j", b: "43j" }, { ohms: 330 }));
    b = ok(addPart(b, "led-5mm", { anode: "43i", cathode: "44i" }));
    b = ok(addWire(b, t("pin:22"), t("40h"))); // GP17 instead of GP16
    b = ok(addWire(b, t("44h"), t("pin:23")));
    const r = checkIt(b);
    expect(r.problems[0]).toMatch(/^1 join is still missing, for example GP16 \(pin 21\) and R1's a/);
    expect(r.problems[1]).toMatch(/^1 join too many: GP17 \(pin 22\) and R1's a shouldn't be joined/);
  });

  it("nothing unsafe passes, even when the page doesn't ask for safe", () => {
    let b = ok(addPart(EMPTY_BUILD, "led-5mm", { anode: "40j", cathode: "41j" }));
    b = ok(addWire(ok(addWire(b, t("pin:21"), t("40h"))), t("41h"), t("pin:23")));
    const r = checkTurn(b, { same: "c1" }, lm.builds);
    expect(r.passed).toBe(false);
    expect(r.problems[0]).toMatch(/^Unsafe: LED1 has no resistor/);
  });
});

describe("the hint ladder", () => {
  it("hints come one at a time and stop at the last", () => {
    let s = NEW_TURN;
    s = moreHint(s, 3);
    expect(s.hints).toBe(1);
    s = moreHint(moreHint(moreHint(s, 3), 3), 3);
    expect(s.hints).toBe(3);
  });

  it("the answer can be laid on the table only after the last hint", () => {
    expect(canShowAnswer({ ...NEW_TURN, hints: 2 }, 3)).toBe(false);
    expect(toggleAnswer({ ...NEW_TURN, hints: 2 }, 3).answer).toBe(false);
    expect(toggleAnswer({ ...NEW_TURN, hints: 3 }, 3).answer).toBe(true);
    expect(toggleAnswer(toggleAnswer({ ...NEW_TURN, hints: 3 }, 3), 3).answer).toBe(false);
  });
});

describe("a your-turn page in the player", () => {
  const atTurn = () => player.goPage(player.initialTut(0, { completed: [], answers: {}, lesson: 0, page: 0 }), turnIndex);

  it("Next opens only after a passing check, and a pass stays passed", () => {
    let s = atTurn();
    expect(canAdvance(lm, turnIndex, 0, false, s.answers, s.turns)).toBe(false);
    s = player.turnCheck(C, s, led(40, { noGround: true }));
    expect(player.turnOf(C, s).passed).toBe(false);
    expect(player.next(C, s).page).toBe(turnIndex);
    s = player.turnCheck(C, s, led(40));
    expect(player.turnOf(C, s).passed).toBe(true);
    s = player.turnCheck(C, s, EMPTY_BUILD);
    expect(player.turnOf(C, s).passed).toBe(true);
    expect(player.next(C, s).page).toBe(turnIndex + 1);
  });

  it("hints and the pass are saved with the progress", () => {
    let s = player.turnHint(C, atTurn());
    s = player.turnCheck(C, s, led(40));
    const saved = player.progressOf(s);
    expect(saved.turns?.[answerKey(lm, turnIndex)]?.hints).toBe(1);
    expect(saved.turns?.[answerKey(lm, turnIndex)]?.passed).toBe(true);
  });

  it("hint and answer moves do nothing on other pages", () => {
    const s = player.goPage(atTurn(), 0);
    expect(player.turnHint(C, s)).toBe(s);
    expect(player.turnAnswer(C, s)).toBe(s);
  });
});
