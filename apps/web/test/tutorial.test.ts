// The tutorial engine (src/tutorial/engine.ts): tour-page click and wire tasks, wires checked by the
// real validator. Small inline chapters, so the tests don't depend on any course's files.
import { describe, expect, it } from "vitest";
import type { Chapter, Expectation } from "../src/tutorial/chapters";
import { checkClick, checkWire, lintChapter } from "../src/tutorial/engine";
import type { Target } from "../src/scene/targets";

const hole = (key: string): Target => ({ kind: "hole", key });
const click = (accept: string[]): Extract<Expectation, { type: "click" }> => ({ type: "click", accept, hint: "Look again.", success: "Yes." });
const wire = (from: string[], to: string[], mustFail?: string): Extract<Expectation, { type: "wire" }> => ({ type: "wire", from, to, hint: "Pin 38 is in row 3 on the right.", success: "Done.", ...(mustFail ? { mustFail } : {}) });
const bare = (steps: Expectation[]): Chapter => ({ id: "t", title: "T", summary: "S", steps: steps.map((expect) => ({ text: "Do it.", expect })) });

describe("a chapter is checked", () => {
  it("passes with real targets, a safe build and hints", () => {
    expect(() => lintChapter(bare([{ type: "next" }, click(["30a", "RR-"]), wire(["3j", "pin:38"], ["RR-"])]))).not.toThrow();
  });

  it("refuses a target that doesn't exist", () => {
    expect(() => lintChapter({ ...bare([{ type: "next" }]), steps: [{ text: "x", focus: ["99z"], expect: { type: "next" } }] })).toThrow(/bad target/);
  });
});

describe("click answers", () => {
  it("accepts only the listed holes (one strip, not across the channel)", () => {
    const e = click(["30a", "30b", "30d", "30e"]);
    expect(checkClick(e, hole("30e")).ok).toBe(true);
    expect(checkClick(e, hole("30f")).ok).toBe(false);
    expect(checkClick(e, hole("30f")).message).toMatch(/Look again/);
  });

  it("accepts any row of a rail", () => {
    const e = click(["RR-"]);
    expect(checkClick(e, { kind: "rail", rail: "RR-", row: 50 }).ok).toBe(true);
    expect(checkClick(e, { kind: "rail", rail: "RR+", row: 50 }).ok).toBe(false);
  });

  it("knows a pin by its number", () => {
    const e = click(["pin:21"]);
    expect(checkClick(e, { kind: "pin", phys: 21 }).ok).toBe(true);
    expect(checkClick(e, { kind: "pin", phys: 16 }).ok).toBe(false);
  });
});

describe("wire answers use the real validator", () => {
  it("3V3 → GND is blocked with E001 when the task expects that", () => {
    const e = wire(["5j", "5i", "pin:36"], ["3j", "3i", "pin:38"], "E001");
    const r = checkWire(bare([e]), e, hole("5j"), hole("3j"));
    expect(r.ok).toBe(true);
    expect(r.issue?.code).toBe("E001");
    expect(r.dsl).toBe("#5j -> #3j");
  });

  it("GND → − rail passes, either click order", () => {
    const e = wire(["3j", "3i", "pin:38"], ["RR-"]);
    expect(checkWire(bare([e]), e, hole("3j"), { kind: "rail", rail: "RR-", row: 9 }).ok).toBe(true);
    expect(checkWire(bare([e]), e, { kind: "rail", rail: "RR-", row: 9 }, { kind: "pin", phys: 38 }).ok).toBe(true);
  });

  it("a wire to the wrong place gets the hint", () => {
    const e = wire(["3j", "3i", "pin:38"], ["RR-"]);
    const r = checkWire(bare([e]), e, hole("3j"), { kind: "rail", rail: "RR+", row: 9 });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/different place/);
  });

  it("a short the task didn't ask for is stopped with the validator's reason", () => {
    const e = wire(["5j"], ["3j"]);
    const r = checkWire(bare([e]), e, hole("5j"), hole("3j"));
    expect(r.ok).toBe(false);
    expect(r.issue?.code).toBe("E001");
  });
});

describe("a tour on the Arduino Uno R3 (v0.6.1: the Uno course's Lesson 0)", () => {
  const pin = (phys: number): Target => ({ kind: "pin", phys });
  const uno = (steps: Expectation[]): Chapter => ({ ...bare(steps), board: "arduino-uno-r3" });

  it("builds on the Uno and names its pins", () => {
    const r = checkWire(uno([]), wire(["pin:29"], ["RR-"]), pin(29), { kind: "rail", rail: "RR-", row: 10 });
    expect(r.ok).toBe(true);
    expect(r.dsl).toMatch(/^#29\(GND\) -> #RR-/);
  });

  it("stops a short from 5V to GND with the Uno's own check", () => {
    const r = checkWire(uno([]), wire(["pin:5"], ["pin:6", "pin:29"], "E001"), pin(5), pin(29));
    expect(r.ok).toBe(true);
    expect(r.issue?.code).toBe("E001");
  });

  it("a chapter without a board is still on the Pico", () => {
    expect(checkWire(bare([]), wire(["3j", "pin:38"], ["RR-"]), hole("3j"), { kind: "rail", rail: "RR-", row: 10 }).ok).toBe(true);
  });
});

describe("what a page's show lights on the table", async () => {
  const { showKeys } = await import("../src/tutorial/scene");
  const build = { boardId: "pico-2-w", parts: [{ ref: "LED1", type: "led-5mm", legs: { anode: "30g", cathode: "31g" } }], wires: [], gpioModes: {} } as never;
  it("holes, rails and pins as they are; parts, legs and pin names as holes and pins", () => {
    expect(showKeys(["30c", "RR-:9", "pin:21"], build, "pico-2-w")).toEqual(["30c", "RR-:9", "pin:21"]);
    expect(showKeys(["LED1"], build, "pico-2-w")).toEqual(["30g", "31g"]);
    expect(showKeys(["LED1.cathode", "GP16"], build, "pico-2-w")).toEqual(["31g", "pin:21"]);
    expect(showKeys(["D9"], undefined, "arduino-uno-r3")).toEqual(["pin:24"]);
    expect(showKeys(["LED9", "LED1.nose"], build, "pico-2-w")).toEqual([]);
  });
});
