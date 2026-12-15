// M22 U9c/U9d: the Playground on the Arduino Uno R3, the board picked on the learning table. A circuit is built
// click by click on the Uno (its header sockets, rails only), checked with the 5 V rules, and given an Arduino C++
// starter sketch and checker; the Pico's bench and its circuit are untouched by the switch.
import { beforeEach, describe, expect, it } from "vitest";
import { formatWire, layoutProject, UNO_R3, type Build } from "@breadpilot/circuit-core";
import { parseTargetKey, type Target } from "../src/scene/targets";
import { addPart, addWire, check, codeCheck, COURSE_PARTS, emptyBuild, holeProblem, lessonFor, pinRoles, runBlocked, starterCode, trayOf, UNO_PARTS, withRoles, type Result } from "../src/playground/playground";
import { playgroundBoard } from "../src/playground/scene";

/** A plain localStorage for the bench tests (the tests run in Node). */
const store = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0 } as Storage;

const t = (k: string): Target => parseTargetKey(k)!;
const pin = (name: string): Target => ({ kind: "pin", phys: UNO_R3.pins.find((p) => p.name === name)!.phys });
const ok = (r: Result): Build => {
  if (!r.ok) throw new Error(r.message);
  return r.build;
};

/** An LED on D2 by hand, as a learner clicks it: resistor, LED, then the wires (rails only, D18). */
function unoLed(): Build {
  let b = ok(addPart(emptyBuild(UNO_R3.id), "resistor", { a: "4g", b: "7g" }, { ohms: 220 }));
  b = ok(addPart(b, "led-5mm", { anode: "7h", cathode: "8h" }, { color: "red" }));
  b = ok(addWire(b, pin("D2"), t("4j")));
  b = ok(addWire(b, t("8f"), t("RL-:8")));
  b = ok(addWire(b, pin("GND"), t("RR-:20")));
  return ok(addWire(b, t("RR-:22"), t("RL-:22")));
}

describe("the Playground on the Arduino Uno R3", () => {
  it("wires to the Uno's header sockets, by their names", () => {
    const b = unoLed();
    expect(b.boardId).toBe(UNO_R3.id);
    expect(b.wires.map(formatWire)).toEqual(["#17(D2) -> #4j", "#8f -> #RL-", "#6(GND) -> #RR-", "#RR- -> #RL-"]);
    // A ground wire is black, the signal one is the first signal colour.
    expect(b.wires.map((w) => w.color)).toEqual(["yellow", "black", "black", "black"]);
  });

  it("checks it with the 5 V rules and gives D2 the role its LED needs", () => {
    const b = unoLed();
    expect(check(b).findings).toEqual([]);
    expect(pinRoles(b)).toEqual([{ gpio: "D2", mode: "out", why: "drives R1" }]);
    // No Pico on the breadboard: rows 1-20 are free for parts.
    expect(holeProblem(emptyBuild(UNO_R3.id), "5c")).toBeNull();
  });

  it("finds an unsafe Uno circuit, with no course-1 lesson to point at (that course teaches the Pico)", () => {
    let b = ok(addPart(emptyBuild(UNO_R3.id), "led-5mm", { anode: "7h", cathode: "8h" }));
    b = ok(addWire(b, pin("D2"), t("7j")));
    b = ok(addWire(b, t("8f"), t("RL-:8")));
    b = ok(addWire(b, pin("GND"), t("RR-:20")));
    b = ok(addWire(b, t("RR-:22"), t("RL-:22")));
    const f = check(b).findings;
    expect(f.some((x) => x.issue.severity === "error")).toBe(true);
    for (const x of f) expect(lessonFor(x.issue, b)).toBeUndefined();
    expect(runBlocked(b, starterCode(b))).toBe("The circuit isn't safe yet: fix the problems marked Unsafe first.");
  });

  it("starts an Arduino C++ sketch for the wiring and checks it with the Arduino checker", () => {
    const b = unoLed();
    const sketch = starterCode(b);
    expect(sketch).toBe("void setup() {\n  pinMode(2, OUTPUT);\n}\n\nvoid loop() {\n  // What the Uno does again and again.\n}\n");
    expect(codeCheck(sketch, b).ok).toBe(true);
    expect(runBlocked(b, sketch)).toBeNull();
    const wrong = codeCheck(sketch.replace("pinMode(2", "pinMode(7"), b);
    expect(wrong.ok).toBe(false);
    expect(wrong.issues.map((i) => i.code)).toContain("A001");
  });

  it("offers only the parts checked on the Uno's 5 V; the Pico keeps its tray", () => {
    expect(trayOf(emptyBuild(UNO_R3.id))).toEqual(UNO_PARTS);
    expect(trayOf(emptyBuild("pico-2-w"))).toEqual(COURSE_PARTS);
  });

  it("equals the layout engine's circuit when built click by click the same way", () => {
    const auto = layoutProject([{ kind: "led" }], UNO_R3).build;
    expect(withRoles(unoLed()).gpioModes).toEqual(auto.gpioModes);
    expect(unoLed().parts.map((p) => [p.ref, p.type, p.legs])).toEqual(auto.parts.map((p) => [p.ref, p.type, p.legs]));
  });

  it("draws the Uno beside the breadboard, and the Pico's scene exactly as before", () => {
    expect(playgroundBoard(unoLed()).model.board).toBe(UNO_R3.id);
    expect("board" in playgroundBoard(emptyBuild("pico-2-w")).model).toBe(false);
  });
});

describe("picking a board switches the Playground's bench", () => {
  beforeEach(() => store.clear());

  it("keeps each board's circuit and code apart, and remembers the choice", async () => {
    const { usePlayground } = await import("../src/playground/playgroundStore");
    const { useBoardChoice } = await import("../src/boardChoice");
    const pg = usePlayground.getState;
    expect(useBoardChoice.getState().board).toBe("pico-2-w");
    pg().setCode("# pico code");
    const picoBuild = pg().build;

    useBoardChoice.getState().setBoard(UNO_R3.id);
    expect(store.get("breadpilot.board")).toBe(UNO_R3.id);
    expect(pg().build.boardId).toBe(UNO_R3.id);
    expect(pg().build.parts).toEqual([]);
    expect(pg().code).toBe("");
    pg().setCode("void setup() {}\nvoid loop() {}\n");
    expect(store.get("breadpilot.playground.arduino-uno-r3")).toContain("void setup()");

    useBoardChoice.getState().setBoard("pico-2-w");
    expect(pg().build).toEqual(picoBuild);
    expect(pg().code).toBe("# pico code");
    // The Pico's circuit stays under the key it always had.
    expect(JSON.parse(store.get("breadpilot.playground")!).code).toBe("# pico code");
  });

  it("asks once with the pop-up: closing it keeps the board and isn't asked again", async () => {
    const { useBoardChoice } = await import("../src/boardChoice");
    const b = useBoardChoice.getState;
    useBoardChoice.setState({ asked: false, pickerOpen: false });
    b().openPicker();
    expect(b().pickerOpen).toBe(true);
    const before = b().board;
    b().closePicker();
    expect([b().pickerOpen, b().asked, b().board]).toEqual([false, true, before]);
    expect(store.get("breadpilot.boardAsked")).toBe("1");
  });
});
