// Build steps: turns a validated Build into ordered,
// beginner-friendly instructions. Written by code, not by the LLM, so the hole
// numbers in the text always match the 3D scene.
//
// Order: breadboard → board → parts → ground wires → signal wires → power wires → USB last.

import { boardPinHole, holeKey, stripOfHole } from "./breadboard";
import { formatWire } from "./dsl";
import { legLabel, resolveBuild, type Resolved, type ResolvedEnd, type ResolvedPart } from "./resolve";
import { PACKS, packOfPart, type TextTemplates } from "./packs";
import { formatOhms } from "./units";
import { validateBuild } from "./validate";
import type { Board, BoardPin, Build, Issue, RailId } from "./types";

/** "unplug", "remove-wire", "remove-part": only in the steps for a change to a project (M9 changeSteps). */
export type StepKind = "intro" | "place-pico" | "place-part" | "wire" | "usb" | "unplug" | "remove-wire" | "remove-part";
export type WireRole = "ground" | "signal" | "power";

export interface BuildStep {
  index: number;
  kind: StepKind;
  title: string;
  /** Plain-English instruction. */
  text: string;
  /** Why this step is needed, written by code from the actual circuit (never by the LLM). */
  why: string;
  /** Extra hint, e.g. how to tell the LED legs apart. */
  tip?: string;
  /** Connection line in the DSL, for wire steps. */
  dsl?: string;
  partRef?: string;
  wireIndex?: number;
  /** M9 remove-wire steps: the wire's index in the board before the change. */
  removedWire?: number;
  wireRole?: WireRole;
  /** Holes ("27g"), rails and (boards beside the breadboard) header sockets by number that the camera should frame and the scene should highlight. */
  focus: { holes: string[]; rails: RailId[]; pins?: number[] };
}

export class StepsError extends Error {
  constructor(public issues: Issue[]) {
    super(`Build has ${issues.length} error(s); steps are only made for safe builds.`);
  }
}

const BAND_COLORS = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"];

/** 4-band resistor color code, e.g. 330 Ω → orange, orange, brown, gold. */
export function resistorBands(ohms: number): [string, string, string, string] {
  if (!Number.isFinite(ohms) || ohms < 10) throw new Error(`Unsupported resistor value ${ohms} Ω`);
  const exp = Math.floor(Math.log10(ohms)) - 1;
  const digits = Math.round(ohms / 10 ** exp);
  const [d1, d2] = [Math.floor(digits / 10), digits % 10];
  return [BAND_COLORS[d1]!, BAND_COLORS[d2]!, BAND_COLORS[exp]!, "gold"];
}

export { formatOhms };

