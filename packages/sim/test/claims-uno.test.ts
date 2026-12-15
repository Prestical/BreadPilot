// M18 18.7g: behaviour claims, checked by the simulator (S006), on the Arduino Uno R3 (M22 U6). Golden programs:
// the inverted button (valid code, right pins, wrong behaviour) must fail its claim; programs that do
// what they claim, including ones a strict reading could flag (a toggle, an LED that blinks), must pass.
// The programs are compiled fixtures (test/fixtures/avr/sim, scripts/sim-fixtures.ts).

import { layoutProject, UNO_R3, type BlockRequest } from "@breadpilot/circuit-core";
import { describe, expect, it } from "vitest";
import { electricalModel } from "../src/circuit";
import { checkUnoBehaviour, claimWords, testRun, type Claim } from "../src/index";
import { unoProgram } from "./unoPrograms";

const uno = (kinds: BlockRequest[], program: string, claims: Claim[]) => checkUnoBehaviour({ ...unoProgram(program), circuit: layoutProject(kinds, UNO_R3).build, claims });
const LED_BTN: BlockRequest[] = [{ kind: "led", pin: "D2" }, { kind: "button", pin: "D3" }];
const LED_POT: BlockRequest[] = [{ kind: "led", pin: "D9" }, { kind: "pot", pin: "A0" }];
const PRESS_ON: Claim = { when: "BTN1 pressed", then: "LED1 on" };
const s006 = <F extends { code: string }>(c: { findings: F[] }) => c.findings.filter((f) => f.code === "S006");

describe("the words for a circuit", () => {
  it("come from its parts only", () => {
    const w = claimWords(layoutProject([{ kind: "led" }, { kind: "button" }, { kind: "pot" }], UNO_R3).build);
    // "running" (the whole run) is read by the claim checker but not offered in the AI's word list (claimWords).
    expect(w.when).toEqual(["BTN1 pressed", "POT1 turned up", "POT1 turned down"]);
    expect(w.then).toEqual(expect.arrayContaining(["LED1 on", "LED1 off", "LED1 blinks", "LED1 brighter", "LED1 dimmer"]));
    expect(w.then.some((x) => x.startsWith("BTN1") || x.startsWith("POT1"))).toBe(false);
    expect(w.values["BTN1 pressed"]).toBeUndefined();
  });
});

describe("claims that hold", () => {
  it("LED on while the button is held", async () => {
    const c = await uno(LED_BTN, "press-on", [PRESS_ON]);
    expect(c.findings).toEqual([]);
    expect(c.claims).toEqual([{ ...PRESS_ON, held: true }]);
  });

  it("a toggle on each press: 'LED1 on' holds (on during some presses, off during others)", async () => {
    const c = await uno(LED_BTN, "toggle", [PRESS_ON]);
    expect(s006(c)).toEqual([]);
    expect(c.claims[0]!.held).toBe(true);
  });

  it("an LED that is on and goes off while the button is held: 'LED1 off' holds", async () => {
    const c = await uno(LED_BTN, "inverted", [{ when: "when BTN1 is pressed.", then: "LED1 turns off" }]);
    expect(c.claims[0]!.held).toBe(true);
  });

  it("the LED blinks while the button is held", async () => {
    const c = await uno(LED_BTN, "blink-held", [{ when: "BTN1 pressed", then: "LED1 blinks" }]);
    expect(c.claims[0]!.held).toBe(true);
  });

  it("a knob turned up makes the LED brighter, turned down dimmer", async () => {
    const c = await uno(LED_POT, "knob-brighter", [{ when: "POT1 turned up", then: "LED1 brighter" }, { when: "POT1 turned down", then: "LED1 dimmer" }]);
    expect(c.findings).toEqual([]);
    expect(c.claims.map((x) => x.held)).toEqual([true, true]);
  });
});

