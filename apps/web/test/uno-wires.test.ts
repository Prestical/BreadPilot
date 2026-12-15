// M22 U2 (decision D4): the Uno's wires, as the 3D scene draws them (model.ts resolvedWires → wires.ts routes,
// lanes from circuit-core lanes.ts), measured with wireReport for a fixed set of engine layouts:
// - wires cross seen from above only in the big layouts listed in CROSSING (D4 until 15/12/2026: none at all; the
//   owner then chose the rails next to the Uno over no crossings), measured on the drawn curves;
// - no wire comes within a wire's width of another wire in 3D (TUBE_R × 2);
// - no wire runs through a part's body or the Uno's tall pieces;
// - signal wires leave the Uno's sockets in pin order (each header in its own order).
// The Uno is wired with the rails only (owner, 13/12/2026). Past one half of the breadboard (11+ parts) the
// wires to the second half cross the first half's: accepted by the owner (13/12/2026), listed in SECOND_HALF;
// they must still keep their 3D gap and stay out of the parts.
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layoutProject, LayoutError, planEnds, powerModes, resolveBuild, socketRow, UNO_R3, type BlockRequest, type Build } from "@breadpilot/circuit-core";
import { rowZ } from "../src/scene/coords";
import { endPos, partBoxes, resolvedWires } from "../src/scene/model";
import { unoSocketPos } from "../src/scene/uno";
import { TUBE_R, wireCurve, wireReport } from "../src/scene/wires";

/** Drawn wires that cross seen from above, by pair (the curves Jumper draws, not their straight ends). */
function drawnCrossings(ws: { path?: [number, number, number][] }[]): number {
  const cr = (o: number[], p: number[], q: number[]) => (p[0]! - o[0]!) * (q[1]! - o[1]!) - (p[1]! - o[1]!) * (q[0]! - o[0]!);
  const meet = (a: number[], b: number[], c: number[], d: number[]) => {
    const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };
  const curves = ws.map((w) => wireCurve(w.path!, 96).map((p) => [p[0], p[2]]));
  let n = 0;
  for (let i = 0; i < curves.length; i++) {
    for (let j = i + 1; j < curves.length; j++) {
      const a = curves[i]!, b = curves[j]!;
      let hit = false;
      for (let k = 1; k < a.length && !hit; k++) for (let m = 1; m < b.length && !hit; m++) hit = meet(a[k - 1]!, a[k]!, b[m - 1]!, b[m]!);
      if (hit) n++;
    }
  }
  return n;
}

/** Layouts that reach the breadboard's second half (owner, 13/12/2026: crossings allowed there). */
const SECOND_HALF = ["11 LED", "12 LED"];

/** Layouts with crossing wires, and how many pairs cross as drawn. */
const CROSSING: Record<string, number> = { "8 LED": 2, "9 LED": 5, "10 LED": 8, "11 LED": 18, "12 LED": 27, "4 LEDs + 2 buttons + knob": 3 };

const many = (n: number, kind: string, props?: Record<string, string>): BlockRequest[] => Array.from({ length: n }, () => ({ kind, ...(props ? { props } : {}) }));

/** The fixed set: 1-12 LEDs, 1-4 buttons, 1-2 knobs, and mixes. */
const SET: [string, BlockRequest[]][] = [
  ...Array.from({ length: 12 }, (_, i) => [`${i + 1} LED`, many(i + 1, "led")] as [string, BlockRequest[]]),
  ...[1, 2, 3, 4].map((n) => [`${n} button`, many(n, "button")] as [string, BlockRequest[]]),
  ["1 knob", many(1, "pot")],
  ["2 knobs", many(2, "pot")],
  ["LED + button", [{ kind: "led" }, { kind: "button" }]],
  ["button + LED", [{ kind: "button" }, { kind: "led" }]],
  ["knob + LED", [{ kind: "pot" }, { kind: "led" }]],
  ["LED + button + knob", [{ kind: "led" }, { kind: "button" }, { kind: "pot" }]],
  ["traffic light + button", [{ kind: "led", props: { color: "red" } }, { kind: "led", props: { color: "yellow" } }, { kind: "led", props: { color: "green" } }, { kind: "button" }]],
  ["2 knobs + 2 LEDs", [...many(2, "pot"), ...many(2, "led")]],
  ["4 LEDs + 2 buttons + knob", [...many(4, "led"), ...many(2, "button"), { kind: "pot" }]],
  ["RGB-style 3 LEDs + 2 knobs", [{ kind: "led", props: { color: "red" } }, { kind: "led", props: { color: "green" } }, { kind: "led", props: { color: "blue" } }, ...many(2, "pot")]],
];

function measure(build: Build) {
  const resolved = resolveBuild(build).resolved!;
  const ws = resolvedWires(resolved, build.wires, () => "done");
  const r = wireReport(ws as Parameters<typeof wireReport>[0], partBoxes(resolved));
  return { ...r, drawn: drawnCrossings(ws), wires: ws.length };
}

