// The Arduino Uno R3's 3D geometry (M22 U2): sockets where the datasheet puts them, every pin printed, the board clear of
// the breadboard, and no maker's name, logo or "UNO" lettering on it (BreadPilot only says it works with the board).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layoutProject, resolveBuild, UNO_R3 } from "@breadpilot/circuit-core";
import { BOARD, PITCH } from "../src/scene/coords";
import { endPos } from "../src/scene/model";
import { UNO_HEADERS, UNO_HOLES, UNO_OUTLINE, UNO_PLACE, UNO_SIZE, UNO_SOCKET_Y, unoLabels, unoSocketPos } from "../src/scene/uno";

const pin = (name: string) => UNO_R3.pins.find((p) => p.name === name)!;
const along = (name: string) => (unoSocketPos(pin(name).phys)[2] - UNO_PLACE.usbEdgeZ) * UNO_PLACE.alongDir;
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.01);

describe("Uno R3 in 3D", () => {
  it("puts the sockets 2.54 mm apart, with the 4.07 mm gap between D7 and D8, and A5 in line with D0", () => {
    close(along("D6") - along("D7"), PITCH);
    close(along("D7") - along("D8"), 4.06);
    close(along("SCL"), 18.8);
    close(along("A5"), along("D0"));
    close(along("A0") - along("VIN"), 2 * PITCH);
  });

  it("gives every pin its own socket, in a header strip on its edge", () => {
    const keys = new Set(UNO_R3.pins.map((p) => unoSocketPos(p.phys).map((v) => v.toFixed(2)).join(",")));
    expect(keys.size).toBe(UNO_R3.pins.length);
    for (const p of UNO_R3.pins) {
      const a = along(p.name);
      expect(UNO_HEADERS.some((h) => a >= h.from - 1e-6 && a <= h.to + 1e-6), p.name).toBe(true);
      expect(unoSocketPos(p.phys)[1]).toBe(UNO_SOCKET_Y);
    }
  });

  it("prints a name beside every socket and the header names", () => {
    const texts = unoLabels().map((l) => l.text);
    for (const t of ["~11", "13", "RX←0", "TX→1", "AREF", "IOREF", "3.3V", "VIN", "A0", "A5", "DIGITAL (PWM~)", "POWER", "ANALOG IN"]) expect(texts, t).toContain(t);
    expect(unoLabels().filter((l) => !l.along && l.size < 2)).toHaveLength(UNO_R3.pins.length + 5);
  });

  it("prints no maker's name, logo or UNO lettering, in the labels or anywhere in the board's 3D source", () => {
    for (const l of unoLabels()) expect(l.text, l.text).not.toMatch(/arduino|\buno\b|genuino|made in/i);
    for (const file of ["../src/scene/uno.ts", "../src/scene/UnoBoard.tsx"]) {
      // Comments may name the board; what is drawn comes from strings in the code.
      const src = readFileSync(new URL(file, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      // Code names (UNO_R3, unoPos …) are fine; quoted text drawn on the board is not.
      expect(src, file).not.toMatch(/["'`][^"'`\n]*\b(ARDUINO|Arduino|UNO|Uno)\b[^"'`\n]*["'`]/);
      expect(src, file).not.toMatch(/logo|\.svg|\.png|wordmark/i);
    }
  });

  it("lies beside the breadboard without touching it, and its outline and holes fit the board", () => {
    // On the breadboard's right, turned: digital header facing it, USB toward the front, D0 at the back.
    expect(UNO_PLACE.digitalEdgeX).toBeGreaterThan(BOARD.maxX);
    expect(unoSocketPos(pin("D0").phys)[2]).toBeLessThan(unoSocketPos(pin("D11").phys)[2]);
    for (const [a, c] of [...UNO_OUTLINE, ...UNO_HOLES]) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(UNO_SIZE.along);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(UNO_SIZE.across);
    }
  });

  it("ends a jumper in the Uno's socket", () => {
    const { build } = layoutProject([{ kind: "led" }], UNO_R3);
    const resolved = resolveBuild(build).resolved!;
    const w = resolved.wires.find((x) => x.ends[0].kind === "socket" && x.ends[0].phys === pin("D2").phys)!;
    expect(endPos(w.ends[0], w.ends[1])).toEqual(unoSocketPos(pin("D2").phys));
  });
});
