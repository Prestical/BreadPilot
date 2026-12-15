// The Arduino C++ checker (M22 U4): reads a beginner's sketch at the token level (no C++ parser) and compares the pins it uses with the build's wiring, in plain words, before anything is compiled.
import { buildNets } from "./netlist";
import { resolveBuild } from "./resolve";
import { checkMicroPython, type CodeCheckReport, type CodeIssue } from "./codecheck";
import type { Board, BoardPin, Build } from "./types";

// ---------- Its messages: plain English, with {places}, ".one"/".other" by `count`, and lists ----------

/** Every message the checker gives. Code A001-A017 (C001-C014 are the MicroPython checker's). */
const EN: Record<string, string> = {
  "code.A001.reads": "reads {pin}, but nothing is wired to {pin} in this build. {wired}",
  "code.A001.uses": "uses {pin}, but nothing is wired to {pin} in this build. {wired}",
  "code.A002": "the {board} has no pin {v}. Its pins are 0-13 and A0-A5.",
  "code.A003.cant": "analogRead({arg}) can't read {pin}: only {analog} are analog inputs.",
  "code.A003.channel": "analogRead({v}) reads {pin} (analogRead counts the analog pins 0-5), not D{v}. Write analogRead({pin}) so it is clear.",
  "code.A004": "writes to {pin}, but the sketch never calls pinMode({word}, OUTPUT). Without it, HIGH only turns on the 20-50 kΩ pull-up, so an LED barely glows. Add the pinMode line to setup().",
  "code.A005": "drives {pin} as an output, but {pin} is wired as {mode}{who}. {why} Read it instead: pinMode({word}, {input}).",
  "code.A005.button": "When {who} is pressed, a HIGH output is shorted to GND, more current than the pin may give.",
  "code.A005.knob": "An output on the knob's middle leg fights the knob, and at its ends it is a short to 5V or GND.",
  "code.A006": "reads {pin}{who} with digitalRead(), but the sketch dims that pin with analogWrite(): the reading is HIGH or LOW at random and stops the dimming. Remember on or off in a variable instead: bool ledOn = false; then ledOn = !ledOn;",
  "code.A007": "sets {pin} as {mode}, but it's wired as {wired}{who}. As an input it can't switch the part on. Use pinMode({word}, OUTPUT).",
  "code.A007.who": "sets {pin} as {mode}, but it's wired as {wired}{who}. As an input it can't switch {target} on. Use pinMode({word}, OUTPUT).",
  "code.A008": "{pin} has no PWM, so analogWrite() on it is only fully off (below 128) or fully on. The {board}'s PWM pins are {pwm} (marked ~ on the board).",
  "code.A009": "sets {pin} as INPUT without the pull-up, but nothing else pulls it up: while {target} is not pressed the pin floats and reads HIGH and LOW at random. Use INPUT_PULLUP.",
  "code.A010.analog": "the checker can't tell which analog pin \"{arg}\" is. Use A0-A5.",
  "code.A010.port": "uses the port register {reg}, which switches pins without naming them, so the checker can't tell which pins it changes. Use pinMode() and digitalWrite() with the pin's number.",
  "code.A010.pin": "the checker can't tell which pin \"{arg}\" is. Use a number (2), A0-A5, or a name set once at the top (const int LED = 2;).",
  "code.A011.analog": "reads {pin} with analogRead(), but it's wired as {mode}{who}.",
  "code.A011.knob": "reads the knob on {pin} with digitalRead(), which only gives HIGH or LOW. analogRead({pin}) gives 0-1023.",
  "code.A012.loop": "The sketch has no loop() function. Every Arduino sketch needs \"void loop() { … }\": it runs again and again after setup().",
  "code.A012.setup": "The sketch has no setup() function. Every Arduino sketch needs \"void setup() { … }\": it runs once at the start.",
  "code.A013": "\"{wrong}\" should be written \"{right}\". C++ tells capital and small letters apart, so \"{wrong}\" is a name the {board} doesn't know.",
  "code.A014": "doesn't end with \";\". In C++ every instruction ends with a semicolon: write \"{fixed}\".",
  "code.A015.one": "starts Serial, which uses {pins} to talk to the computer, but {pins} is wired to a part. Move the part to another pin.",
  "code.A015.other": "starts Serial, which uses {pins} to talk to the computer, but {pins} are wired to a part. Move the part to another pin.",
  "code.A016.one": "{pin} is wired{to} as {mode}, but the program never uses {pin}, so {target} does nothing.",
  "code.A016.other": "{pin} is wired{to} as {mode}, but the program never uses {pin}, so {target} do nothing.",
  "code.A018": "uses Serial, but the sketch never starts it, so no text reaches the computer. Add Serial.begin(9600); to setup().",
  "code.A017.one": "delay({v}) waits {v} millisecond (thousandths of a second), too short to see. For {v} second write delay({ms}).",
  "code.A017.other": "delay({v}) waits {v} milliseconds (thousandths of a second), too short to see. For {v} seconds write delay({ms}).",
  "code.alsoOn.one": "{text} (Also on line {lines}.)",
  "code.alsoOn.other": "{text} (Also on lines {lines}.)",
  "code.atLine": "Line {line}: {text}",
  "code.atLineThen": "Line {line} {text}",
  "code.mode.adc": "an analog input",
  "code.mode.in": "an input",
  "code.mode.in_pulldown": "an input with pull-down",
  "code.mode.in_pullup": "an input with pull-up",
  "code.mode.out": "an output",
  "code.mode.pwm": "a PWM output",
  "code.pinN": "pin {v}",
  "code.thatPart": "that part",
  "code.theButton": "the button",
  "code.toWho": " to {who}",
  "code.who": " ({who})",
  "code.wired": "Wired pins: {pins}.",
  "code.wiredNone": "Nothing is wired to the {board}'s pins in this build.",
  "code.wiredPin": "{pin} ({mode})",
  "code.wiredPinPart": "{pin} ({mode}, {part})",
  "list.and": "and",
  "list.or": "or",
};