describe("S006: claims that don't hold", () => {
  it("the inverted button: valid code, right pins, the LED is lit when the button is NOT pressed", async () => {
    const c = await uno(LED_BTN, "inverted", [PRESS_ON]);
    expect(c.findings.map((f) => f.code)).toEqual(["S006"]);
    expect(c.findings[0]).toMatchObject({ severity: "error", ref: "LED1" });
    expect(c.findings[0]!.message).toMatch(/says "when BTN1 pressed, LED1 on", but in the simulator LED1 was on [0-9]% of the time while BTN1 pressed .* and (9\d|100)% of the rest of the run/);
    expect(c.claims[0]!.held).toBe(false);
  });

  it("a knob that dims the LED when the claim says brighter", async () => {
    const c = await uno(LED_POT, "knob-dimmer", [{ when: "POT1 turned up", then: "LED1 brighter" }]);
    const m = s006(c).map((f) => /LED1 went from (\d+\.\d) mA to (\d+\.\d) mA while POT1 turned up/.exec(f.message));
    expect(m).toHaveLength(1);
    expect(Number(m[0]![1])).toBeGreaterThan(Number(m[0]![2]));
  });

  it("'blinks' for an LED that just stays on while pressed", async () => {
    const c = await uno(LED_BTN, "press-on", [{ when: "BTN1 pressed", then: "LED1 blinks" }]);
    expect(s006(c).map((f) => f.message)).toEqual([expect.stringMatching(/LED1 changed at most 1 time while BTN1 pressed/)]);
  });
});

describe("claims that can't be checked are said so, never passed or failed", () => {
  it("words that aren't this circuit's", async () => {
    const c = await uno(LED_BTN, "press-on", [{ when: "the user claps", then: "LED1 on" }, { when: "BTN1 pressed", then: "LED2 on" }]);
    expect(c.findings).toEqual([]);
    expect(c.claims.map((x) => x.held)).toEqual([null, null]);
    expect(c.notes).toEqual([`Claim "when the user claps, LED1 on" can't be checked: "the user claps" isn't one of the words for this circuit.`, `Claim "when BTN1 pressed, LED2 on" can't be checked: "LED2 on" isn't one of the words for this circuit.`]);
  });
});

describe("random() on the Uno", () => {
  it("the same program gives the same run (random() without randomSeed() repeats its sequence, as on the board)", async () => {
    const a = await uno(LED_BTN, "dice", []);
    const b = await uno(LED_BTN, "dice", []);
    expect(a.result.events.filter((e) => e.kind === "led")).toEqual(b.result.events.filter((e) => e.kind === "led"));
  });
});

describe("a state a switch toggles is tried both ways (25/11/2026: the night light example)", () => {
  // A button toggles the light; the knob sets its brightness only while it is on. The test presses
  // the button 4 times (off again), so without a second round the knob was turned with the light off:
  // a false S006 for "brighter" and a false S004 "POT1 never read".
  const KINDS: BlockRequest[] = [{ kind: "led", pin: "D9" }, { kind: "button", pin: "D2" }, { kind: "pot", pin: "A0" }];

  it("the test run presses the button once more, then turns the knob again", () => {
    const run = testRun(electricalModel(layoutProject(KINDS, UNO_R3).build));
    expect(run.phases.map((p) => p.label)).toEqual(["starting up", "BTN1 pressed briefly", "BTN1 held", "BTN1 pressed twice", "POT1 turned from low to high and back", "BTN1 pressed once more", "POT1 turned from low to high and back (again)", "quiet"]);
  });

  it("the night light: its knob claims hold, and no finding", async () => {
    const c = await uno(KINDS, "night-light", [{ when: "BTN1 pressed", then: "LED1 on" }, { when: "POT1 turned up", then: "LED1 brighter" }, { when: "POT1 turned down", then: "LED1 dimmer" }]);
    expect(c.findings).toEqual([]);
    expect(c.claims.map((x) => x.held)).toEqual([true, true, true]);
  });
});

