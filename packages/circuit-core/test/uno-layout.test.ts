// M22 U2: the Arduino Uno R3 beside the breadboard. Header sockets in the DSL and in resolve (one wire
// per socket), the board's own joined pins in the nets, and the layout engine's Uno layouts: pins in
// the board's order, A0-A5 kept for knobs, D0/D1 (USB serial) and D13 (the L LED) last, the LED's
// resistor from the board's voltage. Rules only, from the board data; no lesson's wiring.
import { describe, expect, it } from "vitest";
import { UNO_R3 } from "../src/board";
import { formatWire, parseConnections } from "../src/dsl";
import { layoutProject, LayoutError, powerModes, stableRequests, type BlockRequest } from "../src/layout";
import { buildNets } from "../src/netlist";
import { PACKS, packBoards } from "../src/packs";
import { resolveBuild } from "../src/resolve";
import type { Build } from "../src/types";

const leds = (n: number, color = "red"): BlockRequest[] => Array.from({ length: n }, () => ({ kind: "led", props: { color } }));
const gpios = (reqs: BlockRequest[], power: "rails" | "direct" = "rails") => layoutProject(reqs, UNO_R3, { power }).blocks.map((b) => b.gpio);
const uno = (lines: string[], parts: Build["parts"] = []): Build => {
  const parsed = parseConnections(lines.join("\n"), UNO_R3);
  expect(parsed.errors).toEqual([]);
  return { boardId: UNO_R3.id, parts, wires: parsed.wires, gpioModes: {} };
};

describe("Uno header sockets in the DSL and resolve", () => {
  it("reads #17(D2) as socket 17 and checks its name", () => {
    const { wires } = parseConnections("#17(D2) -> #4j\n#9(a0) -> #5j", UNO_R3);
    expect(wires.map((w) => w.from)).toEqual([
      { kind: "pico", phys: 17, label: "D2" },
      { kind: "pico", phys: 9, label: "a0" },
    ]);
    const r = resolveBuild(uno(["#17(D3) -> #4j"]));
    expect(r.issues.map((i) => [i.code, i.message])).toEqual([["E006", "#17(D3): pin 17 is D2, not D3."]]);
  });

  it("puts a wire into the socket itself, one wire per socket (a female header takes one pin)", () => {
    const ok = resolveBuild(uno(["#17(D2) -> #4j", "#7(GND) -> #8j"]));
    expect(ok.issues).toEqual([]);
    expect(ok.resolved!.wires.map((w) => w.ends[0])).toEqual([
      { kind: "socket", phys: 17 },
      { kind: "socket", phys: 7 },
    ]);
    const two = resolveBuild(uno(["#17(D2) -> #4j", "#17(D2) -> #9j"]));
    expect(two.issues.map((i) => [i.code, i.message])).toEqual([["E013", "The Uno's D2 socket already holds a wire; a header socket takes one."]]);
  });

  it("knows the Uno has 32 sockets and no breadboard hole under it", () => {
    expect(resolveBuild(uno(["#40(GND) -> #4j"])).issues.map((i) => i.message)).toEqual(["#40(GND): the Uno has pins 1-32; there is no pin 40."]);
    // Rows 1-20 are free next to the Uno (under the Pico they are blocked).
    expect(resolveBuild(uno(["#17(D2) -> #3e"])).issues).toEqual([]);
  });

  it("joins its own pins: every GND socket, SDA/SCL with A4/A5, IOREF with 5V; a socket joins nothing else", () => {
    const r = resolveBuild(uno([]));
    const nets = buildNets(r.resolved!);
    const same = (a: number, b: number) => nets.pinNet(a).id === nets.pinNet(b).id;
    expect([same(6, 7), same(7, 29), same(31, 13), same(32, 14), same(2, 5)]).toEqual([true, true, true, true, true]);
    expect([same(17, 18), same(4, 5), same(30, 5), same(13, 14)]).toEqual([false, false, false, false]);
  });
});

