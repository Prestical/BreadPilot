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
