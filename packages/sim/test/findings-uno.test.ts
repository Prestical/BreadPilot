// M18 18.7e: the automatic test run and its findings, on the Arduino Uno R3 (M22 U6). One known-bad program per
// finding, and known-good programs (including the false alarms found on the user's saved projects)
// with none. The programs are compiled fixtures (test/fixtures/avr/sim, scripts/sim-fixtures.ts).

import { layoutProject, UNO_R3, type BlockRequest } from "@breadpilot/circuit-core";
import { describe, expect, it } from "vitest";
import { electricalModel } from "../src/circuit";
import { checkUnoBehaviour, testRun } from "../src/index";
import { unoProgram } from "./unoPrograms";

const uno = (kinds: BlockRequest[], program: string) => checkUnoBehaviour({ ...unoProgram(program), circuit: layoutProject(kinds, UNO_R3).build });
const unoCodes = async (kinds: BlockRequest[], program: string) => (await uno(kinds, program)).findings.map((f) => f.code).sort();
const LED_BTN: BlockRequest[] = [{ kind: "led", pin: "D2" }, { kind: "button", pin: "D3" }];
const LED_POT: BlockRequest[] = [{ kind: "led", pin: "D9" }, { kind: "pot", pin: "A0" }];

describe("the automatic test run (from the circuit only)", () => {
  it("settles, presses each button briefly, holds it, presses it twice, sweeps each knob, presses once more, sweeps again, then is quiet", () => {
    const run = testRun(electricalModel(layoutProject([{ kind: "button" }, { kind: "pot" }], UNO_R3).build));
    expect(run.phases.map((p) => p.label)).toEqual(["starting up", "BTN1 pressed briefly", "BTN1 held", "BTN1 pressed twice", "POT1 turned from low to high and back", "BTN1 pressed once more", "POT1 turned from low to high and back (again)", "quiet"]);
    expect(run.scenario.switches.BTN1![0]).toEqual([2_000_000, 1]);
    expect(run.scenario.pots.POT1!.at(-1)![1]).toBe(0);
  });
});

describe("findings: one known-bad program each", () => {
  it("S003 and S004: a button the program never reads, and nothing reacting to it", async () => {
    const c = await uno(LED_BTN, "never-read");
    expect(c.findings.map((f) => f.code).sort()).toEqual(["S003", "S004"]);
    expect(c.findings.find((f) => f.code === "S003")!.message).toMatch(/^LED1 stays on the whole run, while the test used BTN1/);
    expect(c.findings.find((f) => f.code === "S004")!.message).toMatch(/^BTN1 is never read while the test uses it \(BTN1 pressed briefly, BTN1 held, BTN1 pressed twice/);
  });

  it("S004 alone: the button is read once at the start only (the LED blinks, so something reacts)", async () => {
    expect(await unoCodes(LED_BTN, "read-once")).toEqual(["S004"]);
  });

  it("S004 for a knob read only before the sweep", async () => {
    expect(await unoCodes(LED_POT, "knob-once")).toEqual(["S004"]);
  });
});

describe("no findings for programs that work", () => {
  it("button lights the LED, read in a loop with a delay", async () => {
    expect(await unoCodes(LED_BTN, "press-on")).toEqual([]);
  });

  it("loop() with no delay at all, reading the button (normal on an Arduino): runs to the end, LED lit while held", async () => {
    const c = await uno(LED_BTN, "busy-loop");
    expect(c.findings).toEqual([]);
    expect(c.result.ended).toBe("time limit");
    const held = c.run.phases.find((p) => p.label === "BTN1 held")!;
    const lit = c.result.events.filter((e) => e.kind === "led" && e.a === "LED1" && Number(e.b) > 0).map((e) => e.t);
    expect(lit.some((t) => t >= held.from && t < held.from + 50_000)).toBe(true);
  });

  it("a knob sets an LED's brightness", async () => {
    expect(await unoCodes(LED_POT, "knob-brighter")).toEqual([]);
  });

  it("an LED that lights only for one sequence while another output reacts (a lock): no S003", async () => {
    expect(await unoCodes([{ kind: "led", pin: "D2" }, { kind: "led", pin: "D4" }, { kind: "button", pin: "D3" }], "lock")).toEqual([]);
  });
});