describe("Uno layouts made by the layout engine", () => {
  it("takes pins in the board's order from D2, with the rails (the Uno's only power mode)", () => {
    expect(powerModes(UNO_R3)).toEqual(["rails"]);
    expect(gpios(leds(1))).toEqual(["D2"]);
    expect(gpios(leds(3))).toEqual(["D2", "D3", "D4"]);
    expect(gpios([{ kind: "button" }, { kind: "led" }])).toEqual(["D2", "D3"]);
    expect(() => gpios(leds(1), "direct")).toThrow(LayoutError);
  });

  it("places parts down the breadboard in their sockets' order, the far header's (A0-A5) after the near header's", () => {
    const rowsOf = (reqs: BlockRequest[]) => layoutProject(reqs, UNO_R3).blocks.map((b) => [b.gpio, b.rows[0]]);
    // Asked for first, the knob still goes below the LED: A0's wire passes over the D-header.
    expect(rowsOf([{ kind: "pot" }, { kind: "led" }])).toEqual([["A0", 10], ["D2", 4]]);
    // Two knobs: A1's socket is nearer the board's end than A0's, so its knob comes first.
    expect(rowsOf([{ kind: "pot" }, { kind: "pot" }])).toEqual([["A0", 8], ["A1", 4]]);
  });

  it("keeps A0-A5 for knobs, and gives a knob A0", () => {
    expect(gpios([{ kind: "pot" }, { kind: "led" }])).toEqual(["A0", "D2"]);
    expect(gpios(leds(10))).not.toContain("A0");
    expect(gpios([{ kind: "pot" }, { kind: "pot" }])).toEqual(["A0", "A1"]);
  });

  it("uses D0/D1 (USB serial) and D13 (the L LED) only when nothing else is left, and a named pin always", () => {
    const ten = gpios(leds(10));
    expect(ten).toEqual(["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11"]);
    expect(gpios(leds(11))).toContain("D12");
    expect(gpios(leds(11))).not.toContain("D13");
    expect(gpios([{ kind: "led", pin: "D13" }])).toEqual(["D13"]);
  });

  it("picks the LED's resistor for at most the board's 15 mA from each colour's forward voltage (E6 values)", () => {
    const ohms = (color: string) => layoutProject([{ kind: "led", props: { color } }], UNO_R3).build.parts.find((p) => p.type === "resistor")!.props!.ohms as number;
    // (5 V - 2.0 V) / 15 mA = 200 Ω -> 220; (5 - 2.1) / 0.015 = 193 -> 220; (5 - 3.0) / 0.015 = 133 -> 150.
    expect(["red", "green", "yellow", "blue", "white"].map(ohms)).toEqual([220, 220, 220, 150, 150]);
    for (const color of ["red", "green", "yellow", "blue", "white"]) {
      const vf = (PACKS.find((p) => p.part.id === "led-5mm")!.part.specs!.forwardVoltage as Record<string, number>)[color]!;
      expect((5 - vf) / ohms(color), color).toBeLessThanOrEqual(0.015);
    }
    // An asked-for value still wins.
    expect(layoutProject([{ kind: "led", props: { ohms: 1000 } }], UNO_R3).build.parts.find((p) => p.type === "resistor")!.props!.ohms).toBe(1000);
  });

  const lines = (r: BlockRequest[]) => layoutProject(r, UNO_R3).build.wires.map(formatWire);

  // Owner, 15/12/2026, on ground wires that went to the rail on the other side: "makes no sense".
  it("takes GND and 5 V from the rails next to the Uno: short wires, no bridge across the breadboard", () => {
    expect(lines([{ kind: "led", pin: "D3" }, { kind: "button" }])).toEqual(["#29(GND) -> #RR-(GND)", "#18(D3) -> #8j(R1.a)", "#12j(LED1.cathode) -> #RR-(GND)", "#17(D2) -> #4j(BTN1.1b)", "#6j(BTN1.2b) -> #RR-(GND)"]);
    const knob = lines([{ kind: "pot" }, { kind: "led" }]);
    expect(knob.filter((l) => /^#\d+\((GND|5V)\)/.test(l))).toEqual(["#29(GND) -> #RR-(GND)", "#5(5V) -> #RR+(5V)"]);
    // Every mix of up to three parts stays on the Uno's side.
    const kinds = ["led", "button", "pot"];
    for (const a of kinds) for (const b of ["", ...kinds]) for (const c of ["", ...kinds]) {
      const r = [a, b, c].filter(Boolean).map((kind) => ({ kind }));
      expect(lines(r).filter((l) => /RL[+-]/.test(l)), r.map((x) => x.kind).join("+")).toEqual([]);
    }
  });

  it("does so for big projects too, even where a few wires cross (owner, 15/12/2026)", () => {
    for (const r of [[...leds(4), { kind: "button" }, { kind: "pot" }], [...leds(6), { kind: "button" }, { kind: "button" }, { kind: "pot" }, { kind: "pot" }]] as BlockRequest[][]) {
      expect(lines(r).filter((l) => /RL[+-]/.test(l))).toEqual([]);
    }
  });

  it("leaves the wires of the parts that stay alone when a part is added, also in a project wired to the far rail before", () => {
    const now = layoutProject([{ kind: "led" }, { kind: "button" }], UNO_R3);
    // The same project as the layout wired it until 15/12/2026.
    const before = structuredClone(now);
    before.build.wires = parseConnections(["#29(GND) -> #RR-(GND)", "#RR-(GND) -> #RL-(GND)", "#17(D2) -> #4j(R1.a)", "#8f(LED1.cathode) -> #RL-(GND)", "#18(D3) -> #10j(BTN1.1b)", "#12g(BTN1.2b) -> #RL-(GND)"].join("\n"), UNO_R3).wires;
    for (const old of [now, before]) for (const kind of ["led", "button", "pot"]) {
      const next = layoutProject(stableRequests(old, [{ kind: "led" }, { kind: "button" }, { kind }]), UNO_R3, { reservedRefs: old.build.parts.map((p) => p.ref) });
      const after = next.build.wires.map(formatWire);
      for (const l of old.build.wires.map(formatWire).filter((x) => /\((LED|R|BTN)\d/.test(x))) expect(after, kind).toContain(l);
      expect(after.some((l) => l.startsWith("#RR-(GND) -> #RL-"))).toBe(old === before); // the far rail stays fed
      const added = after.filter((l) => /\((LED2|BTN2|POT1)\..*RL[+-]/.test(l));
      expect(added).toEqual([]);
    }
  });

  it("uses only the parts checked for the Uno (LED, resistor, button, knob) and says so for the others", () => {
    expect(PACKS.filter((p) => packBoards(p.meta).includes(UNO_R3.id)).map((p) => p.meta.id).sort()).toEqual(["button-6mm", "led-5mm", "potentiometer", "resistor"]);
    expect(() => layoutProject([{ kind: "oled" }], UNO_R3)).toThrow(LayoutError);
    expect(() => layoutProject([{ kind: "oled" }], UNO_R3)).toThrow("isn't checked for the Arduino Uno R3 yet");
  });

  it("makes layouts whose every wire resolves, for many mixes", () => {
    const kinds = ["led", "button", "pot"];
    let seed = 11;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    let made = 0;
    for (let i = 0; i < 150; i++) {
      const reqs = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => ({ kind: kinds[Math.floor(rand() * kinds.length)]! }));
      let build: Build;
      try {
        build = layoutProject(reqs, UNO_R3).build;
      } catch (e) {
        if (e instanceof LayoutError) continue;
        throw e;
      }
      made++;
      expect(resolveBuild(build).issues, `${reqs.map((r) => r.kind)}`).toEqual([]);
    }
    expect(made).toBeGreaterThan(120);
  });
});