describe("timing and order claims (stretch lengths, tolerance max(10 %, 20 ms), the order of outputs)", () => {
  const ONE: BlockRequest[] = [{ kind: "led", pin: "D2" }];
  const THREE: BlockRequest[] = [{ kind: "led", pin: "D2" }, { kind: "led", pin: "D3" }, { kind: "led", pin: "D4" }];
  const run = (p: string) => [{ when: "running", then: p }];

  it("'on for 1 s' holds for a 1 s blink and fails for 0,5 s, with the length in words", async () => {
    const ok = await uno(ONE, "blink-1000", [...run("LED1 on for 1 s"), ...run("LED1 off for 1 s"), ...run("LED1 stays on for 1000 ms"), ...run("LED1 blinks every 2 s")]);
    expect(ok.findings).toEqual([]);
    expect(ok.claims.map((x) => x.held)).toEqual([true, true, true, true]);
    const bad = await uno(ONE, "blink-1000", [...run("LED1 on for 0,5 s"), ...run("LED1 off for 0.5 s"), ...run("LED1 blinks every 1 s")]);
    expect(bad.claims.map((x) => x.held)).toEqual([false, false, false]);
    expect(s006(bad).map((f) => /in the simulator (.*)\. Either/.exec(f.message)![1])).toEqual(["LED1 stayed on for 1 s, not 0.5 s while running", "LED1 stayed off for 1 s, not 0.5 s while running", "LED1 blinked every 2 s, not 1 s while running"]);
  });

  it("'on for 0.5 s' is the reverse", async () => {
    const ok = await uno(ONE, "blink-500", [...run("LED1 on for 0.5 s"), ...run("LED1 off for 500 ms"), ...run("LED1 blinks every 1 s")]);
    expect(ok.claims.map((x) => x.held)).toEqual([true, true, true]);
    const bad = await uno(ONE, "blink-500", run("LED1 on for 1 s"));
    expect(s006(bad)[0]!.message).toContain("LED1 stayed on for 0.5 s, not 1 s while running");
  });

  it("a 20 ms tolerance and a 10 % one: 0.45 s fails, 0.52 s passes", async () => {
    const c = await uno(ONE, "blink-500", [...run("LED1 on for 0.52 s"), ...run("LED1 on for 0.45 s")]);
    expect(c.claims.map((x) => x.held)).toEqual([true, false]);
  });

  it("an LED that never goes off has no complete stretch: said, not passed", async () => {
    const c = await uno(ONE, "press-on", run("LED1 on for 1 s"));
    expect(c.claims[0]!.held).toBe(false);
  });

  it("order: two LEDs swapping (0.4 s and 0.6 s)", async () => {
    const two: BlockRequest[] = [{ kind: "led", pin: "D2" }, { kind: "led", pin: "D3" }];
    const c = await uno(two, "pair-swap", [...run("LED1 then LED2"), ...run("LED2 then LED1"), ...run("LED1 then LED2 then LED1"), ...run("LED2 then LED2")]);
    expect(c.claims.map((x) => x.held)).toEqual([true, true, true, false]);
    expect(s006(c)[0]!.message).toContain("after LED2 went off, LED1 came on, not LED2 while running");
  });

  it("order: a 3-LED cycle has no step back, an up-and-back one does", async () => {
    const back = "LED1 then LED2 then LED3 then LED2";
    const cycle = await uno(THREE, "cycle-3", [...run("LED1 then LED2 then LED3"), ...run("LED1 then LED2 then LED3 then LED1"), ...run(back), ...run("LED1 then LED3")]);
    expect(cycle.claims.map((x) => x.held)).toEqual([true, true, false, false]);
    expect(s006(cycle)[0]!.message).toContain("after LED3 went off, LED1 came on, not LED2 while running");
    expect(s006(cycle)[1]!.message).toContain("after LED1 went off, LED2 came on, not LED3");
    const upBack = await uno(THREE, "cycle-back", [...run(back), ...run("LED1 then LED2 then LED3 then LED2 then LED1"), ...run("LED1 then LED2 then LED3")]);
    expect(upBack.claims.map((x) => x.held)).toEqual([true, true, true]);
    expect(upBack.findings).toEqual([]);
  });

  it("an Uno run lasts at least 20 s, so a 4.5 s cycle is seen several times", async () => {
    const c = await uno(THREE, "cycle-3", []);
    expect(c.run.seconds).toBeGreaterThanOrEqual(20);
    expect(c.result.virtualMs).toBeGreaterThanOrEqual(19_000);
  });


});
