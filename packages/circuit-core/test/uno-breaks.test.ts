// M22 U3: breaking good circuits on the Arduino Uno R3 (the Pico's are in breaks.test.ts). Random engine
// layouts of every part checked for the Uno must validate with zero issues; then each break must give one of
// its codes. The board-neutral breaks come from breaks.ts; the ones that need board pins are written here
// for the Uno's header sockets (one wire per socket, so a break plugs into the pin's strip instead).
import { describe, expect, it } from "vitest";
import { UNO_R3 } from "../src/board";
import { layoutProject, LayoutError, type BlockRequest } from "../src/layout";
import { PACKS, packBoards } from "../src/packs";
import { validateBuild } from "../src/validate";
import type { Build, Column, Endpoint, Wire } from "../src/types";
import { bypassResistor, groundRemoved, ledBackwards, oneStrip, supplyReversed, tinyResistor, type Broken, type Breaker } from "./breaks";

const KINDS = PACKS.filter((p) => p.meta.kind && p.layout && packBoards(p.meta).includes(UNO_R3.id)).map((p) => p.meta.kind!);
const RIGHT: Column[] = ["f", "g", "h", "i", "j"];
const LEFT: Column[] = ["a", "b", "c", "d", "e"];
const socket = (name: string, phys = UNO_R3.pins.find((p) => p.name === name)!.phys) => ({ kind: "pico" as const, phys, label: name });
const used = (b: Build) => {
  const u = new Set<string>();
  for (const p of b.parts) for (const h of Object.values(p.legs)) u.add(h);
  for (const w of b.wires) for (const e of [w.from, w.to]) if (e.kind === "hole" && e.col) u.add(`${e.row}${e.col}`);
  return u;
};
const socketsTaken = (b: Build) => new Set(b.wires.flatMap((w) => [w.from, w.to]).flatMap((e) => (e.kind === "pico" ? [e.phys] : [])));
/** A free hole in the strip where the wire from this socket lands. */
function freeNextTo(b: Build, phys: number): Endpoint | undefined {
  const w = b.wires.find((x) => x.from.kind === "pico" && x.from.phys === phys && x.to.kind === "hole");
  const to = w?.to;
  if (!to || to.kind !== "hole" || !to.col) return undefined;
  const half = RIGHT.includes(to.col) ? RIGHT : LEFT;
  const taken = used(b);
  const col = half.find((c) => !taken.has(`${to.row}${c}`));
  return col ? { kind: "hole", row: to.row, col } : undefined;
}
const withWire = (b: Build, w: Wire): Build => ({ ...b, wires: [...b.wires, w] });
/** Driven pins (out/pwm) and their sockets. */
const outputs = (b: Build) => b.wires.flatMap((w) => (w.from.kind === "pico" && ["out", "pwm"].includes(b.gpioModes[w.from.label] ?? "") ? [{ name: w.from.label, phys: w.from.phys }] : []));

/** A driven pin's strip wired to a free GND socket (E003), to 5V (E003) or to VIN, 7-12 V (E007). */
const pinToSupply: Breaker = (b) =>
  outputs(b).flatMap((g) => {
    const hole = freeNextTo(b, g.phys);
    if (!hole) return [];
    const taken = socketsTaken(b);
    const out: Broken[] = [];
    const gnd = UNO_R3.pins.find((p) => p.type === "ground" && !taken.has(p.phys));
    if (gnd) out.push({ build: withWire(b, { from: socket("GND", gnd.phys), to: hole }), expect: ["E003"], what: `${g.name} to GND (socket ${gnd.phys})` });
    if (!taken.has(socket("5V").phys)) out.push({ build: withWire(b, { from: socket("5V"), to: hole }), expect: ["E003"], what: `${g.name} to 5V` });
    out.push({ build: withWire(b, { from: socket("VIN"), to: hole }), expect: ["E007"], what: `${g.name} to VIN` });
    return out;
  });

/** Two driven pins' strips joined (E003). */
const joinOutputs: Breaker = (b) => {
  const [x, y] = outputs(b);
  const hx = x && freeNextTo(b, x.phys);
  const hy = y && freeNextTo(b, y.phys);
  return x && y && hx && hy ? [{ build: withWire(b, { from: hx, to: hy }), expect: ["E003"], what: `${x.name} joined to ${y.name}` }] : [];
};

/** The LED's resistor shrunk to 10 Ω: (5 V - 2 V) / 10 Ω = 300 mA, past the pin's 40 mA absolute maximum. */
const tinyOnUno: Breaker = (b) => tinyResistor(b).map((x) => ({ ...x, expect: ["E019", "W011"] }));

const BREAKERS: Record<string, Breaker> = { bypassResistor, tinyResistor: tinyOnUno, ledBackwards, oneStrip, supplyReversed, groundRemoved, pinToSupply, joinOutputs };

function baseRequests(): BlockRequest[][] {
  let seed = 13;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  return Array.from({ length: 200 }, () => Array.from({ length: 1 + Math.floor(rand() * 7) }, () => ({ kind: KINDS[Math.floor(rand() * KINDS.length)]! })));
}

describe("breaking good circuits on the Uno", () => {
  const tried: Record<string, number> = Object.fromEntries(Object.keys(BREAKERS).map((k) => [k, 0]));
  const missed: string[] = [];
  const dirty: string[] = [];
  let bases = 0;
  for (const reqs of baseRequests()) {
    let build: Build;
    try {
      build = layoutProject(reqs, UNO_R3).build;
    } catch (e) {
      if (e instanceof LayoutError) continue;
      throw e;
    }
    bases++;
    const what = `[${reqs.map((r) => r.kind).join(", ")}]`;
    const base = validateBuild(build).issues;
    if (base.length) dirty.push(`${what}: ${base.map((i) => i.code).join(", ")}`);
    for (const [name, brk] of Object.entries(BREAKERS)) {
      for (const x of brk(build)) {
        tried[name]!++;
        const codes = validateBuild(x.build).issues.map((i) => i.code);
        if (!x.expect.some((c) => codes.includes(c))) missed.push(`${what} ${x.what}: expected ${x.expect.join(" or ")}, got ${codes.join(", ") || "nothing"}`);
      }
    }
  }

  it("uses only the parts checked for the Uno, and makes many layouts", () => {
    expect(KINDS.sort()).toEqual(["button", "led", "pot"]);
    expect(bases).toBeGreaterThan(150);
  });

  it("every engine layout is clean before it is broken", () => expect(dirty).toEqual([]));

  it("every kind of break is tried many times and always caught", () => {
    // supplyReversed and groundRemoved need a module with its own supply and GND legs; the Uno's parts (LED,
    // button, knob) have none yet, so they stay in the list for the parts to come.
    for (const [name, n] of Object.entries(tried)) if (name !== "supplyReversed" && name !== "groundRemoved") expect(n, name).toBeGreaterThan(20);
    console.log(`Uno breaks: ${bases} layouts, ${Object.entries(tried).map(([k, n]) => `${k} ${n}`).join(", ")}`);
    expect(missed).toEqual([]);
  });
});