const RAIL_TEXT: Record<RailId, string> = {
  "RL+": "the left + rail (red line)",
  "RL-": "the left − rail (blue line)",
  "RR+": "the right + rail (red line)",
  "RR-": "the right − rail (blue line)",
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function wireRole(resolved: Resolved, ends: [ResolvedEnd, ResolvedEnd]): WireRole {
  let role: WireRole = "signal";
  for (const end of ends) {
    if (end.kind === "rail") role = end.rail.endsWith("-") ? "ground" : "power";
    else if (end.kind === "socket" || end.picoPin) {
      const phys = end.kind === "socket" ? end.phys : end.picoPin;
      const pin = resolved.board.pins.find((p) => p.phys === phys)!;
      if (pin.type === "ground") role = "ground";
      if (pin.type === "power") role = "power";
    }
  }
  return role;
}

function describeEnd(resolved: Resolved, end: ResolvedEnd, otherRow: number | undefined): string {
  if (end.kind === "rail") {
    const row = end.row ?? otherRow;
    return `${RAIL_TEXT[end.rail]}${row ? `, next to row ${row}` : ""}`;
  }
  // A header socket of a board beside the breadboard: "the Uno's D2 (digital pin 2) socket".
  if (end.kind === "socket") {
    const pin = resolved.board.pins.find((p) => p.phys === end.phys)!;
    return `the ${resolved.board.shortName}'s ${socketName(resolved.board, pin)}`;
  }
  const key = holeKey(end.hole);
  if (end.picoPin) {
    const pin = resolved.board.pins.find((p) => p.phys === end.picoPin)!;
    return `hole ${key}, right next to ${resolved.board.shortName} pin ${pin.phys} (${pin.name})`;
  }
  const strip = stripOfHole(end.hole);
  for (const part of resolved.parts) {
    for (const leg of part.def.legs) {
      const h = part.legs[leg.id];
      if (h && stripOfHole(h) === strip) return `hole ${key}, in the same row as ${legLabel(part, leg)}`;
    }
  }
  const pin = resolved.board.pins.find((p) => {
    const h = boardPinHole(resolved.board, p.phys);
    return h !== null && stripOfHole(h) === strip;
  });
  if (pin) return `hole ${key}, in the same row as ${resolved.board.shortName} pin ${pin.phys} (${pin.name})`;
  return `hole ${key}`;
}

// Part texts come from each part's pack (parts/<id>/text.json) with {placeholders}; parts without
// one get the generic sentences below.
type Vars = Record<string, () => string>;

/**
 * A header socket as a sentence names it: "D2 (digital pin 2) socket", "5V socket", and a name the board
 * repeats by a neighbour with a name of its own: "GND socket next to D13".
 */
function socketName(board: Board, pin: BoardPin): string {
  const m = pin.type === "gpio" && pin.sameAs === undefined ? /^([DA])(\d+)$/.exec(pin.name) : null;
  if (m) return `${pin.name} (${m[1] === "D" ? "digital" : "analog"} pin ${m[2]}) socket`;
  const unique = (name: string) => board.pins.filter((p) => p.name === name).length === 1;
  const header = board.placement.kind === "beside" ? board.placement.headers.find((h) => h.sockets.includes(pin.phys)) : undefined;
  if (unique(pin.name) || !header) return `${pin.name} socket`;
  const at = header.sockets.indexOf(pin.phys);
  const near = [header.sockets[at - 1], header.sockets[at + 1]].map((n) => board.pins.find((p) => p.phys === n)).find((p) => p && unique(p.name));
  return near ? `${pin.name} socket next to ${near.name}` : `${pin.name} socket`;
}

/** A board step's focus: its holes, or, for a board beside the breadboard (no holes), the first and last socket of each header. */
function boardFocus(board: Board, holes: string[]): BuildStep["focus"] {
  if (board.placement.kind !== "beside") return { holes, rails: [] };
  return { holes: [], rails: [], pins: board.placement.headers.flatMap((h) => [h.sockets[0]!, h.sockets.at(-1)!]) };
}

/** The sockets a wire's ends are in, for its focus; the key is left out when there are none (the Pico). */
const socketFocus = (ends: ResolvedEnd[]) => {
  const pins = ends.flatMap((e) => (e.kind === "socket" ? [e.phys] : []));
  return pins.length ? { pins } : {};
};

/**
 * Board words every pack text can use: {board} ("Pico", "Uno"), {logicV} ("3.3", "5"), {supply} (the
 * supply pin that powers parts, "3V3" / "5V") and {adcMax} (the analog read's top number: MicroPython's
 * read_u16 gives 0-65535, Arduino's analogRead 0-1023).
 */
function boardVars(board: Board): Vars {
  const supply = board.pins.find((p) => p.type === "power" && p.role !== "ioRef" && p.voltage === board.electrical.logicVoltage);
  return {
    board: () => board.shortName ?? "Pico",
    logicV: () => String(board.electrical.logicVoltage),
    supply: () => supply?.name ?? "",
    adcMax: () => String(board.electrical.adcReadMax ?? (board.codeLanguage === "arduino-cpp" ? 1023 : 65535)),
  };
}

/** Fills {placeholders}; values are computed only when used (e.g. color bands throw for odd values). */
function fill(template: string, vars: Vars): string {
  return template.replace(/\{([^}]*)\}/g, (_m, key: string) => String(vars[key]?.() ?? `{${key}}`));
}