/** Signal wires (socket → hole), in pin order, with the row each one reaches. */
function signalOrder(build: Build): { pin: number; row: number; header: string }[] {
  return build.wires
    .flatMap((w) => {
      if (w.from.kind !== "pico" || w.to.kind !== "hole" || /GND|5V/.test(w.from.label)) return [];
      const pin = UNO_R3.pins.find((p) => p.phys === (w.from as { phys: number }).phys)!;
      return [{ pin: pin.gpio!, row: w.to.row, header: pin.header!, z: socketRow(UNO_R3, pin.phys)! }];
    })
    .sort((a, b) => a.z - b.z)
    .map(({ z: _z, ...o }) => o);
}

describe("the Uno's wires in 3D (D4)", () => {
  it("lines the Uno's sockets up with the breadboard rows the layout engine counts on", () => {
    for (const p of UNO_R3.pins) expect(unoSocketPos(p.phys)[2], p.name).toBeCloseTo(rowZ(socketRow(UNO_R3, p.phys)!), 6);
  });

  const lines: string[] = [];
  const results: { name: string; m: ReturnType<typeof measure>; order: { pin: number; row: number; header: string }[] }[] = [];
  const refused: string[] = [];
  {
    for (const [name, reqs] of SET) {
      let build: Build;
      try {
        build = layoutProject(reqs, UNO_R3).build;
      } catch (e) {
        if (e instanceof LayoutError) {
          refused.push(`${name}: ${e.message}`);
          continue;
        }
        throw e;
      }
      const m = measure(build);
      results.push({ name, m, order: signalOrder(build) });
      lines.push(`${name.padEnd(28)} wires ${String(m.wires).padStart(2)}  crossings drawn ${m.drawn} (straight ends ${m.crossings})  closest ${m.minGap === Infinity ? "-" : m.minGap.toFixed(2)} mm  through parts ${m.partHits.length}  highest ${m.highest.toFixed(1)} mm  longest ${m.longest.toFixed(0)} mm`);
    }
  }

  it("measures every layout of the set (the report is printed; refusals listed)", () => {
    const text = `Uno wire report (${results.length} layouts):\n${lines.join("\n")}${refused.length ? `\nrefused by the layout engine:\n${refused.join("\n")}` : ""}`;
    console.log(text);
    // UNO_WIRE_REPORT=<file> keeps the whole report, e.g. to compare before and after a layout change.
    if (process.env.UNO_WIRE_REPORT) writeFileSync(process.env.UNO_WIRE_REPORT, `${text}\n`);
    expect(results.length).toBe(SET.length);
    expect(refused).toEqual([]);
  });

  // Owner, 15/12/2026: GND and 5V always use the rails next to the Uno, "even if" some wires then cross. Only big
  // projects do; the numbers are pinned so a layout change can't quietly add more.
  it("crosses wires only in the big layouts the owner accepted, and no more than these", () => {
    expect(Object.fromEntries(results.filter((r) => r.m.drawn > 0).map((r) => [r.name, r.m.drawn]))).toEqual(CROSSING);
  });

  it("keeps every wire at least a wire's width from every other wire in 3D, second half included", () => {
    expect(results.filter((r) => r.m.minGap < 2 * TUBE_R).map((r) => `${r.name}: ${r.m.minGap.toFixed(2)} mm (${r.m.closest?.ids.join(" / ")})`)).toEqual([]);
  });

  it("runs no wire through a part or the Uno's tall pieces, second half included", () => {
    expect(results.filter((r) => r.m.partHits.length).map((r) => `${r.name}: ${r.m.partHits.join(", ")}`)).toEqual([]);
  });

  it("wires the parts in pin order: in each header, a higher socket row always reaches a row farther from the board's end", () => {
    for (const r of results.filter((x) => !SECOND_HALF.includes(x.name))) {
      for (const header of ["digital", "analog"]) {
        const order = r.order.filter((o) => o.header === header);
        for (let i = 1; i < order.length; i++) expect(order[i]!.row, `${r.name}: ${header} pin ${order[i]!.pin} after pin ${order[i - 1]!.pin}`).toBeGreaterThan(order[i - 1]!.row);
      }
    }
  });

  it("offers the rails only: direct power is refused on the Uno with the reason", () => {
    expect(powerModes(UNO_R3)).toEqual(["rails"]);
    expect(() => layoutProject([{ kind: "led" }], UNO_R3, { power: "direct" })).toThrow(/rails only: its GND and 5V sockets are across the board/);
  });

  it("scores wires on the positions the scene draws them at (the engine's plan model = the scene's ends)", () => {
    for (const [, reqs] of SET.slice(0, 20)) {
      const build = layoutProject(reqs, UNO_R3).build;
      const resolved = resolveBuild(build).resolved!;
      for (const w of resolved.wires) {
        const ends = planEnds(UNO_R3, build.wires[w.index]!);
        const from = endPos(w.ends[0], w.ends[1]);
        const to = endPos(w.ends[1], w.ends[0]);
        expect([ends.from[0], ends.from[1], ends.to[0], ends.to[1]].map((v) => +v.toFixed(3))).toEqual([from[0], from[2], to[0], to[2]].map((v) => +v.toFixed(3)));
      }
    }
  });
});
