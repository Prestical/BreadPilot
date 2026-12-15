// M18 18.7c: the circuit link, on the Arduino Uno R3 (M22 U6). What a pin reads, what the ADC measures and what
// LEDs do come from circuit-core's netlist of the build: tested on the layout engine's blocks for every
// part checked for the Uno, and on circuits wired by hand differently (the Playground reuses this).

import { layoutProject, parseConnections, UNO_R3, type Build, type GpioMode, type Part } from "@breadpilot/circuit-core";
import { describe, expect, it } from "vitest";
import { electricalModel } from "../src/circuit";
import { runUnoProgram } from "../src/index";
import { devices, readAdc, readPin, solveCircuit, type PinState } from "../src/solver.mjs";
import { unoProgram } from "./unoPrograms";

type State = { switches?: Record<string, number>; pots?: Record<string, number>; sensors?: Record<string, number> };
const look = (build: Build, state: State, pins: Record<number, PinState>) => {
  const m = electricalModel(build);
  const s = solveCircuit(m, { switches: state.switches ?? {}, pots: state.pots ?? {}, sensors: state.sensors ?? {} }, pins);
  return { m, s, pin: (g: number, pull = pins[g]?.pull ?? 0) => readPin(m, s, g, pull), adc: (ch: number) => readAdc(m, s, ch).volts, dev: () => devices(m, s, pins) };
};
const engine = (kinds: string[]) => layoutProject(kinds.map((kind) => ({ kind })), UNO_R3).build;
const S = Object.fromEntries(UNO_R3.pins.map((p) => [p.name, p.phys]));
const at = (name: string) => `#${S[name]}(${name})`;
const mk = (parts: Part[], dsl: string, gpioModes: Record<string, GpioMode> = {}): Build => ({ boardId: UNO_R3.id, parts, wires: parseConnections(dsl, UNO_R3).wires, gpioModes });
const button = (ref: string, row: number): Part => ({ ref, type: "button-6mm", legs: { "1a": `${row}e`, "1b": `${row}f`, "2a": `${row + 2}e`, "2b": `${row + 2}f` } });
const resistor = (ref: string, a: string, b: string, ohms: number): Part => ({ ref, type: "resistor", legs: { a, b }, props: { ohms } });
// The Uno's pins by Arduino number: D2 = 2, D3 = 3; A0 is ADC channel 0.
const D2 = 2;
const D3 = 3;

describe("engine blocks: inputs read what the wiring gives", () => {
  it("button to GND with the internal pull-up: 1 released, 0 pressed", () => {
    const b = engine(["button"]);
    const pins = { [D2]: { mode: "in" as const, pull: 1 } };
    expect(look(b, {}, pins).pin(D2).level).toBe(1);
    expect(look(b, { switches: { BTN1: 1 } }, pins).pin(D2).level).toBe(0);
  });

  it("knob: the ADC reads position × 5 V", () => {
    const b = engine(["pot"]);
    expect(look(b, { pots: { POT1: 0 } }, {}).adc(0)).toBeCloseTo(0, 3);
    expect(look(b, { pots: { POT1: 0.5 } }, {}).adc(0)).toBeCloseTo(2.5, 3);
    expect(look(b, { pots: { POT1: 1 } }, {}).adc(0)).toBeCloseTo(5, 3);
  });
});

describe("engine blocks: outputs a person would see", () => {
  it("LED: (5 V − Vf) ÷ R when its pin is HIGH, 0 when LOW, scaled by PWM duty; blue gets its 150 Ω", () => {
    const b = layoutProject([{ kind: "led" }, { kind: "led", props: { color: "blue" } }], UNO_R3).build;
    expect(look(b, {}, { [D2]: { mode: "out", level: 1 }, [D3]: { mode: "out", level: 0 } }).dev().leds).toEqual({ LED1: 13.64, LED2: 0 });
    expect(look(b, {}, { [D2]: { mode: "pwm", duty: 16384, freq: 490 }, [D3]: { mode: "out", level: 1 } }).dev().leds).toEqual({ LED1: 3.41, LED2: 13.33 });
  });
});

