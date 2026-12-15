// M22 U9b: Learn on the Arduino Uno R3. The course files are app-only (git-ignored), so what needs them is
// skipped in a checkout without them; the rest uses the linter's small Uno course.
import { describe, expect, it } from "vitest";
import { layoutProject, PICO_2_W, UNO_R3 } from "@breadpilot/circuit-core";
import { useBoardChoice } from "../src/boardChoice";
import { COURSES } from "../src/lessons/course";
import { createBench } from "../src/playground/playgroundStore";
import { lessonAnchor, popupAnchor } from "../src/scene/model";
import { fullCurrents } from "../src/run/runStore";
import { useApp } from "../src/store";
import { codeLinks, explainLine, explainPin, linesOfPart, sketchMeaning } from "../src/tutorial/explain";

const build = layoutProject([{ kind: "led", pin: "D9" }, { kind: "button", pin: "D2" }], UNO_R3).build;
const SKETCH = "const int LED = 9;\n\nvoid setup() {\n  pinMode(LED, OUTPUT);\n  pinMode(2, INPUT_PULLUP);\n}\n\nvoid loop() {\n  digitalWrite(LED, HIGH);\n  delay(500);\n}\n";

describe("explaining an Uno circuit and sketch", () => {
  it("names the Uno's sockets and voltages, never the Pico's", () => {
    const pin = (name: string) => explainPin(build, UNO_R3.pins.find((p) => p.name === name)!.phys)!;
    expect(pin("D9").title).toBe("Socket D9");
    expect(pin("D9").lines.join(" ")).toMatch(/5 V \(HIGH\).*marked ~.*Wired to .*LED1/);
    expect(pin("D2").lines.join(" ")).toMatch(/reads HIGH until something joins it to GND/);
    for (const p of UNO_R3.pins) expect(explainPin(build, p.phys)?.lines.join(" ") ?? "", p.name).not.toMatch(/Pico|GP\d|3\.3 V \(1\)|65535/);
  });
  it("links code lines and parts both ways", () => {
    expect(codeLinks(SKETCH, build).get(9)!.parts).toContain("LED1");
    expect(linesOfPart(SKETCH, build, "LED1")).toEqual([1, 4, 9]);
    expect(explainLine(SKETCH, 9, build)!.lines).toEqual(["Sets the pin HIGH: about 5 V.", "Uses D9: R1, LED1."]);
    expect(sketchMeaning("  delay(500);")).toBe("Waits 0.5 seconds.");
  });
  it("opens a lesson's bench on the lesson's board", () => {
    const bench = createBench("");
    bench.getState().open("turn-x", undefined, UNO_R3.id);
    expect(bench.getState().build.boardId).toBe(UNO_R3.id);
  });
});

const uno = COURSES.findIndex((c) => c.course.board === UNO_R3.id);
describe("an LED's brightness while it runs", () => {
  it("shows a big resistor's LED dimmer on the Uno; the Pico's as before", () => {
    const at = (ma: number, board: string) => ma / fullCurrents({ LED1: ma }, board).LED1!;
    expect(at(9.09, UNO_R3.id)).toBe(1);
    expect(at(3, UNO_R3.id)).toBeCloseTo(0.5);
    expect(at(3, PICO_2_W.id)).toBe(1);
  });
});

describe("the lesson card at the table", () => {
  it("stays off the Uno: left of the breadboard, or low on a your-turn page; the Pico's as before", () => {
    const focus: [number, number, number][] = [[1, 0, 2]];
    expect(lessonAnchor(focus)).toEqual(popupAnchor(focus));
    expect(lessonAnchor(focus, UNO_R3.id)[0]).toBeLessThan(0);
    expect(lessonAnchor(focus, UNO_R3.id, true)[2]).toBeGreaterThan(lessonAnchor(focus, UNO_R3.id)[2]);
  });
});

describe.skipIf(uno < 0)("the Uno course in the app", () => {
  it("opens with the microcontroller button, and a lesson opens its own board", () => {
    useBoardChoice.getState().setBoard(PICO_2_W.id);
    expect(COURSES[useApp.getState().tut.course]!.course.board).toBe(PICO_2_W.id);
    useApp.getState().chooseBoard(UNO_R3.id);
    expect(useApp.getState().tut.course).toBe(uno);
    useApp.getState().openLesson(COURSES.findIndex((c) => c.course.board === PICO_2_W.id), 0);
    expect(useBoardChoice.getState().board).toBe(PICO_2_W.id);
    useApp.getState().openLesson(uno, 2);
    expect([useBoardChoice.getState().board, useApp.getState().tut.lesson]).toEqual([UNO_R3.id, 2]);
    useBoardChoice.getState().setBoard(PICO_2_W.id);
  });
  it("carries a compiled program for every sketch", () => {
    for (const l of COURSES[uno]!.lessons) for (const name of Object.keys(l.lesson.code ?? {})) expect(COURSES[uno]!.programs[`${l.lesson.id}--${name}`]?.hex, `${l.lesson.id} ${name}`).toMatch(/^:/);
  });
});
