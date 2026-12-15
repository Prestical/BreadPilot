// M22 U6: Uno programs run on their circuits give the events the program and the circuit say; expectations come from the program's own steps and the solver, never from the emulator's output.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layoutProject, UNO_R3, type Build } from "@breadpilot/circuit-core";
import { electricalModel, ledFullMa, runUnoProgram, type SimResult } from "../src";
import { devices, solveCircuit } from "../src/solver.mjs";
import { UNO_PROGRAMS, unoProgram } from "./unoPrograms";

const avr = (name: string) => readFileSync(new URL(`./fixtures/avr/${name}`, import.meta.url), "utf8");
const arduino = (name: string) => readFileSync(new URL(`../../arduino/test/fixtures/${name}`, import.meta.url), "utf8");

/** A value's last event at or before t (µs), per kind and ref. */
function valueAt(r: SimResult, kind: string, ref: string, t: number): number | undefined {
  let v: number | undefined;
  for (const e of r.events) if (e.kind === kind && e.a === ref && e.t <= t) v = Number(e.b);
  return v;
}

const pin = (name: string) => UNO_R3.pins.find((p) => p.name === name)!.phys;

/** A button on D7 to GND (internal pull-up), a 10 kΩ knob between 5V and GND with its wiper on A0, and an LED with 220 Ω on D9, wired by hand (no layout). */
const INPUTS_CIRCUIT: Build = {
  boardId: "arduino-uno-r3",
  parts: [
    { ref: "BTN1", type: "button-6mm", legs: { "1a": "10e", "1b": "10f", "2a": "12e", "2b": "12f" }, props: {} },
    { ref: "POT1", type: "potentiometer", legs: { end1: "20h", wiper: "21h", end2: "22h" }, props: {} },
    { ref: "R1", type: "resistor", legs: { a: "30h", b: "33h" }, props: { ohms: 220 } },
    { ref: "LED1", type: "led-5mm", legs: { anode: "33g", cathode: "34g" }, props: { color: "red" } },
  ],
  wires: [
    { from: { kind: "pico", phys: pin("D7"), label: "D7" }, to: { kind: "hole", row: 10, col: "j" }, color: "yellow" },
    { from: { kind: "hole", row: 12, col: "j" }, to: { kind: "rail", rail: "RR-", row: 12 }, color: "black" },
    { from: { kind: "pico", phys: pin("5V"), label: "5V" }, to: { kind: "rail", rail: "RR+", row: 45 }, color: "red" },
    { from: { kind: "rail", rail: "RR+", row: 20 }, to: { kind: "hole", row: 20, col: "j" }, color: "red" },
    { from: { kind: "pico", phys: pin("A0"), label: "A0" }, to: { kind: "hole", row: 21, col: "j" }, color: "green" },
    { from: { kind: "hole", row: 22, col: "j" }, to: { kind: "rail", rail: "RR-", row: 22 }, color: "black" },
    { from: { kind: "pico", phys: pin("D9"), label: "D9" }, to: { kind: "hole", row: 30, col: "j" }, color: "blue" },
    { from: { kind: "hole", row: 34, col: "j" }, to: { kind: "rail", rail: "RR-", row: 34 }, color: "black" },
    { from: { kind: "pico", phys: 29, label: "GND" }, to: { kind: "rail", rail: "RR-", row: 40 }, color: "black" },
  ],
  gpioModes: {},
};

