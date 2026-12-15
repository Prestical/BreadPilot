// U9e: the timing comparison's reading and arithmetic, and the simulator's own times against what the ATmega328P's clock gives.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compare, median, readLines, simulate } from "../scripts/uno-timing";

const file = (name: string) => readFileSync(new URL(`../../../data/hardware-tests/uno-timing/${name}`, import.meta.url));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

describe("the Uno timing comparison", () => {
  it("has a compiled program made from the sketch beside it", () => {
    const [p] = JSON.parse(file("hex-manifest.json").toString()).programs;
    expect([p.sketchSha256, p.hexSha256]).toEqual([sha(file("uno-timing.ino")), sha(file("uno-timing.hex"))]);
  });

  it("reads only the lines after the last restart", () => {
    const m = readLines(["START", "a 5", "half a li", "START", "a 10", "a 30", "a 20", "MEASURED"].map((text) => ({ text })));
    expect(m.values.get("a")).toEqual([10, 30, 20]);
    expect([m.measured, m.done, m.clockPercent]).toEqual([true, false, undefined]);
    expect(median(m.values.get("a")!)).toBe(20);
    expect(readLines([{ text: "a 5" }]).values.size).toBe(0);
  });

  it("finds a board clock that runs 0.3 % fast, with one line arriving 20 ms late", () => {
    const ticks = Array.from({ length: 31 }, (_, i) => ({ text: `tick ${Math.round(5_000_000 + i * 2_000_000 * 1.003)}`, at: 700 + i * 2000 + (i === 12 ? 20 : 0) }));
    expect(readLines([{ text: "START", at: 0 }, ...ticks]).clockPercent).toBeCloseTo(0.3, 1);
  });

  it("gives the simulator's difference from the board, and none for a value the board didn't send", () => {
    const rows = compare({ values: new Map([["a", [99, 99, 99]], ["b", [1]]]), measured: true, done: true }, { values: new Map([["a", [90, 110, 100]]]), measured: true, done: true });
    expect(rows[0]).toMatchObject({ boardUs: 100, boardRange: [90, 110] });
    expect(rows[0]!.percent).toBeCloseTo(-1, 6);
    expect(rows[1]).toEqual({ name: "b", simUs: 1 });
  });

  it("the simulator's delay, PWM and Serial times are what the 16 MHz clock gives", async () => {
    const m = await simulate();
    const us = (name: string) => median(m.values.get(name)!);
    expect(Math.abs(us("delay_1000ms") / 1_000_000 - 1)).toBeLessThan(0.001);
    // Timer 1, phase-correct 8-bit PWM at 16 MHz / 64: 510 steps of 4 us, 2 x 191 of them high. pulseIn counts loops, so within 2 %.
    expect(Math.abs(us("pwm_191_high") / (2 * 191 * 4) - 1)).toBeLessThan(0.02);
    expect(Math.abs(us("pwm_191_low") / (2 * 64 * 4) - 1)).toBeLessThan(0.02);
    // 97 bytes of 10 bits each; "9600 baud" is really 16 MHz / 8 / 208.
    expect(Math.abs(us("serial_97_bytes") / ((970 * 8 * 208) / 16) - 1)).toBeLessThan(0.01);
  }, 60_000);
});
