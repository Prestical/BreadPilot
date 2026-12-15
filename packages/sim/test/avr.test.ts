// M22 U6: the emulated Uno runs programs compiled by arduino-cli 1.6.0 + arduino:avr 1.8.8 (fixtures/avr/*.ino with their .hex) with the real chip's timing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UNO_R3 } from "@breadpilot/circuit-core";
import { createUno, loadHex, type AvrPin } from "../src/avr/uno.mjs";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/avr/${name}`, import.meta.url), "utf8");
const PINS: AvrPin[] = UNO_R3.pins.flatMap((p) => (p.port && p.gpio !== undefined && !p.sameAs ? [{ name: p.name, gpio: p.gpio, port: p.port }] : []));
/** Runs a program and keeps every pin change as { t µs, pin, level } (high/low/input/pullup). */
function startUno(hex: string) {
  const changes: { t: number; pin: string; level: string }[] = [];
  const uno = createUno(hex, PINS, { change: (p, s, t) => changes.push({ t, pin: p.name, level: s.mode === "out" ? (s.level ? "high" : "low") : s.pull ? "pullup" : "input" }) });
  return { changes, runUntil: (us: number) => uno.runUntil(us) };
}

describe("the emulated Uno", () => {
  it("reads Intel HEX into program words, little-endian, and refuses other text", () => {
    const words = loadHex(":040000000C9434001A\n:00000001FF\n");
    expect([...words.slice(0, 2)]).toEqual([0x940c, 0x0034]);
    expect(() => loadHex("hello")).toThrow(/Intel HEX/);
  });

  it("blink: D13 changes every 1000 ms of virtual time (within 1 %), and no other pin moves", () => {
    const uno = startUno(fixture("blink.hex"));
    uno.runUntil(5_500_000);
    const d13 = uno.changes.filter((c) => c.pin === "D13");
    expect(uno.changes.every((c) => c.pin === "D13")).toBe(true);
    // pinMode makes it a low output, then the loop drives it high and low.
    expect(d13.slice(0, 3).map((c) => c.level)).toEqual(["low", "high", "low"]);
    const highs = d13.filter((c) => c.level !== "input");
    for (let i = 2; i < highs.length; i++) {
      const gap = (highs[i]!.t - highs[i - 1]!.t) / 1000;
      expect(gap).toBeGreaterThan(990);
      expect(gap).toBeLessThan(1010);
    }
    expect(highs.length).toBeGreaterThanOrEqual(6);
  });

  it("pin walk: D2-D13 then A0-A5 each go high for 10 ms in order, found by the board file's port bits", () => {
    const uno = startUno(fixture("pinwalk.hex"));
    uno.runUntil(400_000);
    const highs = uno.changes.filter((c) => c.level === "high");
    const order = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13", "A0", "A1", "A2", "A3", "A4", "A5"];
    expect(highs.slice(0, 18).map((c) => c.pin)).toEqual(order);
    for (const name of order) {
      const on = uno.changes.find((c) => c.pin === name && c.level === "high")!;
      const off = uno.changes.find((c) => c.pin === name && c.level === "low" && c.t > on.t)!;
      expect((off.t - on.t) / 1000).toBeCloseTo(10, 0);
    }
    // The 19th turn-on is D2 again: the loop repeats.
    expect(highs[18]?.pin).toBe("D2");
  });
});