type Value = string | number | Msg | List;
type Values = Record<string, Value>;
interface Msg {
  key: string;
  values?: Values;
}
interface List {
  list: Value[];
  last: "and" | "or" | "comma";
}
const msg = (key: string, values?: Values): Msg => (values ? { key, values } : { key });
const list = (items: Value[], last: List["last"] = "and"): List => ({ list: items, last });
const numberText = (n: number) => String(Math.round(n * 1000) / 1000);
function valueText(v: Value): string {
  if (typeof v === "number") return numberText(v);
  if (typeof v === "string") return v;
  if ("list" in v) {
    const items = v.list.map(valueText);
    if (items.length < 2 || v.last === "comma") return items.join(", ");
    return `${items.slice(0, -1).join(", ")} ${EN[`list.${v.last}`]} ${items.at(-1)}`;
  }
  return render("en", v);
}
/** A message in English; with a number `count`, its ".one" form for 1 and ".other" otherwise. */
function render(_lang: "en", m: Msg): string {
  const count = m.values?.count;
  const text = (typeof count === "number" ? (count === 1 ? EN[`${m.key}.one`] : undefined) ?? EN[`${m.key}.other`] : undefined) ?? EN[m.key] ?? m.key;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = m.values?.[name];
    return v === undefined ? whole : valueText(v);
  });
}

// ---------- Reading the sketch ----------

/** Comments, strings and character literals blanked to spaces (newlines and preprocessor lines kept), same length as the source. */
export function blankCpp(src: string): string {
  const out = src.split("");
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      blank(i + 1, Math.min(k, src.length));
      i = k + 1;
    } else i++;
  }
  return out.join("");
}

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

/** A call found in the sketch: its name, its top-level arguments (source text) and where it is. */
interface Call {
  fn: string;
  args: string[];
  line: number;
  at: number;
}

/** The arguments of the call whose "(" is at `open`, split at top-level commas, and the index of its ")". */
function argsAt(clean: string, open: number): { args: string[]; end: number } | null {
  let depth = 0;
  let start = open + 1;
  const args: string[] = [];
  for (let i = open; i < clean.length; i++) {
    const c = clean[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        const last = clean.slice(start, i).trim();
        if (last || args.length) args.push(last);
        return { args, end: i };
      }
    } else if (c === "," && depth === 1) {
      args.push(clean.slice(start, i).trim());
      start = i + 1;
    }
  }
  return null;
}

function findCalls(clean: string, names: string[]): Call[] {
  const out: Call[] = [];
  const re = new RegExp(`(?<![\\w.])(${names.map((n) => n.replace(".", "\\.")).join("|")})\\s*\\(`, "g");
  for (const m of clean.matchAll(re)) {
    const open = m.index! + m[0].length - 1;
    const a = argsAt(clean, open);
    if (a) out.push({ fn: m[1]!, args: a.args, line: lineAt(clean, m.index!), at: m.index! });
  }
  return out;
}

/** Names the sketch gives numbers: #define, constant or plain integer variables set once, and integer arrays; a name set more than once has no single value. */
interface Names {
  values: Map<string, number[]>;
  arrays: Map<string, number[]>;
  /** For-loop variables: the range they take inside the loop's text (index span). */
  loops: { name: string; values: number[]; from: number; to: number }[];
}

const INT_TYPES = "(?:const\\s+|static\\s+|volatile\\s+)*(?:unsigned\\s+|signed\\s+)?(?:int|byte|uint8_t|int8_t|uint16_t|int16_t|short|long|char|size_t|word)";