function partVars(part: ResolvedPart, board: Board): Vars {
  const holes = () => Object.values(part.legs).map(holeKey);
  const vars: Vars = {
    ...boardVars(board),
    ref: () => part.ref,
    name: () => part.def.name,
    list: () => {
      const legsText = part.def.legs.filter((l) => part.legs[l.id]).map((l) => `${l.label} into hole ${holeKey(part.legs[l.id]!)}`);
      return legsText.length > 1 ? `${legsText.slice(0, -1).join(", ")} and ${legsText.at(-1)}` : (legsText[0] ?? "");
    },
    holes: () => holes().join(", "),
    ohms: () => formatOhms(Number(part.props.ohms)),
    bands: () => resistorBands(Number(part.props.ohms)).join(", "),
    note: () => (typeof part.def.specs?.note === "string" ? part.def.specs.note : ""),
  };
  part.def.legs.forEach((l, i) => {
    vars[`hole.${l.id}`] = () => holeKey(part.legs[l.id]!);
    vars[`holes.${i}`] = () => String(holes()[i]);
  });
  for (const k of Object.keys(part.def.props ?? {})) vars[`prop.${k}`] = () => String(part.props[k] ?? part.def.props![k]!.default);
  return vars;
}

const DEFAULT_PLACE = { title: "Place {ref} ({name})", text: "Place {name} {ref}: {list}.", tip: "{note}" };

function partText(part: ResolvedPart, board: Board): { title: string; text: string; tip?: string } {
  const t = packOfPart(part.def)?.text?.place ?? DEFAULT_PLACE;
  const vars = partVars(part, board);
  const title = fill(t.title, vars);
  const text = fill(t.text, vars);
  const tip = t.tip === undefined ? "" : fill(t.tip, vars);
  return { title, text, ...(tip ? { tip } : {}) };
}

const ROLE_ORDER: Record<WireRole, number> = { ground: 0, signal: 1, power: 2 };
const ROLE_TEXT: Record<WireRole, string> = { ground: "ground", signal: "signal", power: "power" };

// ---------- "why" notes ----------
// Written from the resolved circuit so they're always true for this build. A 4B model
// wrote plausible but wrong physics here (e.g. "the button's negative side").

const legsInStrip = (resolved: Resolved, strip: string) =>
  resolved.parts.flatMap((part) => part.def.legs.filter((l) => part.legs[l.id] && stripOfHole(part.legs[l.id]!) === strip).map((leg) => ({ part, leg })));

const hasElement = (part: ResolvedPart, kind: string) => part.def.elements.some((e) => e.kind === kind);
/** A plain resistor: its only element is one resistor (a potentiometer has two). */
const isResistor = (part: ResolvedPart) => part.def.elements.length === 1 && part.def.elements[0]!.kind === "resistor";

/** The LED wired in series with a resistor (sharing a strip with one of its legs). */
function ledOnResistor(resolved: Resolved, resistor: ResolvedPart): ResolvedPart | undefined {
  const strips = Object.values(resistor.legs).map(stripOfHole);
  return resolved.parts.find((p) => hasElement(p, "led") && Object.values(p.legs).some((h) => strips.includes(stripOfHole(h))));
}

/**
 * The part a resistor pulls up: one of its legs shares a strip with that part's supply leg, the other
 * with that part's data leg (a sensor's open data line, e.g. the DHT11's DATA).
 */
function pulledUpPart(resolved: Resolved, resistor: ResolvedPart): ResolvedPart | undefined {
  const strips = Object.values(resistor.legs).map(stripOfHole);
  if (strips.length !== 2 || strips[0] === strips[1]) return undefined;
  const legIn = (p: ResolvedPart, kinds: string[]) =>
    p.def.legs.filter((l) => l.kind && kinds.includes(l.kind)).map((l) => p.legs[l.id]).filter((h) => h !== undefined).map(stripOfHole);
  return resolved.parts.find((p) => {
    if (p === resistor) return false;
    const supply = legIn(p, ["power_in"]);
    const data = legIn(p, ["digital_out", "digital_in"]);
    return (supply.includes(strips[0]!) && data.includes(strips[1]!)) || (supply.includes(strips[1]!) && data.includes(strips[0]!));
  });
}

/**
 * The sensor a resistor makes a voltage divider with: one of its legs shares a strip with that
 * part's analog output (a photoresistor's or thermistor's reading leg, M17).
 */
function dividedPart(resolved: Resolved, resistor: ResolvedPart): ResolvedPart | undefined {
  const strips = Object.values(resistor.legs).map(stripOfHole);
  return resolved.parts.find(
    (p) => p !== resistor && p.def.legs.some((l) => l.kind === "analog_out" && p.legs[l.id] !== undefined && strips.includes(stripOfHole(p.legs[l.id]!))),
  );
}

