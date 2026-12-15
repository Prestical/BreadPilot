// The simulator's circuit model on the Arduino Uno R3 (M22 U6): outputs at 5 V, the ATmega328P's input levels.
import { describe, expect, it } from "vitest";
import { layoutProject, UNO_R3 } from "@breadpilot/circuit-core";
import { electricalModel } from "../src/circuit";
import { ledFullMa } from "../src/preview";
import { readPin, solveCircuit } from "../src/solver.mjs";

describe("simulator on the Uno", () => {
  const leds = (colors: string[]) => layoutProject(colors.map((color) => ({ kind: "led", props: { color } })), UNO_R3).build;

  it("drives HIGH at 5 V: an LED's current is (5 V − Vf) ÷ R", () => {
    const model = electricalModel(leds(["red", "blue"]));
    expect(model.high).toBe(5);
    const ma = ledFullMa(model);
    expect(ma.LED1).toBeCloseTo((5 - 2.0) / 220 * 1000, 0); // ≈ 13.6 mA on 220 Ω
    expect(ma.LED2).toBeCloseTo((5 - 3.0) / 150 * 1000, 0); // ≈ 13.3 mA on 150 Ω
  });

  it("reads inputs with the ATmega328P's levels and its 20-50 kΩ pull-up at 5 V", () => {
    const model = electricalModel(leds(["red"]));
    expect([model.inputHighMinV, model.inputLowMaxV]).toEqual([3.0, 1.5]);
    expect(model.pullUpOhms).toBe(Math.round(Math.sqrt(20000 * 50000)));
    // An unwired pin with its pull-up on reads 1 at the board's 5 V.
    const pin = readPin(model, solveCircuit(model, { switches: {}, pots: {}, sensors: {} }, { 5: { mode: "in", pull: 1 } }), 5, 1);
    expect(pin.level).toBe(1);
  });
});