/** The end of the statement or braced block that starts at `from` (a for loop's body). */
function bodyEnd(clean: string, from: number): number {
  let i = from;
  while (i < clean.length && /\s/.test(clean[i]!)) i++;
  if (clean[i] === "{") {
    let depth = 0;
    for (; i < clean.length; i++) {
      if (clean[i] === "{") depth++;
      else if (clean[i] === "}" && --depth === 0) return i;
    }
    return clean.length;
  }
  const semi = clean.indexOf(";", i);
  return semi < 0 ? clean.length : semi;
}

function readNames(clean: string, builtins: Map<string, number>): Names {
  const values = new Map<string, number[]>();
  const arrays = new Map<string, number[]>();
  const assigned = new Map<string, number>();
  const evalInt = (text: string): number | null => {
    const t = text.trim().replace(/^\((.*)\)$/, "$1").trim();
    if (/^-?\d+$/.test(t)) return Number(t);
    if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t, 16);
    if (builtins.has(t)) return builtins.get(t)!;
    const v = values.get(t);
    if (v?.length === 1) return v[0]!;
    const m = /^(.+?)\s*([+-])\s*(\d+)$/.exec(t);
    if (m) {
      const a = evalInt(m[1]!);
      return a === null ? null : m[2] === "+" ? a + Number(m[3]) : a - Number(m[3]);
    }
    return null;
  };
  for (const m of clean.matchAll(/^[ \t]*#define\s+([A-Za-z_]\w*)\s+([^\n]+)$/gm)) {
    const v = evalInt(m[2]!);
    if (v !== null) values.set(m[1]!, [v]);
  }
  for (const m of clean.matchAll(new RegExp(`\\b${INT_TYPES}\\s+([A-Za-z_]\\w*)\\s*\\[\\s*\\w*\\s*\\]\\s*=\\s*\\{([^}]*)\\}`, "g"))) {
    const items = m[2]!.split(",").map((x) => evalInt(x));
    if (items.every((x) => x !== null)) arrays.set(m[1]!, items as number[]);
  }
  // Declarations with a value, including several in one line (int red = 2, yellow = 3;).
  for (const m of clean.matchAll(new RegExp(`\\b${INT_TYPES}\\s+([^;(){}]+);`, "g"))) {
    for (const part of m[1]!.split(",")) {
      const d = /^\s*([A-Za-z_]\w*)\s*=\s*(.+?)\s*$/.exec(part);
      if (!d) continue;
      const v = evalInt(d[2]!);
      if (v !== null) values.set(d[1]!, [v]);
      assigned.set(d[1]!, (assigned.get(d[1]!) ?? 0) + 1);
    }
  }
  // Later plain assignments (pin = 5;) make a name's value unknown, except inside for-loop headers (handled below).
  const loops: Names["loops"] = [];
  const forRe = /\bfor\s*\(/g;
  const headers: [number, number][] = [];
  const outer = new Set<string>();
  for (const m of clean.matchAll(forRe)) {
    const open = m.index! + m[0].length - 1;
    const a = argsAt(clean.replace(/;/g, ","), open);
    if (!a) continue;
    headers.push([m.index!, a.end]);
    const head = clean.slice(open + 1, a.end).split(";");
    if (head.length !== 3) continue;
    const init = new RegExp(`^\\s*(?:${INT_TYPES}\\s+)?([A-Za-z_]\\w*)\\s*=\\s*(.+)$`).exec(head[0]!);
    const cond = /^\s*([A-Za-z_]\w*)\s*(<=|<|>=|>)\s*(.+?)\s*$/.exec(head[1]!);
    const step = head[2]!.replace(/\s+/g, "");
    if (!init || !cond || init[1] !== cond[1]) continue;
    const name = init[1]!;
    // for (pin = 2; …) without a type changes the outer variable, so its single value no longer holds after the loop.
    if (!new RegExp(`^\\s*${INT_TYPES}\\s`).test(head[0]!)) outer.add(name);
    const a0 = evalInt(init[2]!);
    const b0 = evalInt(cond[3]!);
    // The step: ++/-- or += k / -= k / v = v ± k with a whole k.
    const by = new RegExp(`^(?:${name}([+-])=(\\d+)|${name}=${name}([+-])(\\d+))$`).exec(step);
    const k = step === `${name}++` || step === `++${name}` ? 1 : step === `${name}--` || step === `--${name}` ? -1 : by ? (by[1] ?? by[3]) === "+" ? Number(by[2] ?? by[4]) : -Number(by[2] ?? by[4]) : 0;
    const up = k > 0 && (cond[2] === "<=" || cond[2] === "<");
    const down = k < 0 && (cond[2] === ">=" || cond[2] === ">");
    if (a0 === null || b0 === null || (!up && !down)) continue;
    const vals: number[] = [];
    if (up) for (let v = a0; cond[2] === "<=" ? v <= b0 : v < b0; v += k) if (vals.push(v) > 64) break;
    if (down) for (let v = a0; cond[2] === ">=" ? v >= b0 : v > b0; v += k) if (vals.push(v) > 64) break;
    loops.push({ name, values: vals, from: a.end, to: bodyEnd(clean, a.end + 1) });
  }
  const inHeader = (i: number) => headers.some(([s, e]) => i >= s && i <= e);
  for (const m of clean.matchAll(/(?<![\w.=!<>])([A-Za-z_]\w*)\s*(?:=(?!=)|\+\+|--|[+-]=)/g)) {
    if (inHeader(m.index!)) continue;
    const name = m[1]!;
    if (!values.has(name)) continue;
    const declaredHere = new RegExp(`\\b${INT_TYPES}\\s+[^;]*$`).test(clean.slice(Math.max(0, m.index! - 80), m.index!));
    if (!declaredHere) values.delete(name);
  }
  for (const name of outer) values.delete(name);
  return { values, arrays, loops };
}

/** The pin numbers an argument can be at that place in the sketch; null when the checker can't tell. */
function pinValues(arg: string, at: number, names: Names, builtins: Map<string, number>): number[] | null {
  const t = arg.trim().replace(/^\((.*)\)$/, "$1").trim();
  if (/^\d+$/.test(t)) return [Number(t)];
  if (/^0x[0-9a-f]+$/i.test(t)) return [parseInt(t, 16)];
  if (builtins.has(t)) return [builtins.get(t)!];
  const loop = names.loops.filter((l) => l.name === t && at > l.from && at <= l.to).at(-1);
  if (loop) return loop.values;
  if (names.values.has(t)) return names.values.get(t)!;
  const arr = /^([A-Za-z_]\w*)\s*\[\s*(.+?)\s*\]$/.exec(t);
  if (arr && names.arrays.has(arr[1]!)) {
    const list = names.arrays.get(arr[1]!)!;
    const idx = pinValues(arr[2]!, at, names, builtins);
    return idx ? idx.flatMap((i) => (list[i] !== undefined ? [list[i]!] : [])) : list;
  }
  const sum = /^(.+?)\s*([+-])\s*(\d+)$/.exec(t);
  if (sum) {
    const a = pinValues(sum[1]!, at, names, builtins);
    return a ? a.map((v) => (sum[2] === "+" ? v + Number(sum[3]) : v - Number(sum[3]))) : null;
  }
  return null;
}

/** A C++ problem's English text, its key + values, and the same without "Line N" (for readers that show the line themselves). */
type Said = { message: string; msg: Msg; bodyMsg: Msg };
/** An issue while the checker works: its message parts kept, so "Also on lines …" can be added to the first of several. */
type Found = CodeIssue & { msg: Msg; bodyMsg: Msg };
/** A problem on a line: "Line 3: …" (sep ":") or "Line 3 uses …" (sep " "). */
function atLine(line: number, key: string, values: Values, sep: ":" | " " = ":"): Said {
  const body = msg(key, values);
  const full = msg(sep === ":" ? "code.atLine" : "code.atLineThen", { line, text: body });
  return { message: render("en", full), msg: full, bodyMsg: body };
}
/** A problem about the whole sketch (no line). */
function whole(key: string, values: Values): Said {
  const m = msg(key, values);
  return { message: render("en", m), msg: m, bodyMsg: m };
}

// ---------- Rules ----------

/** Words of the Arduino language a beginner often types with the wrong capitals. */
const KNOWN_WORDS = ["HIGH", "LOW", "OUTPUT", "INPUT", "INPUT_PULLUP", "LED_BUILTIN", "pinMode", "digitalWrite", "digitalRead", "analogWrite", "analogRead", "delay", "delayMicroseconds", "millis", "micros", "Serial", "setup", "loop", "tone", "noTone", "map", "constrain", "random", "randomSeed", "true", "false", "void", "int", "if", "else", "for", "while", "return"];

const BASE_MODES = new Set(["out", "pwm", "in", "in_pullup", "in_pulldown", "adc"]);
/** A wiring mode as words ("an input with pull-up"); a mode without words stays as written. */
const modeText = (m: string): Value => (BASE_MODES.has(m) ? msg(`code.mode.${m}`) : m);
const isInput = (m: string) => m === "in" || m === "in_pullup" || m === "in_pulldown" || m === "adc";

/** Arduino pin numbers as the core counts them: the board's gpio numbers (D2 = 2, A0 = 14). */
function pinTable(board: Board) {
  const byGpio = new Map<number, BoardPin>();
  for (const p of board.pins) if (p.type === "gpio" && p.gpio !== undefined && p.sameAs === undefined) byGpio.set(p.gpio, p);
  const builtins = new Map<string, number>();
  for (const p of byGpio.values()) {
    if (/^A\d$/.test(p.name)) builtins.set(p.name, p.gpio!);
    if (p.functions?.includes("LED_BUILTIN")) builtins.set("LED_BUILTIN", p.gpio!);
  }
  return { byGpio, builtins };
}

/** The parts wired to each board pin, by name, for the messages (["BTN1"], ["R1", "LED1"]). */
function partsAtPins(build: Build): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const { resolved } = resolveBuild({ ...build, gpioModes: {} });
  if (!resolved) return out;
  const nets = buildNets(resolved);
  for (const pin of resolved.board.pins) {
    if (pin.type !== "gpio") continue;
    const net = nets.pinNet(pin.phys);
    const refs = new Set<string>();
    for (const l of net.legs) {
      refs.add(l.part.ref);
      // An LED behind its resistor is the part the pin works.
      if (l.part.def.id === "resistor") {
        const other = Object.keys(l.part.legs).find((k) => k !== l.leg.id);
        if (other) for (const o of nets.legNet(l.part, other).legs) if (o.part.ref !== l.part.ref) refs.add(o.part.ref);
      }
    }
    if (refs.size) out.set(pin.name, [...refs]);
  }
  return out;
}

