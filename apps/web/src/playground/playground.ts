// 20.6c: the Playground. The learner builds a circuit by hand at the learning table: picks a part
// from the tray and clicks where it goes, draws wires with two clicks, removes what they don't want.
// After every change the real validator checks the circuit and its findings are shown as lessons.
// Pure functions over a Build, so every rule is tested without a browser (test/playground.test.ts).
//
// How a part goes in: a part with two legs (LED, resistor) is placed leg by leg, one click per leg,
// as a real one is bent into any two holes (so an LED can go in backwards, and the validator says
// so). A part with more legs goes in with one click: its legs keep the spacing of the part's layout
// template (parts/<id>/layout.json), the clicked hole taking the first leg, mirrored on the left half.
//
// The pins have no code yet (code comes with 20.6d), so each wired GPIO is given the role its parts
// need (an LED's path: output; a button: input with pull-up; a knob's wiper: analog input; a
// display's SDA/SCL: I2C), the same roles the layout engine gives. The learner sees these roles.
import {
  BREADBOARD,
  buildNets,
  checkCode,
  formatWire,
  getBoard,
  getComponent,
  holeKey,
  isBlockedByBoard,
  parseHole,
  PACKS,
  PICO_2_W,
  resolveBuild,
  UNO_R3,
  validateBuild,
  type Board,
  type Build,
  type CodeCheckReport,
  type Column,
  type ComponentDef,
  type GpioMode,
  type Issue,
  type Part,
  type Wire,
} from "@breadpilot/circuit-core";
import { i2cSetup } from "@breadpilot/circuit-core";
import { targetToEndpoint } from "../tutorial/engine";
import { targetKey, type Target } from "../scene/targets";
import { arduinoStarter } from "../run/uno";

export const EMPTY_BUILD: Build = { boardId: PICO_2_W.id, parts: [], wires: [], gpioModes: {} };
/** An empty board of this kind (M22: the Playground builds on the board picked in the room). */
export const emptyBuild = (boardId: string): Build => (boardId === PICO_2_W.id ? EMPTY_BUILD : { ...EMPTY_BUILD, boardId });
/** The build's board (the Pico for a build that names none it knows). */
export const boardOf = (build: Build): Board => getBoard(build.boardId) ?? PICO_2_W;
const isUno = (build: Build) => boardOf(build).codeLanguage === "arduino-cpp";

/** The parts of the course 1 lessons, the tray's default. */
export const COURSE_PARTS = ["led-5mm", "resistor", "button-6mm", "potentiometer", "passive-buzzer", "oled-sh1106-i2c", "dht11"];
/** The parts checked on the Arduino Uno R3's 5 V so far (M22): the Uno's tray. */
export const UNO_PARTS = ["led-5mm", "resistor", "button-6mm", "potentiometer"];
export const trayOf = (build: Build): string[] => (isUno(build) ? UNO_PARTS : COURSE_PARTS);

/** Resistor values a learner can pick (ohms): the ones the lessons use, and the usual neighbours. */
export const RESISTOR_OHMS = [100, 220, 330, 1000, 4700, 10000];

const COLS = BREADBOARD.columns;
const LEFT = BREADBOARD.strips.L;
const half = (c: Column) => (LEFT.includes(c) ? "L" : "R");
/** The same column on the other half (a ↔ j, e ↔ f). */
const mirror = (c: Column): Column => COLS[COLS.length - 1 - COLS.indexOf(c)]!;

export type Result = { ok: true; build: Build; message: string } | { ok: false; message: string };

// ---------- Parts ----------

export const defOf = (type: string): ComponentDef | undefined => getComponent(type) ?? undefined;
/** Placed leg by leg (two legs), or in one click with its template's spacing. */
export const legByLeg = (type: string) => (defOf(type)?.legs.length ?? 0) === 2;

/** The leg spacing of a part: [row offset, column] per leg, from the first layout template that has it. */
export function footprint(type: string): Record<string, [number, Column]> | null {
  for (const pack of PACKS) {
    for (const p of pack.layout?.parts ?? []) {
      const t = p.type === "self" ? pack.part.id : p.type;
      if (t !== type) continue;
      const rows = Object.values(p.legs).map(([r]) => r);
      const top = Math.min(...rows);
      return Object.fromEntries(Object.entries(p.legs).map(([leg, [r, c]]) => [leg, [r - top, c]]));
    }
  }
  return null;
}