function ledCurrentMa(led: ResolvedPart, ohms: number, supply: number): { vf: number; ma: number } {
  const table = (led.def.specs?.forwardVoltage ?? {}) as Record<string, number>;
  const vf = table[String(led.props.color)] ?? 2.0;
  return { vf, ma: Math.round(((supply - vf) / ohms) * 10000) / 10 };
}

function partWhy(resolved: Resolved, part: ResolvedPart): string {
  const t = packOfPart(part.def)?.text;
  const vars = partVars(part, resolved.board);
  if (t?.whyWithLed) {
    const led = ledOnResistor(resolved, part);
    if (led) {
      const { vf, ma } = ledCurrentMa(led, Number(part.props.ohms), resolved.board.electrical.logicVoltage);
      return fill(t.whyWithLed, { ...vars, led: () => led.ref, vf: () => String(vf), ma: () => String(ma) });
    }
  }
  if (t?.whyPullUp) {
    const pulled = pulledUpPart(resolved, part);
    if (pulled) return fill(t.whyPullUp, { ...vars, part: () => pulled.ref });
  }
  if (t?.whyDivider) {
    const sensor = dividedPart(resolved, part);
    if (sensor) return fill(t.whyDivider, { ...vars, part: () => sensor.ref });
  }
  if (t?.why) return fill(t.why, vars);
  return typeof part.def.specs?.note === "string" ? part.def.specs.note : `${part.ref} is part of this project's circuit.`;
}

/** The first pack (in pack order) with a text for this wire and a part leg in the strip. */
function packWireText(board: Board, legs: { part: ResolvedPart }[], key: keyof NonNullable<TextTemplates["wire"]>, extra: Vars = {}): string | undefined {
  for (const pack of PACKS) {
    const text = pack.text?.wire?.[key];
    const hit = text && legs.find((l) => l.part.def.id === pack.meta.id);
    if (hit) return fill(text, { ...partVars(hit.part, board), ...extra });
  }
  return undefined;
}

