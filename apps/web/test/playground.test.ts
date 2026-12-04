// 20.6c golden tests: placing parts and wires by hand in the Playground, and what the checks say
// (src/playground/playground.ts).
import { describe, expect, it } from "vitest";
import { isBlockedByPico, type Build } from "@breadpilot/circuit-core";
import { parseTargetKey, type Target } from "../src/scene/targets";
import { addPart, addWire, check, codeCheck, COURSE_PARTS, runBlocked, starterCode, EMPTY_BUILD, footprint, legByLeg, legsAt, nextRef, pinRoles, removePart, removeWire, type Result } from "../src/playground/playground";

const t = (k: string): Target => parseTargetKey(k)!;
const ok = (r: Result): Build => {
  if (!r.ok) throw new Error(r.message);
  return r.build;
};
const part = (b: Build, type: string, legs: Record<string, string>, props?: Record<string, string | number>) => ok(addPart(b, type, legs, props));
const wire = (b: Build, a: string, z: string) => ok(addWire(b, t(a), t(z)));
const codes = (b: Build) => check(b).findings.map((f) => f.issue.code);
// GP16 = pin 21, GND = pin 23 / 38, 3V3(OUT) = pin 36, GP4/GP5 (I2C0) = pins 6/7, GP26 (ADC0) = pin 31.

/** Lesson 1's circuit by hand: GP16 → resistor → LED → GND. */
function ledCircuit(): Build {
  let b = part(EMPTY_BUILD, "resistor", { a: "25j", b: "28j" }, { ohms: 330 });
  b = part(b, "led-5mm", { anode: "28i", cathode: "29i" });
  b = wire(b, "pin:21", "25h");
  return wire(b, "29h", "pin:23");
}

describe("the tray", () => {
  it("every course 1 part can be placed: two-leg parts leg by leg, the others by their template", () => {
    for (const type of COURSE_PARTS) expect(legByLeg(type) || footprint(type) !== null, type).toBe(true);
    expect(legByLeg("led-5mm")).toBe(true);
    expect(legByLeg("resistor")).toBe(true);
    expect(legByLeg("button-6mm")).toBe(false);
  });

  it("every one-click course part fits at row 30 on both halves, clear of the Pico", () => {
    for (const type of COURSE_PARTS.filter((p) => !legByLeg(p))) {
      for (const hole of ["30j", "30a"]) {
        const legs = legsAt(type, hole);
        expect(typeof legs, `${type} at ${hole}: ${String(legs)}`).toBe("object");
        expect(ok(addPart(EMPTY_BUILD, type, legs as Record<string, string>)).parts).toHaveLength(1);
      }
    }
  });
});

describe("placing a part with one click", () => {
  it("a knob keeps its spacing: the first leg in the clicked hole, mirrored on the left half", () => {
    expect(legsAt("potentiometer", "40j")).toEqual({ end1: "40j", wiper: "41j", end2: "42j" });
    expect(legsAt("potentiometer", "40a")).toEqual({ end1: "40a", wiper: "41a", end2: "42a" });
    expect(legsAt("potentiometer", "40g")).toEqual({ end1: "40g", wiper: "41g", end2: "42g" });
  });

  it("a button always sits across the middle gap, on the clicked row", () => {
    expect(legsAt("button-6mm", "30j")).toEqual({ "1a": "30e", "1b": "30f", "2a": "32e", "2b": "32f" });
  });

  it("a display's pins start at the clicked hole (its template's offset taken away)", () => {
    expect(legsAt("oled-sh1106-i2c", "40f")).toEqual({ vcc: "40f", gnd: "41f", scl: "42f", sda: "43f" });
  });

  it("refuses a part that would go off the board", () => {
    expect(legsAt("potentiometer", "62j")).toMatch(/bottom of the board/);
  });

  it("refuses a hole that is taken or under the Pico, with the resolver's words", () => {
    const b = part(EMPTY_BUILD, "potentiometer", legsAt("potentiometer", "40j") as Record<string, string>);
    const again = addPart(b, "potentiometer", legsAt("potentiometer", "41j") as Record<string, string>);
    expect(again.ok).toBe(false);
    expect(again.ok ? "" : again.message).toMatch(/already holds POT1/);
    expect(isBlockedByPico({ row: 5, col: "e" })).toBe(true);
    const under = addPart(EMPTY_BUILD, "led-5mm", { anode: "5e", cathode: "6e" });
    expect(under.ok ? "" : under.message).toMatch(/under the Pico/);
  });

  it("names parts in order and reuses a freed name", () => {
    let b = part(EMPTY_BUILD, "led-5mm", { anode: "30j", cathode: "31j" });
    b = part(b, "led-5mm", { anode: "35j", cathode: "36j" });
    expect(b.parts.map((p) => p.ref)).toEqual(["LED1", "LED2"]);
    b = ok(removePart(b, "LED1"));
    expect(nextRef(b, "led-5mm")).toBe("LED1");
  });
});

describe("wires by two clicks", () => {
  it("colours a wire by what it carries", () => {
    const b = ledCircuit();
    expect(b.wires.map((w) => w.color)).toEqual(["yellow", "black"]);
    expect(wire(b, "pin:36", "RR+:30").wires.at(-1)!.color).toBe("red");
  });

  it("refuses a wire with both ends in one place, or into a taken hole", () => {
    const b = ledCircuit();
    expect(addWire(b, t("30j"), t("30j")).ok).toBe(false);
    const taken = addWire(b, t("28i"), t("40j"));
    expect(taken.ok ? "" : taken.message).toMatch(/already holds LED1/);
  });

  it("a Pico pin takes two wires, the third is refused", () => {
    let b = wire(EMPTY_BUILD, "pin:21", "40j");
    b = wire(b, "pin:21", "41j");
    expect(addWire(b, t("pin:21"), t("42j")).ok).toBe(false);
  });

  it("removes a wire by its index", () => {
    const b = ok(removeWire(ledCircuit(), 0));
    expect(b.wires).toHaveLength(1);
    expect(removeWire(b, 5).ok).toBe(false);
  });
});