/** The designator prefix ("LED", "R", "BTN") from the part's layout template. */
export function refPrefix(type: string): string {
  for (const pack of PACKS) for (const p of pack.layout?.parts ?? []) if ((p.type === "self" ? pack.part.id : p.type) === type) return p.ref;
  return "U";
}

export function nextRef(build: Build, type: string): string {
  const prefix = refPrefix(type);
  const used = new Set(build.parts.map((p) => p.ref));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** Where each leg of a one-click part goes when its first leg takes `hole` ("30j"), or why it can't. */
export function legsAt(type: string, hole: string): Record<string, string> | string {
  const fp = footprint(type);
  const m = /^(\d{1,2})([a-j])$/.exec(hole);
  if (!fp || !m) return "That isn't a hole of the breadboard.";
  const row = Number(m[1]);
  const col = m[2] as Column;
  const entries = Object.entries(fp);
  const halves = new Set(entries.map(([, [, c]]) => half(c)));
  // The first leg: the top row, first in the template.
  const [, [, firstCol]] = entries.reduce((a, b) => (b[1][0] < a[1][0] ? b : a));
  const out: Record<string, string> = {};
  for (const [leg, [r, c]] of entries) {
    let to = c;
    if (halves.size === 1) {
      // Kept on one half: mirrored to the clicked half, then moved so the first leg is in the clicked column.
      const flip = half(firstCol) !== half(col);
      const base = flip ? mirror(firstCol) : firstCol;
      const own = flip ? mirror(c) : c;
      const i = COLS.indexOf(own) + COLS.indexOf(col) - COLS.indexOf(base);
      const next = COLS[i];
      if (!next || half(next) !== half(col)) return "It doesn't fit there: its legs would go past the edge of that half. Try a column nearer the middle.";
      to = next;
    }
    const at = row + r;
    if (at > BREADBOARD.rows) return "It doesn't fit there: its legs would go past the bottom of the board.";
    out[leg] = `${at}${to}`;
  }
  return out;
}

/** Why a part's leg can't go into this hole (under the Pico, taken), or null when it can. */
export function holeProblem(build: Build, key: string): string | null {
  const hole = parseHole(key);
  if (!hole) return "That isn't a hole of the breadboard.";
  if (isBlockedByBoard(boardOf(build), hole)) return `Hole ${key} is under the Pico board, so a leg can't go there.`;
  const part = build.parts.find((p) => Object.values(p.legs).includes(key));
  if (part) return `Hole ${key} already holds ${part.ref}. Each leg needs its own hole.`;
  const { resolved } = resolveBuild({ ...build, gpioModes: {} });
  const taken = resolved?.wires.some((w) => w.ends.some((e) => e.kind === "hole" && holeKey(e.hole) === key));
  return taken ? `Hole ${key} already holds a wire. Each leg needs its own hole.` : null;
}

/** The new part's own problems from the resolver (a hole taken, under the Pico), as one message. */
function placeProblem(build: Build, ref: string): string | null {
  const issue = resolveBuild(build).issues.find((i) => i.parts?.includes(ref));
  return issue ? issue.message : null;
}

/** Puts a part on the board with its legs in these holes. */
export function addPart(build: Build, type: string, legs: Record<string, string>, props?: Part["props"]): Result {
  const def = defOf(type);
  if (!def) return { ok: false, message: `There's no part called "${type}".` };
  const ref = nextRef(build, type);
  const part: Part = { ref, type, legs, ...(props && Object.keys(props).length ? { props } : {}) };
  const next = { ...build, parts: [...build.parts, part] };
  const problem = placeProblem(next, ref);
  if (problem) return { ok: false, message: problem };
  return { ok: true, build: next, message: `${ref} is on the board.` };
}

// ---------- Wires ----------

const pinsOfType = (board: Board, type: string) => new Set(board.pins.filter((p) => p.type === type).map((p) => p.phys));
const GROUND_PINS = { [PICO_2_W.id]: pinsOfType(PICO_2_W, "ground"), [UNO_R3.id]: pinsOfType(UNO_R3, "ground") } as Record<string, Set<number>>;
const POWER_PINS = { [PICO_2_W.id]: pinsOfType(PICO_2_W, "power"), [UNO_R3.id]: pinsOfType(UNO_R3, "power") } as Record<string, Set<number>>;
const SIGNAL_COLORS = ["yellow", "green", "blue", "orange", "white", "purple"];

/** A wire's colour by what it carries, the way the guided builds colour them: GND black, power red. */
export function wireColor(build: Build, a: Target, b: Target): string {
  const is = (t: Target, pins: Set<number>, rail: "+" | "-") => (t.kind === "pin" && pins.has(t.phys)) || (t.kind === "rail" && t.rail.endsWith(rail));
  const ground = GROUND_PINS[build.boardId] ?? pinsOfType(boardOf(build), "ground");
  const power = POWER_PINS[build.boardId] ?? pinsOfType(boardOf(build), "power");
  if (is(a, ground, "-") || is(b, ground, "-")) return "black";
  if (is(a, power, "+") || is(b, power, "+")) return "red";
  const signals = build.wires.filter((w) => w.color && SIGNAL_COLORS.includes(w.color)).length;
  return SIGNAL_COLORS[signals % SIGNAL_COLORS.length]!;
}

export function addWire(build: Build, a: Target, b: Target): Result {
  if (targetKey(a) === targetKey(b)) return { ok: false, message: "Both ends are in the same place. Click another hole, pin or rail for the other end." };
  const wire: Wire = { from: targetToEndpoint(a, boardOf(build)), to: targetToEndpoint(b, boardOf(build)), color: wireColor(build, a, b) };
  const next = { ...build, wires: [...build.wires, wire] };
  const index = next.wires.length - 1;
  const issue = resolveBuild(next).issues.find((i) => i.wires?.includes(index));
  if (issue) return { ok: false, message: issue.message };
  return { ok: true, build: next, message: `Wire ${formatWire(wire)} is in.` };
}

// ---------- Removing ----------

export function removePart(build: Build, ref: string): Result {
  if (!build.parts.some((p) => p.ref === ref)) return { ok: false, message: `There's no ${ref} on the board.` };
  return { ok: true, build: { ...build, parts: build.parts.filter((p) => p.ref !== ref) }, message: `${ref} is off the board.` };
}

export function removeWire(build: Build, index: number): Result {
  if (!build.wires[index]) return { ok: false, message: "That wire isn't on the board." };
  return { ok: true, build: { ...build, wires: build.wires.filter((_, i) => i !== index) }, message: "The wire is out." };
}

// ---------- What the pins do ----------

export interface PinRole {
  gpio: string;
  mode: GpioMode;
  /** Why, in words: "it drives LED1's path". */
  why: string;
}

/**
 * The role each wired GPIO gets from what is on its net (no code yet). Every switch is open: a
 * button's leg on the pin is what makes it an input with pull-up.
 */
export function pinRoles(build: Build): PinRole[] {
  const { resolved } = resolveBuild({ ...build, gpioModes: {} });
  if (!resolved) return [];
  const nets = buildNets(resolved);
  const out: PinRole[] = [];
  for (const pin of resolved.board.pins) {
    if (pin.type !== "gpio" || pin.gpio === undefined) continue;
    const net = nets.pinNet(pin.phys);
    // Only pins with a wire (a pin's own strip holds the Pico's leg, nothing else).
    if (net.wires.length === 0 && net.legs.length === 0) continue;
    const name = pin.name;
    const legs = net.legs;
    const bus = (signal: "sda" | "scl") => {
      const fn = (pin.functions ?? []).find((f) => new RegExp(`^I2C\\d_${signal.toUpperCase()}$`).test(f));
      return fn ? (`i2c${fn[3]}_${signal}` as GpioMode) : null;
    };
    const kinds = (k: string) => legs.find((l) => l.leg.kind === k);
    const sda = kinds("i2c_sda");
    const scl = kinds("i2c_scl");
    const analog = kinds("analog_out");
    const moduleOut = kinds("digital_out");
    const moduleIn = kinds("digital_in");
    const sw = legs.find((l) => l.part.def.elements.some((e) => e.kind === "switch" && (e.a === l.leg.id || e.b === l.leg.id)));
    let role: PinRole | null = null;
    if (sda) role = { gpio: name, mode: bus("sda") ?? "in", why: `${sda.part.ref}'s SDA line (I2C data)` };
    else if (scl) role = { gpio: name, mode: bus("scl") ?? "in", why: `${scl.part.ref}'s SCL line (I2C clock)` };
    else if (analog) role = { gpio: name, mode: "adc", why: `reads ${analog.part.ref}'s ${analog.leg.label} as a number` };
    else if (moduleOut) role = { gpio: name, mode: "in", why: `reads ${moduleOut.part.ref}'s output` };
    else if (sw) role = { gpio: name, mode: "in_pullup", why: `reads ${sw.part.ref} (pull-up: 1 when open, 0 when pressed)` };
    else if (moduleIn) role = { gpio: name, mode: moduleIn.part.def.id === "passive-buzzer" ? "pwm" : "out", why: `switches ${moduleIn.part.ref}` };
    else if (legs.length) role = { gpio: name, mode: "out", why: `drives ${[...new Set(legs.map((l) => l.part.ref))].join(" and ")}` };
    else role = { gpio: name, mode: "out", why: "an output (its wire leads to no part)" };
    out.push(role);
  }
  return out;
}

/** The build with its pins' roles, as the validator and the scene see it. */
export const withRoles = (build: Build): Build => ({ ...build, gpioModes: Object.fromEntries(pinRoles(build).map((r) => [r.gpio, r.mode])) });

// ---------- Checking, as lessons ----------

/** The lesson of course 1 that teaches what an issue is about, by its code. */
const LESSON_OF: Record<string, string> = {
  E001: "01-led",
  E003: "01-led",
  E004: "01-led",
  W009: "01-led",
  W003: "03-button",
  E008: "04-knob",
  E015: "06-oled",
  E014: "06-oled",
  W012: "07-dht11",
};
/** Otherwise (a part not connected, a part in a wrong place): the lesson that brings in the part. */
const LESSON_OF_PART: Record<string, string> = {
  "led-5mm": "01-led",
  resistor: "01-led",
  "button-6mm": "03-button",
  potentiometer: "04-knob",
  "passive-buzzer": "05-pwm",
  "oled-sh1106-i2c": "06-oled",
  dht11: "07-dht11",
};

export function lessonFor(issue: Issue, build: Build): string | undefined {
  // Course 1 teaches the Pico; the Uno has no course in the app yet.
  if (isUno(build)) return undefined;
  if (LESSON_OF[issue.code]) return LESSON_OF[issue.code];
  for (const ref of issue.parts ?? []) {
    const type = build.parts.find((p) => p.ref === ref)?.type;
    if (type && LESSON_OF_PART[type]) return LESSON_OF_PART[type];
  }
  return undefined;
}

export interface Finding {
  issue: Issue;
  /** The course-1 lesson id that teaches it, when there is one. */
  lesson?: string;
}

export function check(build: Build): { findings: Finding[]; errors: number; warnings: number } {
  const report = validateBuild(withRoles(build));
  // A board with nothing on it has nothing to say yet.
  const findings = build.parts.length || build.wires.length ? report.issues.map((issue) => {
        const lesson = lessonFor(issue, build);
        return { issue, ...(lesson ? { lesson } : {}) };
      }) : [];
  return { findings, errors: findings.filter((f) => f.issue.severity === "error").length, warnings: findings.filter((f) => f.issue.severity === "warning").length };
}

// ---------- Code (20.6d) ----------

const rolesCache = new WeakMap<Build, Build>();
/** withRoles, the same object for the same circuit (a run knows its circuit by identity). */
export function circuitOf(build: Build): Build {
  let b = rolesCache.get(build);
  if (!b) rolesCache.set(build, (b = withRoles(build)));
  return b;
}

/**
 * A first program for the circuit: each wired pin set up for its role, and an empty main loop. The
 * learner fills in what the circuit should do.
 */
export function starterCode(build: Build): string {
  // The Uno's language: an Arduino C++ sketch with each wired pin set up (M22).
  if (isUno(build)) return arduinoStarter(withRoles(build));
  const roles = pinRoles(build);
  const modes = Object.fromEntries(roles.map((r) => [r.gpio, r.mode]));
  const names = new Set<string>();
  const lines: string[] = [];
  const buses = new Set<string>();
  for (const r of roles) {
    const n = Number(r.gpio.slice(2));
    const i2c = /^i2c(\d)_/.exec(r.mode);
    if (i2c) {
      if (buses.has(i2c[1]!)) continue;
      buses.add(i2c[1]!);
      const setup = i2cSetup(modes, i2c[1]!);
      if (!setup) continue;
      names.add("I2C").add("Pin");
      lines.push(`# I2C${i2c[1]}: ${r.why}`, `i2c${i2c[1]} = ${setup}`);
      continue;
    }
    const make: Record<string, string> = {
      out: `Pin(${n}, Pin.OUT)`,
      pwm: `PWM(Pin(${n}))`,
      in: `Pin(${n}, Pin.IN)`,
      in_pullup: `Pin(${n}, Pin.IN, Pin.PULL_UP)`,
      in_pulldown: `Pin(${n}, Pin.IN, Pin.PULL_DOWN)`,
      adc: `ADC(${n})`,
    };
    const expr = make[r.mode];
    if (!expr) continue;
    for (const fn of ["Pin", "PWM", "ADC"]) if (expr.includes(`${fn}(`)) names.add(fn);
    lines.push(`# ${r.gpio}: ${r.why}`, `gp${n} = ${expr}`);
  }
  // A display on an I2C bus is set up with its driver (the screen stays dark otherwise).
  const drivers: string[] = [];
  const loop: string[] = [];
  const bus = [...buses][0];
  for (const type of new Set(build.parts.map((p) => p.type))) {
    const pack = PACKS.find((p) => p.part.id === type);
    const d = pack?.code?.display;
    if (!d || !pack?.driver || bus === undefined) continue;
    drivers.push(`from ${pack.driver.module} import ${d.class}`);
    lines.push(`${d.var} = ${d.class}(${d.width}, ${d.height}, i2c${bus})`);
    loop.push(`    ${d.var}.fill(0)`, `    ${d.var}.text("Hello", 0, 0)`, `    ${d.var}.show()`);
  }
  const imports = ["Pin", "PWM", "ADC", "I2C"].filter((f) => names.has(f));
  return [
    ...(imports.length ? [`from machine import ${imports.join(", ")}`] : []),
    ...drivers,
    "import time",
    "",
    ...(lines.length ? [...lines, ""] : ["# Wire a part to a Pico pin first: its setup line appears here.", ""]),
    "while True:",
    "    # What should the circuit do? Write it here.",
    ...loop,
    "    time.sleep(0.1)",
    "",
  ].join("\n");
}

/**
 * The code checker on the hand-built circuit (its pins' roles are what the code must match). A
 * wired pin the program doesn't use yet is only a warning here: the learner is still writing it,
 * and an unused pin harms nothing.
 */
export function codeCheck(code: string, build: Build): CodeCheckReport {
  const r = checkCode(code, circuitOf(build), boardOf(build));
  // C006 (Pico) and its Arduino twin: a wired pin the program doesn't use yet.
  const issues = r.issues.map((i) => (i.code === "C006" || i.code === UNUSED_PIN_ARDUINO ? { ...i, severity: "warning" as const } : i));
  return { ...r, issues, ok: !issues.some((i) => i.severity === "error") };
}

/** The Arduino checker's "a wired pin the sketch never uses" code (a warning already; listed for clarity). */
const UNUSED_PIN_ARDUINO = "A016";

/** Why the program can't run yet (nothing unsafe is ever run), or null when it can. */
export function runBlocked(build: Build, code: string): string | null {
  if (!build.parts.length) return "Put some parts on the board and wire them first.";
  if (check(build).errors) return "The circuit isn't safe yet: fix the problems marked Unsafe first.";
  if (!codeCheck(code, build).ok) return "Fix the problems in the code first.";
  return null;
}