describe("Uno programs on their circuits", () => {
  it.each([0, 1, 2, 3, 4, 5])("seeded random sequence %i: every LED shows what the program's steps and the solved circuit say, over two loops", async (k) => {
    const { build, steps } = JSON.parse(avr(`sequence-${k}.json`)) as { build: Build; steps: { pin: number; level: number; ms: number }[] };
    const loopMs = steps.reduce((s, x) => s + x.ms, 0);
    const r = await runUnoProgram({ hex: avr(`sequence-${k}.hex`), circuit: build, virtualSeconds: (2 * loopMs) / 1000 + 0.05 });
    expect(r.ended).toBe("time limit");
    const model = electricalModel(build);
    const levels: Record<number, number> = Object.fromEntries(steps.map((s) => [s.pin, 0]));
    let t = 0;
    for (let loop = 0; loop < 2; loop++) {
      for (const s of steps) {
        levels[s.pin] = s.level;
        const pins = Object.fromEntries(Object.entries(levels).map(([g, level]) => [g, { mode: "out" as const, level }]));
        const want = devices(model, solveCircuit(model, { switches: {}, pots: {}, sensors: {} }, pins), pins).leds;
        const mid = (t + s.ms / 2) * 1000;
        for (const [ref, ma] of Object.entries(want)) expect([`${ref} at ${mid / 1000} ms`, valueAt(r, "led", ref, mid)]).toEqual([`${ref} at ${mid / 1000} ms`, ma]);
        t += s.ms;
      }
    }
  }, 30_000);

  it("button, knob and PWM LED: brightness follows the knob, the button turns it off, Serial prints the reading", async () => {
    const r = await runUnoProgram({
      hex: arduino("button-knob.hex"),
      circuit: INPUTS_CIRCUIT,
      scenario: { switches: { BTN1: [[0, 0], [1_000_000, 1], [2_000_000, 0]] }, pots: { POT1: [[0, 0.25], [2_500_000, 0.75]] } },
      virtualSeconds: 3.5,
    });
    const full = ledFullMa(electricalModel(INPUTS_CIRCUIT)).LED1!;
    // The knob's wiper at 25 % of 5 V reads floor(0.25 × 1024) = 256; map() gives 63 of 255 on D9 (timer 1, phase-correct PWM).
    expect(valueAt(r, "led", "LED1", 800_000)).toBeCloseTo((full * 63) / 255, 1);
    expect(valueAt(r, "led", "LED1", 1_500_000)).toBe(0);
    expect(valueAt(r, "led", "LED1", 3_200_000)).toBeCloseTo((full * 191) / 255, 1);
    const pwm = r.events.filter((e) => e.kind === "pwm" && e.a === 9 && Number(e.c) > 0);
    expect(Number(pwm[0]!.b)).toBeGreaterThan(480);
    expect(Number(pwm[0]!.b)).toBeLessThan(500);
    const before = r.prints.slice(2, 10).map(Number);
    const after = r.prints.slice(-5).map(Number);
    for (const v of before) expect(Math.abs(v - 256)).toBeLessThanOrEqual(1);
    for (const v of after) expect(Math.abs(v - 768)).toBeLessThanOrEqual(1);
    // What it read, for the findings ("an input is never read").
    expect(r.reads["pin:7"]?.length).toBeGreaterThan(20);
    expect(r.reads["adc:0"]?.length).toBeGreaterThan(20);
  }, 30_000);

  it("the board's own L LED follows D13 with no circuit at all", async () => {
    const r = await runUnoProgram({ hex: avr("blink.hex"), virtualSeconds: 3.2 });
    const board = r.events.filter((e) => e.kind === "led" && e.a === "BOARD_LED").map((e) => [Math.round(e.t / 100_000) / 10, e.b]);
    expect(board).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [2, 1],
      [3, 0],
    ]);
  }, 30_000);

  it("the pin walk on a board with nothing wired: each pin reports mode and level events the findings read", async () => {
    const r = await runUnoProgram({ hex: avr("pinwalk.hex"), virtualSeconds: 0.25 });
    for (const gpio of [2, 13, 14, 19]) {
      expect(r.events.some((e) => e.kind === "mode" && e.a === gpio && e.b === 1)).toBe(true);
      expect(r.events.some((e) => e.kind === "out" && e.a === gpio && e.b === 1)).toBe(true);
    }
  }, 30_000);
});

describe("the simulator tests' compiled programs", () => {
  it("every .ino in test/fixtures/avr/sim has its .hex, written from that exact source", () => {
    const files = readdirSync(new URL("./fixtures/avr/sim/", import.meta.url));
    const names = files.filter((f) => f.endsWith(".ino")).map((f) => f.slice(0, -4)).sort();
    expect([...UNO_PROGRAMS].sort()).toEqual(names);
    for (const name of names) expect(unoProgram(name).hex, name).toMatch(/^:/);
  });
});

describe("which pins a read reads", () => {
  it("digitalRead(2) on an output doesn't count as reading the button on D3 of the same port (only the bit it tests)", async () => {
    const circuit = layoutProject([{ kind: "led", pin: "D2" }, { kind: "button", pin: "D3" }], UNO_R3).build;
    const r = await runUnoProgram({ hex: unoProgram("read-once").hex, circuit, virtualSeconds: 2 });
    expect(r.reads["pin:3"]).toEqual([0]); // read once, at the start (reads are kept per 100 ms slice)
    const both = await runUnoProgram({ hex: unoProgram("press-on").hex, circuit, virtualSeconds: 2 });
    expect(both.reads["pin:3"]!.length).toBeGreaterThan(10);
  });
});