function wireWhy(resolved: Resolved, build: Build, ends: [ResolvedEnd, ResolvedEnd]): string {
  // The board end: a hole beside a straddling board's pin, or a header socket (the Uno).
  const pinEnd = ends.find((e) => e.kind === "socket" || (e.kind === "hole" && e.picoPin));
  const pin = pinEnd?.kind === "socket" ? resolved.board.pins.find((p) => p.phys === pinEnd.phys) : pinEnd?.kind === "hole" ? resolved.board.pins.find((p) => p.phys === pinEnd.picoPin) : undefined;
  const rail = ends.find((e) => e.kind === "rail");
  const plain = ends.find((e) => e.kind === "hole" && !e.picoPin);
  const legs = plain && plain.kind === "hole" ? legsInStrip(resolved, stripOfHole(plain.hole)) : [];
  const minus = rail?.kind === "rail" && rail.rail.endsWith("-");
  const plus = rail?.kind === "rail" && rail.rail.endsWith("+");
  // A part's GND/3V3 wire goes to a rail, or straight to a Pico pin (direct power mode).
  const ground = minus || (!rail && pin?.type === "ground");
  const power = plus || (!rail && pin?.type === "power");
  const source = rail ? "the + rail" : `the ${resolved.board.shortName}'s ${pin?.name} pin`;
  // A bridge between the rails of the two halves (boards beside the breadboard feed the far rails this way).
  if (resolved.board.placement.kind === "beside" && ends.every((e) => e.kind === "rail")) {
    return minus ? "This joins the two − rails, so the parts' GND wires on the far side reach ground too." : "This joins the two + rails, so the parts' supply wires on the far side get power too.";
  }

  if (pin?.type === "ground" && minus) return "This puts ground (0 V) on the whole − rail, so every part can reach GND with a short wire.";
  if (pin?.type === "power" && plus) return `This puts ${pin.name} on the whole + rail, so parts that need power can reach it with a short wire.`;
  if (ground) {
    const text = packWireText(resolved.board, legs, "ground");
    if (text) return text;
    if (legs[0]) return `This connects ${legs[0].part.ref} to ground (0 V).`;
  }
  if (power) {
    const text = packWireText(resolved.board, legs, "power");
    if (text) return text;
    if (legs[0]) return `This powers ${legs[0].part.ref} from ${source}.`;
  }
  if (pin?.type === "gpio") {
    const mode = build.gpioModes[pin.name];
    const signal = { pin: () => pin.name };
    if (mode === "out" || mode === "pwm") {
      const own = packWireText(resolved.board, legs, "out", signal);
      if (own) return own;
      const res = legs.find((l) => isResistor(l.part));
      const led = res ? ledOnResistor(resolved, res.part) : legs.find((l) => hasElement(l.part, "led"))?.part;
      return `${pin.name} is an output: when the code turns it on (${resolved.board.electrical.logicVoltage} V), current flows${res ? ` through ${res.part.ref}` : ""}${led ? ` and lights ${led.ref}` : ""}.`;
    }
    if (mode === "in_pullup" || mode === "in_pulldown" || mode === "in") {
      const own = packWireText(resolved.board, legs, "in", signal);
      if (own) return own;
      const btn = legs.find((l) => hasElement(l.part, "switch"));
      const states = mode === "in_pullup" ? "1 while it's released and 0 while it's pressed" : mode === "in_pulldown" ? "0 while it's released and 1 while it's pressed" : "its state";
      return `${pin.name} is the input the code reads${btn ? ` to see ${btn.part.ref}: ${states}` : ""}.`;
    }
    const i2c = mode ? /^i2c(\d)_(sda|scl)$/.exec(mode) : null;
    if (i2c) {
      const own = packWireText(resolved.board, legs, i2c[2] === "sda" ? "i2c_sda" : "i2c_scl", { ...signal, bus: () => i2c[1]! });
      if (own) return own;
      // Fallbacks keep the wording from before part packs (the display was the only I2C part), so
      // behaviour stays identical; packs give their own text (wire.i2c_sda / wire.adc).
      const to = legs[0] ? ` to ${legs[0].part.ref}` : "";
      return i2c[2] === "sda"
        ? `${pin.name} is the I2C${i2c[1]} data line (SDA): the ${resolved.board.shortName} sends the pixels${to} on this wire.`
        : `${pin.name} is the I2C${i2c[1]} clock line (SCL): it sets the pace for the data on SDA.`;
    }
    if (mode === "adc") return packWireText(resolved.board, legs, "adc", signal) ?? `${pin.name} is an analog input (ADC): it measures the knob's middle-leg voltage and gives the code a number from 0 to ${boardVars(resolved.board).adcMax!()}.`;
    return `${pin.name} carries the signal${legs[0] ? ` to ${legs[0].part.ref}` : ""}.`;
  }
  return "This joins two rows so current can flow between them.";
}