export function checkArduino(src: string, build: Build, board: Board): CodeCheckReport {
  const clean = blankCpp(src);
  const issues: Found[] = [];
  type About = { pin?: string | undefined; part?: string | undefined };
  const about = (a?: About) => ({ ...(a?.pin ? { pin: a.pin } : {}), ...(a?.part ? { part: a.part } : {}) });
  const err = (code: string, said: Said, line?: number, fix?: CodeIssue["fix"], a?: About) => issues.push({ code, severity: "error", ...said, ...(line ? { line } : {}), ...(fix ? { fix } : {}), ...about(a) });
  const warn = (code: string, said: Said, line?: number, a?: About) => issues.push({ code, severity: "warning", ...said, ...(line ? { line } : {}), ...about(a) });
  const { byGpio, builtins } = pinTable(board);
  const names = readNames(clean, builtins);
  const modes = build.gpioModes;
  const refsAt = partsAtPins(build);
  /** The parts at a pin as the `part` field names them ("R1 and LED1"). */
  const parts = new Map([...refsAt].map(([pin, refs]) => [pin, refs.join(" and ")]));
  /** The parts at a pin as a message value. */
  const whoAt = (pin: string): Value | undefined => (refsAt.has(pin) ? list(refsAt.get(pin)!) : undefined);
  /** " (R1 and LED1)" after a mode, or nothing. */
  const withWho = (pin: string): Value => (refsAt.has(pin) ? msg("code.who", { who: whoAt(pin)! }) : "");
  const B = board.shortName ?? board.name;
  const srcLines = src.split("\n");
  const cleanLines = clean.split("\n");
  const led = builtins.get("LED_BUILTIN");
  const ledPin = led !== undefined ? byGpio.get(led) : undefined;
  const wiredText = (): Msg => {
    const pins = Object.entries(modes).map(([n, m]) => (refsAt.has(n) ? msg("code.wiredPinPart", { pin: n, mode: modeText(m), part: whoAt(n)! }) : msg("code.wiredPin", { pin: n, mode: modeText(m) })));
    return pins.length ? msg("code.wired", { pins: list(pins, "comma") }) : msg("code.wiredNone", { board: B });
  };

  // A012: the two functions every sketch needs.
  for (const fn of ["setup", "loop"]) {
    if (!new RegExp(`\\bvoid\\s+${fn}\\s*\\(\\s*(void)?\\s*\\)\\s*\\{`).test(clean)) err("A012", whole(`code.A012.${fn}`, {}));
  }

  // A013: a known word with the wrong capitals, unless the sketch defines that name itself.
  const known = new Map(KNOWN_WORDS.map((w) => [w.toLowerCase(), w]));
  const declared = new Set([...names.values.keys(), ...names.arrays.keys(), ...[...clean.matchAll(/\b(?:void|int|byte|bool|float|long|char|String)\s+([A-Za-z_]\w*)/g)].map((m) => m[1]!)]);
  cleanLines.forEach((text, i) => {
    if (/^\s*#/.test(text)) return;
    for (const m of text.matchAll(/\b[A-Za-z_]\w*\b/g)) {
      const right = known.get(m[0].toLowerCase());
      if (!right || right === m[0] || declared.has(m[0])) continue;
      const fixed = srcLines[i]!.slice(0, m.index!) + right + srcLines[i]!.slice(m.index! + m[0].length);
      err("A013", atLine(i + 1, "code.A013", { wrong: m[0], right, board: B }), i + 1, { line: i + 1, write: fixed });
    }
  });

  // A014: a statement line that ends without ";" (the next line starts something new).
  let depth = 0;
  cleanLines.forEach((text, i) => {
    const t = text.trim();
    const before = depth;
    for (const c of text) depth += c === "{" ? 1 : c === "}" ? -1 : 0;
    if (!t || before < 1 || t.startsWith("#")) return;
    if (/^(if|for|while|else|switch|do|case|default)\b/.test(t) || /^\}/.test(t)) return;
    if (/[;{},(&|+\-*/=<>?:\\]$/.test(t)) return;
    const next = cleanLines.slice(i + 1).find((x) => x.trim())?.trim() ?? "}";
    if (/^[{.?:)&|+\-*/=<>,]/.test(next) && !next.startsWith("}")) return;
    if (!/[)\w\]'"]$/.test(t)) return;
    err("A014", atLine(i + 1, "code.A014", { fixed: `${srcLines[i]!.trimEnd()};` }, " "), i + 1, { line: i + 1, write: `${srcLines[i]!.trimEnd()};` });
  });

  // The pin calls.
  const calls = findCalls(clean, ["pinMode", "digitalWrite", "digitalRead", "analogWrite", "analogRead", "tone", "noTone"]);
  const setTo = new Map<string, { mode: string; line: number }[]>();
  const usedPins = new Set<string>();
  const pinOf = (call: Call, arg = 0): BoardPin[] | null => {
    const vals = pinValues(call.args[arg] ?? "", call.at, names, builtins);
    if (vals === null) {
      warn("A010", atLine(call.line, "code.A010.pin", { arg: call.args[arg] ?? "" }), call.line, { pin: call.args[arg] ?? "" });
      return null;
    }
    const out: BoardPin[] = [];
    for (const v of vals) {
      const p = byGpio.get(v);
      if (!p) err("A002", atLine(call.line, "code.A002", { board: B, v }), call.line, undefined, { pin: String(v) });
      else out.push(p);
    }
    return out;
  };

  // Each call's pins, worked out once (so a warning about a pin isn't given twice).
  const pinsOf = new Map(calls.filter((c) => c.fn !== "analogRead").map((c) => [c, pinOf(c)] as const));
  /** How the sketch writes a pin: A0-A5 by name, digital pins by number. */
  const pinWord = (p: BoardPin) => (p.name.startsWith("A") ? p.name : String(p.gpio));

  for (const call of calls.filter((c) => c.fn === "pinMode")) {
    const mode = call.args[1]?.trim();
    const pins = pinsOf.get(call);
    if (!pins) continue;
    for (const p of pins) {
      usedPins.add(p.name);
      if (mode === "OUTPUT" || mode === "INPUT" || mode === "INPUT_PULLUP") setTo.set(p.name, [...(setTo.get(p.name) ?? []), { mode, line: call.line }]);
    }
  }

  const dimmed = new Set(calls.filter((c) => c.fn === "analogWrite").flatMap((c) => (pinsOf.get(c) ?? []).map((p) => p.name)));
  for (const call of calls) {
    if (call.fn === "analogRead") continue;
    const pins = pinsOf.get(call);
    if (!pins) continue;
    for (const p of pins) {
      usedPins.add(p.name);
      const wired = modes[p.name];
      const who = parts.get(p.name);
      const whoV = whoAt(p.name);
      const drives = call.fn === "digitalWrite" || call.fn === "analogWrite" || call.fn === "tone" || (call.fn === "pinMode" && call.args[1]?.trim() === "OUTPUT");
      // A001: a pin the program uses that nothing is wired to (the board's own LED pin is fine as an output).
      if (!wired) {
        if (!(drives && p.name === ledPin?.name)) err("A001", atLine(call.line, "code.A001.uses", { pin: p.name, wired: wiredText() }, " "), call.line, undefined, { pin: p.name });
        continue;
      }
      // A005: driving a pin wired as an input (a button to GND shorts the pin when pressed; a knob's wiper fights the knob).
      if (drives && isInput(wired)) {
        const why = wired === "adc" ? msg("code.A005.knob") : msg("code.A005.button", { who: whoV ?? msg("code.theButton") });
        err("A005", atLine(call.line, "code.A005", { pin: p.name, mode: modeText(wired), who: withWho(p.name), why, word: pinWord(p), input: wired === "in_pullup" ? "INPUT_PULLUP" : "INPUT" }, " "), call.line, undefined, { pin: p.name, part: who });
        continue;
      }
      // A006: reading back a dimmed LED. An output's own level can be read (digitalWrite(p, !digitalRead(p)) is
      // valid: ATmega328P datasheet, PINxn is readable whatever DDxn is), but not on a pin analogWrite() dims:
      // the level follows the PWM, and the core's digitalRead() turns that PWM off.
      if (call.fn === "digitalRead" && !isInput(wired) && dimmed.has(p.name)) err("A006", atLine(call.line, "code.A006", { pin: p.name, who: withWho(p.name) }, " "), call.line, undefined, { pin: p.name, part: who });
      if (call.fn === "digitalRead" && wired === "adc") warn("A011", atLine(call.line, "code.A011.knob", { pin: p.name }, " "), call.line);
      // A008: analogWrite on a pin without PWM only switches fully on or off.
      if (call.fn === "analogWrite" && !p.functions?.includes("PWM")) {
        const pwm = [...byGpio.values()].filter((x) => x.functions?.includes("PWM")).map((x) => x.name);
        warn("A008", atLine(call.line, "code.A008", { pin: p.name, board: B, pwm: list(pwm, "comma") }), call.line);
      }
    }
  }

  // A007/A009: what pinMode sets against the wiring; A004: digitalWrite without pinMode(…, OUTPUT).
  for (const [name, list] of setTo) {
    const wired = modes[name];
    const who = parts.get(name);
    const whoV = whoAt(name);
    for (const { mode, line } of list) {
      if (!wired) continue;
      if ((mode === "INPUT" || mode === "INPUT_PULLUP") && !isInput(wired)) err("A007", atLine(line, whoV ? "code.A007.who" : "code.A007", { pin: name, mode, wired: modeText(wired), who: withWho(name), ...(whoV ? { target: whoV } : {}), word: pinWord(board.pins.find((x) => x.name === name)!) }, " "), line, undefined, { pin: name, part: who });
      if (mode === "INPUT" && wired === "in_pullup") warn("A009", atLine(line, "code.A009", { pin: name, target: whoV ?? msg("code.theButton") }, " "), line);
    }
  }
  for (const call of calls.filter((c) => c.fn === "digitalWrite")) {
    const vals = pinValues(call.args[0] ?? "", call.at, names, builtins) ?? [];
    for (const v of vals) {
      const p = byGpio.get(v);
      if (!p || (modes[p.name] && isInput(modes[p.name]!))) continue;
      // A pin set as an input is A007's (or A005's) to explain; A004 is for a pin never set up at all.
      if (!setTo.has(p.name)) warn("A004", atLine(call.line, "code.A004", { pin: p.name, word: pinWord(p) }, " "), call.line, { pin: p.name });
    }
  }

  // A003: analogRead takes a channel: 0-5 or A0-A5 (on the Uno analogRead(2) reads A2, not D2).
  for (const call of calls.filter((c) => c.fn === "analogRead")) {
    const vals = pinValues(call.args[0] ?? "", call.at, names, builtins);
    if (vals === null) {
      warn("A010", atLine(call.line, "code.A010.analog", { arg: call.args[0] ?? "" }), call.line);
      continue;
    }
    for (const v of vals) {
      const analog = [...byGpio.values()].filter((p) => p.functions?.some((f) => /^ADC\d+$/.test(f)));
      const byChannel = (ch: number) => analog.find((p) => p.functions!.includes(`ADC${ch}`));
      const p = byGpio.get(v)?.functions?.some((f) => /^ADC\d+$/.test(f)) ? byGpio.get(v)! : byChannel(v);
      if (!p) {
        err("A003", atLine(call.line, "code.A003.cant", { arg: call.args[0] ?? "", pin: byGpio.get(v)?.name ?? msg("code.pinN", { v }), analog: list(analog.map((x) => x.name), "comma") }), call.line);
        continue;
      }
      usedPins.add(p.name);
      if (v < 14 && /^\d+$/.test(call.args[0]!.trim())) warn("A003", atLine(call.line, "code.A003.channel", { v, pin: p.name }), call.line);
      const wired = modes[p.name];
      if (!wired) err("A001", atLine(call.line, "code.A001.reads", { pin: p.name, wired: wiredText() }, " "), call.line, undefined, { pin: p.name });
      else if (wired !== "adc") warn("A011", atLine(call.line, "code.A011.analog", { pin: p.name, mode: modeText(wired), who: withWho(p.name) }, " "), call.line);
    }
  }

  // A015: Serial uses D0 and D1 (the board file's "serial" pins).
  const serialLine = findCalls(clean, ["Serial.begin"])[0]?.line;
  if (serialLine) {
    const serialPins = board.pins.filter((p) => p.avoid === "serial" && modes[p.name]).map((p) => p.name);
    if (serialPins.length) err("A015", atLine(serialLine, "code.A015", { pins: list(serialPins), count: serialPins.length }, " "), serialLine);
  }

  // A018: Serial used but never started: the serial port is off until Serial.begin(), so nothing is sent or read.
  const serialUse = findCalls(clean, ["Serial.print", "Serial.println", "Serial.write", "Serial.read", "Serial.available", "Serial.parseInt", "Serial.readString"])[0]?.line;
  if (serialUse && !serialLine) err("A018", atLine(serialUse, "code.A018", {}, " "), serialUse);

  // A016: a wired part whose pin the program never uses.
  for (const [name, mode] of Object.entries(modes)) {
    if (usedPins.has(name)) continue;
    const who = parts.get(name);
    const whoV = whoAt(name);
    warn("A016", whole("code.A016", { pin: name, to: whoV ? msg("code.toWho", { who: whoV }) : "", mode: modeText(mode), target: whoV ?? msg("code.thatPart"), count: refsAt.get(name)?.length ?? 1 }), undefined, { pin: name, part: who });
  }

  // A010 (port registers): PORTx / DDRx / PINx set pins by bit, past every check above (M22: found by the bypass tests).
  for (const m of clean.matchAll(/(?<![\w.])((?:PORT|DDR|PIN)[BCD])\b(?!\s*\()/g)) {
    const line = lineAt(clean, m.index!);
    warn("A010", atLine(line, "code.A010.port", { reg: m[1]! }), line);
  }

  // A017: delay() counts milliseconds; delay(1)-delay(10) next to a write is usually a second meant.
  for (const call of findCalls(clean, ["delay"])) {
    const v = Number(call.args[0]);
    if (Number.isInteger(v) && v >= 1 && v <= 10) warn("A017", atLine(call.line, "code.A017", { v, ms: v * 1000, count: v }), call.line);
  }

  const used: Record<string, string> = {};
  for (const n of usedPins) used[n] = modes[n] ?? "unknown";
  // "Nothing is wired to D7" once per pin, at its first line, naming the other lines.
  const unwired = new Map<string, Found[]>();
  for (const i of issues.filter((x) => x.code === "A001")) {
    const pin = i.pin ?? "";
    unwired.set(pin, [...(unwired.get(pin) ?? []), i]);
  }
  for (const same of unwired.values()) {
    const [first, ...rest] = same;
    if (rest.length) {
      const wrap = (m: Msg) => msg("code.alsoOn", { text: m, lines: list(rest.map((r) => r.line!), "comma"), count: rest.length });
      first!.msg = wrap(first!.msg);
      first!.bodyMsg = wrap(first!.bodyMsg);
      first!.message = render("en", first!.msg);
    }
    for (const r of rest) issues.splice(issues.indexOf(r), 1);
  }
  issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const out: CodeIssue[] = issues.map(({ msg: _m, bodyMsg, ...i }) => ({ ...i, body: render("en", bodyMsg) }));
  return { ok: !out.some((i) => i.severity === "error"), issues: out, used };
}

/** For each sketch line (1-based), the board pins (gpio numbers) it uses: pin calls, and the lines that give a pin its name (const int LED = 3;). For explaining a line and lighting its parts. */
export function sketchPinLines(src: string, board: Board): Map<number, number[]> {
  const clean = blankCpp(src);
  const { byGpio, builtins } = pinTable(board);
  const names = readNames(clean, builtins);
  const out = new Map<number, Set<number>>();
  const add = (line: number, gpios: number[]) => {
    const set = out.get(line) ?? new Set<number>();
    for (const g of gpios) if (byGpio.has(g)) set.add(g);
    if (set.size) out.set(line, set);
  };
  const analog = [...byGpio.values()].filter((p) => p.functions?.some((f) => /^ADC\d+$/.test(f)));
  const usedNames = new Set<string>();
  for (const call of findCalls(clean, ["pinMode", "digitalWrite", "digitalRead", "analogWrite", "analogRead", "tone", "noTone"])) {
    const arg = call.args[0] ?? "";
    let vals = pinValues(arg, call.at, names, builtins) ?? [];
    // analogRead(0) reads A0: channels count the analog pins.
    if (call.fn === "analogRead") vals = vals.map((v) => (v < 14 ? (analog.find((p) => p.functions!.includes(`ADC${v}`))?.gpio ?? v) : v));
    add(call.line, vals);
    if (/^[A-Za-z_]\w*$/.test(arg.trim())) usedNames.add(arg.trim());
  }
  for (const [name, vals] of names.values) {
    if (!usedNames.has(name)) continue;
    const at = new RegExp(`\\b${name}(?:\\s*=(?!=)|\\s+\\d|\\s+A\\d)`).exec(clean);
    if (at) add(lineAt(clean, at.index), vals);
  }
  return new Map([...out].sort(([a], [b]) => a - b).map(([k, v]) => [k, [...v].sort((x, y) => x - y)]));
}

/** The checker for the board's language (M22): Arduino C++ on the Uno, MicroPython on the Pico. */
export function checkCode(src: string, build: Build, board: Board): CodeCheckReport {
  return board.codeLanguage === "arduino-cpp" ? checkArduino(src, build, board) : checkMicroPython(src, build, board);
}
