// 20.6b: what a running program's buzzers sound like (src/run/sound.ts).
import { describe, expect, it } from "vitest";
import { layoutProject, PICO_2_W } from "@breadpilot/circuit-core";
import { electricalModel } from "@breadpilot/sim/model";
import { ACTIVE_TONE_HZ, buzzersOf, toneOf, tonesOf, type Buzzer } from "../src/run/sound";

const passive: Buzzer = { kind: "passive-buzzer", toneHz: ACTIVE_TONE_HZ };
const active: Buzzer = { kind: "active-buzzer", toneHz: 2300 };

describe("the buzzers of a circuit", () => {
  it("finds passive and active buzzers, with the active one's pitch from its pack", () => {
    const { build } = layoutProject([{ kind: "buzzer" }, { kind: "active-buzzer" }, { kind: "led" }], PICO_2_W);
    const b = buzzersOf(electricalModel(build).actuators);
    expect(Object.values(b).map((x) => x.kind).sort()).toEqual(["active-buzzer", "passive-buzzer"]);
    expect(Object.values(b).find((x) => x.kind === "active-buzzer")!.toneHz).toBe(2300);
  });

  it("other actuators make no sound", () => {
    expect(buzzersOf([{ ref: "M1", name: "dc-motor" }])).toEqual({});
  });
});

describe("what a buzzer plays", () => {
  it("a passive buzzer plays its PWM frequency, loudest at 50 % duty", () => {
    expect(toneOf(passive, { on: 0.5, freq: 440 })).toEqual({ freq: 440, level: 1 });
    expect(toneOf(passive, { on: 0.1, freq: 440 })!.level).toBeCloseTo(Math.sin(Math.PI * 0.1));
  });

  it("a passive buzzer held on, or off, or out of hearing, is silent", () => {
    expect(toneOf(passive, { on: 1, freq: 0 })).toBeNull();
    expect(toneOf(passive, { on: 0, freq: 440 })).toBeNull();
    expect(toneOf(passive, { on: 0.5, freq: 5 })).toBeNull();
    expect(toneOf(passive, { on: 0.5, freq: 40000 })).toBeNull();
    expect(toneOf(passive, undefined)).toBeNull();
  });

  it("an active buzzer plays its own pitch while on, quieter when switched part of the time", () => {
    expect(toneOf(active, { on: 1, freq: 0 })).toEqual({ freq: 2300, level: 1 });
    expect(toneOf(active, { on: 0.25, freq: 1000 })).toEqual({ freq: 2300, level: 0.25 });
    expect(toneOf(active, { on: 0, freq: 0 })).toBeNull();
  });

  it("nothing sounds once the run stops or is muted", () => {
    const modules = { BZ1: { on: 0.5, freq: 880 } };
    expect(tonesOf({ BZ1: passive }, modules, true)).toEqual({ BZ1: { freq: 880, level: 1 } });
    expect(tonesOf({ BZ1: passive }, modules, false)).toEqual({});
  });
});