export function buildSteps(build: Build): BuildStep[] {
  const report = validateBuild(build);
  const errors = report.issues.filter((i) => i.severity === "error");
  if (errors.length) throw new StepsError(errors);
  const { resolved } = resolveBuild(build);
  if (!resolved) throw new StepsError(report.issues);

  const steps: Omit<BuildStep, "index">[] = [];
  steps.push({
    kind: "intro",
    title: "Get your breadboard ready",
    text: "Put the breadboard in front of you with row 1 at the top. Columns a-e are on the left of the center channel, f-j on the right.",
    why: "Holding the board the same way as the 3D view makes every hole number easy to find.",
    tip: "Keep the USB cable unplugged until the last step.",
    focus: { holes: ["1a", "63j"], rails: [] },
  });
  const { board } = resolved;
  if (board.placement.kind === "beside") {
    // A board beside the breadboard (the Uno): its own words from its board file.
    const t = board.steps!.place;
    steps.push({ kind: "place-pico", title: t.title, text: t.text, why: t.why, ...(t.tip ? { tip: t.tip } : {}), focus: boardFocus(board, t.focusHoles ?? []) });
  } else steps.push({
    kind: "place-pico",
    title: "Insert the Pico 2 W",
    text: "Press the Pico across the center channel with its USB connector toward row 1. Pin 1 goes into hole 1c and pin 40 into hole 1h, so the pins fill rows 1-20 in columns c and h.",
    why: "Each Pico pin now sits in its own breadboard row, so a wire plugged into that row connects to that pin. The channel keeps the two sides apart.",
    tip: "Press gently and evenly on both edges until the header sits flat on the breadboard.",
    focus: { holes: ["1c", "20h"], rails: [] },
  });

  // Beside the breadboard (the Uno) the parts are placed in breadboard order, first row first.
  const placing = board.placement.kind === "beside" ? [...resolved.parts].sort((a, b) => Math.min(...Object.values(a.legs).map((h) => h.row)) - Math.min(...Object.values(b.legs).map((h) => h.row))) : resolved.parts;
  for (const part of placing) {
    const t = partText(part, board);
    steps.push({ kind: "place-part", ...t, why: partWhy(resolved, part), partRef: part.ref, focus: { holes: Object.values(part.legs).map(holeKey), rails: [] } });
  }

  const wires = resolved.wires
    .map((w) => ({ w, wire: build.wires[w.index]!, role: wireRole(resolved, w.ends) }))
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.w.index - b.w.index);

  for (const { w, wire, role } of wires) {
    const rowOf = (e: ResolvedEnd) => (e.kind === "hole" ? e.hole.row : e.kind === "rail" ? e.row : undefined);
    const [a, b] = w.ends;
    const color = wire.color ?? defaultColor(role);
    const holes = w.ends.flatMap((e) => (e.kind === "hole" ? [holeKey(e.hole)] : []));
    steps.push({
      kind: "wire",
      title: `${capitalize(color)} wire (${ROLE_TEXT[role]})`,
      text: `Take a ${color} jumper wire. Plug one end into ${describeEnd(resolved, a, rowOf(b))}. Plug the other end into ${describeEnd(resolved, b, rowOf(a))}.`,
      why: wireWhy(resolved, build, w.ends),
      dsl: formatWire(wire),
      wireIndex: w.index,
      wireRole: role,
      focus: { holes, rails: w.ends.flatMap((e) => (e.kind === "rail" ? [e.rail] : [])), ...socketFocus(w.ends) },
    });
  }

  steps.push({
    kind: "usb",
    title: "Check, then plug in USB",
    text: board.placement.kind === "beside" ? board.steps!.usb.text : "Compare your board with the 3D view one more time. If every wire matches, plug the USB cable into the Pico. Power always goes in last.",
    why: "Power goes in last, so a misplaced wire can't cause a short while you're still building. BreadPilot checked the wiring it drew, not your real board, so this last look is yours.",
    tip: "If anything gets hot or smells, unplug the USB cable right away.",
    focus: boardFocus(board, ["1c", "1h"]),
  });

  return steps.map((s, index) => ({ index, ...s }));
}

export function defaultColor(role: WireRole): string {
  return role === "ground" ? "black" : role === "power" ? "red" : "yellow";
}

/**
 * JSON with object keys sorted, so equal data gives equal text whatever order its keys are in.
 * Stored projects come back from Postgres JSONB with their keys re-ordered (11/11/2026: a stored
 * display and knob looked "changed" and the power switch refused every stored project).
 */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

const partKey = (p: Build["parts"][number]) => canonicalJson([p.ref, p.type, p.legs, p.props ?? {}]);
const wireKey = (w: Build["wires"][number]) => `${formatWire(w)} ${w.color ?? ""}`;

/**
 * M9: the steps for changing a built project from `before` to `after`, so the user only redoes what
 * changed: unplug USB, take out the wires and parts that go (or move), place the new or changed
 * parts, plug in the new wires, then USB. Parts and wires that stay the same get no step. The place
 * and wire steps are the same ones buildSteps writes for `after`; the removal steps describe
 * `before`'s holes. An empty list means the wiring didn't change (only the code did).
 */