describe("hand-wired circuits (the Playground's case): the same link reads other wirings", () => {
  it("button to 5V with an external 10 kΩ pull-down and no internal pull", () => {
    const b = mk([button("B1", 30), resistor("R1", "40h", "43h", 10000)], `${at("D2")} -> #30j(B1.1b)\n#32j(B1.2b) -> ${at("5V")}\n#30i -> #40j(R1.a)\n#43j(R1.b) -> #29(GND)`, { D2: "in" });
    const pins = { [D2]: { mode: "in" as const, pull: 0 } };
    expect([look(b, {}, pins).pin(D2), look(b, { switches: { B1: 1 } }, pins).pin(D2)].map((r) => [r.level, r.floating])).toEqual([[0, false], [1, false]]);
  });

  it("button to 5V asking for the internal pull-down the ATmega328P doesn't have: floating while released (E020)", () => {
    const b = mk([button("B1", 30)], `${at("D2")} -> #30j(B1.1b)\n#32j(B1.2b) -> ${at("5V")}`, { D2: "in_pulldown" });
    const pins = { [D2]: { mode: "in" as const, pull: 2 } };
    expect(look(b, {}, pins).pin(D2)).toMatchObject({ floating: true });
    expect(look(b, { switches: { B1: 1 } }, pins).pin(D2)).toMatchObject({ level: 1, floating: false });
  });

  it("LED that sinks current (5V → resistor → LED → pin): lit while the pin is LOW", () => {
    const b = mk([resistor("R1", "30h", "33h", 220), { ref: "L1", type: "led-5mm", legs: { anode: "33g", cathode: "34g" } }], `${at("5V")} -> #30j(R1.a)\n#34j(L1.cathode) -> ${at("D2")}`, { D2: "out" });
    expect(look(b, {}, { [D2]: { mode: "out", level: 0 } }).dev().leds).toEqual({ L1: 13.64 });
    expect(look(b, {}, { [D2]: { mode: "out", level: 1 } }).dev().leds).toEqual({ L1: 0 });
  });

  it("a knob with its ends swapped reads the other way round", () => {
    const b = mk([{ ref: "P1", type: "potentiometer", legs: { end1: "30h", wiper: "31h", end2: "32h" } }], `#29(GND) -> #30j(P1.end1)\n${at("A0")} -> #31j(P1.wiper)\n#32j(P1.end2) -> ${at("5V")}`, { A0: "adc" });
    expect(look(b, { pots: { P1: 0.25 } }, {}).adc(0)).toBeCloseTo(5 * 0.75, 3);
  });

  it("an input wired to nothing else and without a pull is floating (said, read as 0)", () => {
    const b = mk([button("B1", 30)], `${at("D3")} -> #30j(B1.1b)`, { D3: "in" });
    expect(look(b, {}, { [D3]: { mode: "in", pull: 0 } }).pin(D3)).toMatchObject({ level: 0, floating: true });
  });
});

describe("in a run: the program reads the circuit and its LEDs are recorded", () => {
  it("button on D3 lights the LED on D2 while the scenario holds it pressed", async () => {
    const circuit = layoutProject([{ kind: "led", pin: "D2" }, { kind: "button", pin: "D3" }], UNO_R3).build;
    const r = await runUnoProgram({ hex: unoProgram("press-on").hex, circuit, scenario: { switches: { BTN1: [[1_000_000, 1], [2_000_000, 0]] } }, virtualSeconds: 3 });
    expect(r.ended).toBe("time limit");
    const led = r.events.filter((e) => e.kind === "led" && e.a === "LED1").map((e) => [Math.round(e.t / 50_000) * 50, e.b]);
    expect(led).toEqual([[0, 0], [1000, 13.64], [2000, 0]]);
  });

  it("an LED in series with a button lights only while it is pressed, with the program doing nothing", async () => {
    const b = mk([button("B1", 40), resistor("R1", "30h", "33h", 220), { ref: "L1", type: "led-5mm", legs: { anode: "33g", cathode: "34g" } }], `${at("D2")} -> #40j(B1.1b)\n#42j(B1.2b) -> #30j(R1.a)\n#34j(L1.cathode) -> #29(GND)`, { D2: "out" });
    const r = await runUnoProgram({ hex: unoProgram("series").hex, circuit: b, scenario: { switches: { B1: [[500_000, 1], [700_000, 0]] } }, virtualSeconds: 1 });
    expect(r.events.filter((e) => e.kind === "led" && e.a === "L1").map((e) => [Math.round(e.t / 1000), e.b])).toEqual([[0, 0], [500, 13.64], [700, 0]]);
  });

  it("a floating input is recorded once in the trace", async () => {
    const b = mk([button("B1", 30)], `${at("D3")} -> #30j(B1.1b)`, { D3: "in" });
    const r = await runUnoProgram({ hex: unoProgram("floating").hex, circuit: b, virtualSeconds: 1 });
    expect(r.events.filter((e) => e.kind === "floating").map((e) => [e.a, e.b])).toEqual([[D3, "D3"]]);
  });
});