describe("the pins' roles without code", () => {
  it("an LED's path is an output, a button an input with pull-up, a wiper an ADC input, a display I2C", () => {
    let b = ledCircuit();
    b = part(b, "button-6mm", legsAt("button-6mm", "40j") as Record<string, string>);
    b = wire(b, "pin:22", "40g"); // GP17 to the button's right leg
    b = wire(b, "40d", "RL-:40");
    b = part(b, "potentiometer", legsAt("potentiometer", "48j") as Record<string, string>);
    b = wire(b, "pin:31", "49i"); // GP26 to the wiper
    b = part(b, "oled-sh1106-i2c", legsAt("oled-sh1106-i2c", "53j") as Record<string, string>);
    b = wire(b, "pin:6", "56i"); // GP4 to SDA
    b = wire(b, "pin:7", "55i"); // GP5 to SCL
    const roles = Object.fromEntries(pinRoles(b).map((r) => [r.gpio, r.mode]));
    expect(roles).toEqual({ GP16: "out", GP17: "in_pullup", GP26: "adc", GP4: "i2c0_sda", GP5: "i2c0_scl" });
  });
});

describe("what the checks say (golden)", () => {
  it("an empty board says nothing; Lesson 1's circuit built by hand passes", () => {
    expect(check(EMPTY_BUILD).findings).toEqual([]);
    expect(check(ledCircuit()).errors).toBe(0);
  });

  it("an LED straight from a pin: no resistor (E004), taught in Lesson 1", () => {
    let b = part(EMPTY_BUILD, "led-5mm", { anode: "30j", cathode: "31j" });
    b = wire(b, "pin:21", "30h");
    b = wire(b, "31h", "pin:23");
    const f = check(b).findings.find((x) => x.issue.code === "E004");
    expect(f?.lesson).toBe("01-led");
    expect(f?.issue.severity).toBe("error");
  });

  it("an LED in backwards: it won't light (W009)", () => {
    let b = part(EMPTY_BUILD, "resistor", { a: "25j", b: "28j" });
    b = part(b, "led-5mm", { anode: "29i", cathode: "28i" });
    b = wire(b, "pin:21", "25h");
    b = wire(b, "29h", "pin:23");
    expect(codes(b)).toContain("W009");
  });

  it("a pin wired straight to GND is a short for an output (E003)", () => {
    expect(codes(wire(wire(EMPTY_BUILD, "pin:21", "40j"), "40i", "pin:23"))).toContain("E003");
  });

  it("a knob's wiper on a pin with no ADC (E008), taught in Lesson 4", () => {
    let b = part(EMPTY_BUILD, "potentiometer", legsAt("potentiometer", "40j") as Record<string, string>);
    b = wire(b, "pin:21", "41i");
    const f = check(b).findings.find((x) => x.issue.code === "E008");
    expect(f?.lesson).toBe("04-knob");
  });

  it("a part with no wires is told it isn't connected (W008)", () => {
    expect(codes(part(EMPTY_BUILD, "passive-buzzer", legsAt("passive-buzzer", "40j") as Record<string, string>))).toContain("W008");
  });
});

describe("which lesson explains a finding", () => {
  it("a part that isn't connected points to the lesson that brings in that part", () => {
    const knob = check(part(EMPTY_BUILD, "potentiometer", legsAt("potentiometer", "40j") as Record<string, string>)).findings;
    expect(knob.find((f) => f.issue.code === "W008")?.lesson).toBe("04-knob");
    const led = check(part(EMPTY_BUILD, "led-5mm", { anode: "30j", cathode: "31j" })).findings;
    expect(led.find((f) => f.issue.code === "W008")?.lesson).toBe("01-led");
  });
});

describe("code in the Playground (20.6d)", () => {
  it("the starter program sets up each wired pin for its role and passes the check", () => {
    const code = starterCode(ledCircuit());
    expect(code).toContain("gp16 = Pin(16, Pin.OUT)");
    expect(code).toContain("from machine import Pin");
    expect(codeCheck(code, ledCircuit()).ok).toBe(true);
  });

  it("a wired pin the program doesn't use yet is only a warning", () => {
    const r = codeCheck("import time\nwhile True:\n    time.sleep(1)\n", ledCircuit());
    expect(r.ok).toBe(true);
    expect(r.issues.find((i) => i.code === "C006")?.severity).toBe("warning");
  });

  it("nothing unsafe runs: an empty board, an unsafe circuit, code with errors", () => {
    const blink = "from machine import Pin\nimport time\nled = Pin(16, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(0.5)\n";
    expect(runBlocked(EMPTY_BUILD, blink)).toMatch(/Put some parts/);
    let unsafe = part(EMPTY_BUILD, "led-5mm", { anode: "30j", cathode: "31j" });
    unsafe = wire(wire(unsafe, "pin:21", "30h"), "31h", "pin:23");
    expect(runBlocked(unsafe, blink)).toMatch(/isn't safe/);
    expect(runBlocked(ledCircuit(), "led = Pin(17, Pin.OUT)\n")).toMatch(/code/);
    expect(runBlocked(ledCircuit(), blink)).toBeNull();
  });
});