export function changeSteps(before: Build, after: Build): BuildStep[] {
  const oldParts = new Set(before.parts.map(partKey));
  const newParts = new Set(after.parts.map(partKey));
  const oldWires = new Set(before.wires.map(wireKey));
  const newWires = new Set(after.wires.map(wireKey));
  const goneParts = before.parts.filter((p) => !newParts.has(partKey(p)));
  const goneWires = before.wires.map((w, i) => ({ w, i })).filter(({ w }) => !newWires.has(wireKey(w)));
  const addedParts = new Set(after.parts.filter((p) => !oldParts.has(partKey(p))).map((p) => p.ref));
  const addedWires = new Set(after.wires.map((w, i) => ({ w, i })).filter(({ w }) => !oldWires.has(wireKey(w))).map(({ i }) => i));
  if (!goneParts.length && !goneWires.length && !addedParts.size && !addedWires.size) return [];

  const { resolved: old } = resolveBuild(before);
  if (!old) throw new StepsError(validateBuild(before).issues);
  const full = buildSteps(after);
  const stillThere = new Set(after.parts.map((p) => p.ref));
  const steps: Omit<BuildStep, "index">[] = [];
  steps.push({
    kind: "unplug",
    title: "Unplug the USB cable",
    text: old.board.placement.kind === "beside" ? old.board.steps!.unplug.text : "Unplug the USB cable from the Pico before you change anything on the breadboard.",
    why: "With the power off, a wire in the wrong hole for a moment can't cause a short.",
    focus: boardFocus(old.board, ["1c", "1h"]),
  });

  // Wires first (a part with wires still in it is hard to pull out), then the parts.
  const rowOf = (e: ResolvedEnd) => (e.kind === "hole" ? e.hole.row : e.kind === "rail" ? e.row : undefined);
  for (const { i } of goneWires) {
    const rw = old.wires.find((x) => x.index === i);
    if (!rw) continue;
    const wire = before.wires[i]!;
    const role = wireRole(old, rw.ends);
    const color = wire.color ?? defaultColor(role);
    const [a, b] = rw.ends;
    // The part whose leg shares a row strip with the wire's end (wires go next to a leg, not into it).
    const owner = rw.ends.flatMap((e) => (e.kind === "hole" ? old.parts.filter((p) => Object.values(p.legs).some((h) => stripOfHole(h) === stripOfHole(e.hole))).map((p) => p.ref) : []))[0];
    steps.push({
      kind: "remove-wire",
      title: `Remove the ${color} wire`,
      text: `Unplug the ${color} wire that goes from ${describeEnd(old, a, rowOf(b))} to ${describeEnd(old, b, rowOf(a))}, and put it aside.`,
      why: owner && !stillThere.has(owner) ? `It belonged to ${owner}, which the changed project doesn't use any more.` : "The changed project doesn't need this connection; a new wire goes where it's needed.",
      dsl: formatWire(wire),
      removedWire: i,
      wireRole: role,
      focus: { holes: rw.ends.flatMap((e) => (e.kind === "hole" ? [holeKey(e.hole)] : [])), rails: rw.ends.flatMap((e) => (e.kind === "rail" ? [e.rail] : [])), ...socketFocus(rw.ends) },
    });
  }
  for (const part of goneParts) {
    const rp = old.parts.find((x) => x.ref === part.ref);
    if (!rp) continue;
    const holes = Object.values(rp.legs).map(holeKey);
    const moves = stillThere.has(part.ref);
    steps.push({
      kind: "remove-part",
      title: `Take out ${part.ref} (${rp.def.name})`,
      text: `Pull ${rp.def.name} ${part.ref} out of hole${holes.length > 1 ? "s" : ""} ${holes.join(", ")}.`,
      why: moves ? `${part.ref} changes: the next steps put it back in its new form or place.` : `The changed project doesn't use ${part.ref} any more.`,
      partRef: part.ref,
      focus: { holes, rails: [] },
    });
  }

  for (const st of full) {
    if (st.kind === "place-part" && st.partRef && addedParts.has(st.partRef)) steps.push(st);
  }
  for (const st of full) {
    if (st.kind === "wire" && st.wireIndex !== undefined && addedWires.has(st.wireIndex)) steps.push(st);
  }
  steps.push({
    kind: "usb",
    title: "Check, then plug in USB",
    text: "Compare your board with the 3D view. If every part and wire matches, plug the USB cable back in.",
    why: "Power goes in last, so a misplaced wire can't cause a short while you're still changing the board. BreadPilot checked the wiring it drew, not your real board, so this last look is yours.",
    tip: "If anything gets hot or smells, unplug the USB cable right away.",
    focus: boardFocus(old.board, ["1c", "1h"]),
  });
  // Steps copied from buildSteps(after) carry their old position; number them for this list.
  return steps.map((st, index) => ({ ...st, index }));
}
