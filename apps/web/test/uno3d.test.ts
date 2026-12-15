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

// M22: hovering a socket of the Uno says what it is on the Uno (it named the Pico's pin with the same number).
describe("the tooltip over the Uno's sockets", async () => {
  const { describeTarget } = await import("../src/scene/describe");
  const { PICO_2_W, UNO_R3 } = await import("@breadpilot/circuit-core");
  const tip = (name: string) => describeTarget({ kind: "pin", phys: UNO_R3.pins.find((p) => p.name === name)!.phys }, null, UNO_R3);

  it("names the socket and how a sketch uses it", () => {
    expect(tip("GND")).toEqual(["GND socket", "Ground (0 V).", "Plug a jumper's end straight into this socket."]);
    expect(tip("D3")).toEqual(["D3 socket", "Digital pin 3 (~ PWM) · code: digitalWrite(3, …) / digitalRead(3) / analogWrite(3, …)", "Plug a jumper's end straight into this socket."]);
    expect(tip("D13")[1]).toBe("Digital pin 13 · code: digitalWrite(13, …) / digitalRead(13)");
    expect(tip("D13").join(" ")).toMatch(/on-board LED "L"/);
    expect(tip("A4").slice(0, 3)).toEqual(["A4 socket", "Analog input · code: analogRead(A4), or digitalRead(A4)", "I2C0 SDA"]);
    expect(tip("SDA")[1]).toMatch(/same signal as A4/);
    expect(tip("5V")[1]).toMatch(/5 V supply/);
  });

  it("never describes an Uno socket as a Pico pin", () => {
    for (const p of UNO_R3.pins) expect(describeTarget({ kind: "pin", phys: p.phys }, null, UNO_R3).join(" ")).not.toMatch(/GP\d|Pin\(|row \d+, column/);
  });

  it("describes the Pico's pins exactly as before", () => {
    expect(describeTarget({ kind: "pin", phys: 21 }, null, PICO_2_W)).toEqual(describeTarget({ kind: "pin", phys: 21 }, null));
    expect(describeTarget({ kind: "pin", phys: 29 }, null)[0]).toBe("Pin 29 · GP22");
  });
});

// M22 (owner, 14/12/2026: "a wrong placement for the pins?"): the headers in the real Uno R3's order (A000066 pinout,
// from the USB end), and every printed name at its own socket.
describe("the Uno's headers, socket by socket", async () => {
  const { UNO_R3 } = await import("@breadpilot/circuit-core");
  const { unoLabels, unoSocketPos } = await import("../src/scene/uno");
  const order = (header: string) => UNO_R3.pins.filter((p) => p.header === header).sort((a, b) => a.along! - b.along!).map((p) => p.name);

  it("are in the board's order from the USB end", () => {
    expect(order("digital")).toEqual(["SCL", "SDA", "AREF", "GND", "D13", "D12", "D11", "D10", "D9", "D8", "D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"]);
    expect(order("power")).toEqual(["NC", "IOREF", "RESET", "3.3V", "5V", "GND", "GND", "VIN"]);
    expect(order("analog")).toEqual(["A0", "A1", "A2", "A3", "A4", "A5"]);
  });

  it("print each socket's name beside that socket, not the next one", () => {
    const labels = unoLabels();
    for (const p of UNO_R3.pins) {
      const shown = p.header === "digital" && p.gpio !== undefined && p.sameAs === undefined ? String(p.gpio) : p.name;
      const label = labels.find((l) => l.at[0] === p.along && l.text.replace(/^~/, "").replace(/^RX←/, "").replace(/^TX→/, "") === shown);
      expect(label, `${p.name}'s label`).toBeDefined();
      // The plug of a wire to this pin stands in the socket at the same place along the header.
      const [x, , z] = unoSocketPos(p.phys);
      const neighbours = UNO_R3.pins.filter((q) => q.header === p.header && q.phys !== p.phys).map((q) => unoSocketPos(q.phys));
      for (const [nx, , nz] of neighbours) expect(Math.hypot(nx - x, nz - z)).toBeGreaterThan(2.5);
    }
  });
});
