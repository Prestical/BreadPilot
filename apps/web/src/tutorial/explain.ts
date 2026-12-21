// Explain everything (M20 20.4e, curriculum rule 8): click a part, a wire, a Pico pin or a code
// line and BreadPilot says why it is there. Pure and unit-tested. Every answer comes from the app's
// own data, never an AI: part and wire reasons are the build steps' texts (steps.ts, written by
// code from the circuit and the part packs), pins come from the board file, and a code line is
// linked to the pins it names and the parts wired to those pins (the netlist).
import { buildNets, getBoard, PICO_2_W, pinByGpio, resolveBuild, sketchPinLines, stripStringsAndComments, type Board, type Build, type GpioMode } from "@breadpilot/circuit-core";
import { stepsOrNull } from "./player";

/** What the learner asked about. */
export type ExplainTarget = { kind: "part"; ref: string } | { kind: "wire"; index: number } | { kind: "pin"; phys: number } | { kind: "line"; line: number };

export interface Explanation {
  title: string;
  lines: string[];
  /** What lights up in 3D while it's explained: holes ("30g") and pins ("pin:21"). */
  highlights: string[];
}

const MODE_TEXT: Partial<Record<GpioMode, string>> = {
  out: "an output: the Pico drives it to 3.3 V (1) or 0 V (0)",
  pwm: "a PWM output: the Pico switches it on and off very fast",
  in: "an input: the Pico reads it",
  in_pullup: "an input with the pull-up on: it reads 1 until something joins it to GND",
  in_pulldown: "an input with the pull-down on: it reads 0 until something joins it to 3.3 V",
  adc: "an analog input: the ADC reads its voltage as a number from 0 to 65535",
  i2c0_sda: "I2C data (SDA) on bus 0",
  i2c0_scl: "I2C clock (SCL) on bus 0",
  i2c1_sda: "I2C data (SDA) on bus 1",
  i2c1_scl: "I2C clock (SCL) on bus 1",
};

/** The same on the Arduino Uno R3 (M22). */
const UNO_MODE_TEXT: Partial<Record<GpioMode, string>> = {
  out: "an output: the Uno drives it to 5 V (HIGH) or 0 V (LOW)",
  pwm: "a PWM output: the Uno switches it on and off very fast",
  in: "an input: the Uno reads it",
  in_pullup: "an input with the pull-up on: it reads HIGH until something joins it to GND",
  adc: "an analog input: analogRead gives its voltage as a number from 0 to 1023",
};

const boardOf = (build: Build): Board => getBoard(build.boardId) ?? PICO_2_W;
const isUno = (board: Board) => board.gpioNaming === "arduino";
/** A pin in words: "GP16 (pin 21)"; the Uno's sockets are named as printed, without a number. */
const pinText = (board: Board, p: { name: string; phys: number }) => (isUno(board) ? p.name : `${p.name} (pin ${p.phys})`);

const holeKey = (h: { row: number; col: string }) => `${h.row}${h.col}`;

function nets(build: Build) {
  const { resolved } = resolveBuild(build);
  if (!resolved) return null;
  return { resolved, nets: buildNets(resolved) };
}

/** Parts on the same net as a Pico pin, and the parts one resistor further (an LED behind its resistor). */
export function partsOnPin(build: Build, phys: number): string[] {
  const n = nets(build);
  if (!n) return [];
  const net = n.nets.pinNet(phys);
  const out = new Set(net.legs.map((l) => l.part.ref));
  for (const l of net.legs) {
    if (l.part.def.id !== "resistor") continue;
    for (const leg of l.part.def.legs) {
      if (leg.id === l.leg.id) continue;
      for (const other of n.nets.legNet(l.part, leg.id).legs) if (other.part.ref !== l.part.ref) out.add(other.part.ref);
    }
  }
  return [...out];
}

export function explainPart(build: Build, ref: string): Explanation | null {
  const n = nets(build);
  const part = n?.resolved.parts.find((p) => p.ref === ref);
  if (!n || !part) return null;
  const step = stepsOrNull(build)?.find((s) => s.kind === "place-part" && s.partRef === ref);
  const lines = [step?.why, step?.tip].filter((x): x is string => !!x);
  // Which Pico pins it reaches, so the learner sees where it is controlled from.
  const pins = new Set<string>();
  // All GND pins are joined inside the Pico: one "GND", not eight.
  for (const leg of part.def.legs) for (const p of n.nets.legNet(part, leg.id).pins) pins.add(p.type === "ground" ? "GND" : pinText(boardOf(build), p));
  if (pins.size) lines.push(`Joined to ${[...pins].join(", ")}.`);
  return { title: `${ref}: ${part.def.name}`, lines, highlights: part.def.legs.map((l) => part.legs[l.id]).filter((h): h is NonNullable<typeof h> => !!h).map(holeKey) };
}

export function explainWire(build: Build, index: number): Explanation | null {
  const step = stepsOrNull(build)?.find((s) => s.wireIndex === index);
  if (!step) return null;
  return { title: step.title, lines: [step.text, step.why].filter(Boolean), highlights: [...step.focus.holes] };
}

export function explainPin(build: Build, phys: number, board: Board = boardOf(build)): Explanation | null {
  const pin = board.pins.find((p) => p.phys === phys);
  if (!pin) return null;
  const lines: string[] = [];
  if (pin.type === "gpio") {
    const mode = build.gpioModes[pin.name];
    if (isUno(board)) {
      const word = pin.name.startsWith("A") ? pin.name : String(pin.gpio);
      lines.push(mode && UNO_MODE_TEXT[mode] ? `In this circuit ${pin.name} is ${UNO_MODE_TEXT[mode]}.` : `${pin.name}: code can drive it or read it. In code it is ${word}.`);
      if (pin.functions?.includes("PWM")) lines.push("It is one of the pins marked ~: it can dim an LED with analogWrite.");
      else if (pin.name.startsWith("A")) lines.push("It is one of the six analog inputs, A0 to A5.");
    } else lines.push(mode && MODE_TEXT[mode] ? `In this circuit ${pin.name} is ${MODE_TEXT[mode]}.` : `${pin.name} is a GPIO pin: code can drive it or read it. In code it is Pin(${pin.gpio}).`);
    if (!isUno(board) && pin.adc !== undefined) lines.push(`It is one of the three pins with an ADC (analog input ${pin.adc}).`);
  } else if (pin.description) lines.push(pin.description);
  else if (pin.type === "ground") lines.push(isUno(board) ? "Ground: 0 V. Current comes back to the Uno here. All GND sockets are joined inside the Uno." : "Ground: 0 V. Current comes back to the Pico here. All GND pins are joined inside the Pico.");
  const parts = partsOnPin(build, phys);
  if (parts.length) lines.push(`Wired to ${parts.join(", ")}.`);
  return { title: isUno(board) ? `Socket ${pin.name}` : `Pin ${pin.phys}: ${pin.name}`, lines, highlights: [`pin:${pin.phys}`] };
}

// ---------- Code lines ----------

export interface LineLink {
  /** GPIO numbers the line uses (directly, or through a name set up earlier). */
  gpios: number[];
  /** Parts wired to those GPIOs. */
  parts: string[];
}

const PIN_CALL = /\b(?:Pin|ADC)\(\s*(\d+)/g;
const IDENT = /\b[A-Za-z_]\w*\b/g;

/** For each line (1-based), the pins and parts it controls. Names keep the pins they were made from. */
export function codeLinks(source: string, build: Build, board: Board = boardOf(build)): Map<number, LineLink> {
  if (isUno(board)) {
    return new Map([...sketchPinLines(source, board)].map(([line, gpios]) => [line, { gpios, parts: [...new Set(gpios.flatMap((g) => { const pin = board.pins.find((p) => p.gpio === g); return pin ? partsOnPin(build, pin.phys) : []; }))] }]));
  }
  const clean = stripStringsAndComments(source).split("\n");
  const names = new Map<string, Set<number>>();
  const out = new Map<number, LineLink>();
  clean.forEach((text, i) => {
    const gpios = new Set<number>();
    for (const m of text.matchAll(PIN_CALL)) gpios.add(Number(m[1]));
    for (const m of text.matchAll(IDENT)) for (const g of names.get(m[0]) ?? []) gpios.add(g);
    const assign = /^\s*([A-Za-z_]\w*)\s*=(?!=)/.exec(text);
    if (assign && gpios.size) names.set(assign[1]!, new Set([...(names.get(assign[1]!) ?? []), ...gpios]));
    if (!gpios.size) return;
    const parts = new Set<string>();
    for (const g of gpios) {
      const pin = pinByGpio(board, `GP${g}`);
      if (pin) for (const r of partsOnPin(build, pin.phys)) parts.add(r);
    }
    out.set(i + 1, { gpios: [...gpios].sort((a, b) => a - b), parts: [...parts] });
  });
  return out;
}

/** What common MicroPython lines do, in plain words (the lessons' programs use these). */
function lineMeaning(raw: string): string | null {
  const t = raw.trim();
  let m: RegExpExecArray | null;
  if ((m = /^from (\w+) import (.+)$/.exec(t))) return `Loads ${m[2]!.trim()} from the ${m[1]} module, so the program can use ${m[2]!.includes(",") ? "them" : "it"}.`;
  if ((m = /^import (\w+)$/.exec(t))) return m[1] === "time" ? "Loads `time`, so the program can wait." : `Loads the ${m[1]} module.`;
  if (/^while True:$/.test(t)) return "Repeats the lines under it (the ones with 4 more spaces) forever.";
  if ((m = /^def (\w+)\(.*\):$/.exec(t))) return `Starts our own function, ${m[1]}: the lines under it run when the program uses that name.`;
  if ((m = /^for (\w+) in range\((\d+)\):$/.exec(t))) return `Repeats the lines under it ${m[2]} times: ${m[1]} counts 0, 1, 2 and so on.`;
  if (/^for .+:$/.test(t)) return "Repeats the lines under it, once for each value.";
  if ((m = /^time\.sleep\(([\d.]+)\)$/.exec(t))) return `Waits ${m[1]} second${Number(m[1]) === 1 ? "" : "s"}.`;
  if (/^time\.sleep\(/.test(t)) return "Waits, for the time in the brackets (in seconds).";
  if (/^if .+:$/.test(t)) return "Runs the lines under it only when this is true.";
  if (/^elif .+:$/.test(t)) return "Otherwise: runs the lines under it when this is true.";
  if (/^else:$/.test(t)) return "In every other case: runs the lines under it.";
  if (/^print\(/.test(t)) return "Prints text to the computer (shown under Try it).";
  if (/\.value\(1\)$/.test(t)) return "Sets the pin to 1: 3.3 V.";
  if (/\.value\(0\)$/.test(t)) return "Sets the pin to 0: 0 V.";
  if (/\.value\(\)/.test(t)) return "Reads the pin: 1 or 0.";
  if (/Pin\(\d+, Pin\.OUT/.test(t)) return "Sets the pin up as an output, so the Pico drives it.";
  if (/Pin\(\d+, Pin\.IN, Pin\.PULL_UP\)/.test(t)) return "Sets the pin up as an input with the pull-up on.";
  if (/Pin\(\d+, Pin\.IN/.test(t)) return "Sets the pin up as an input, so the Pico reads it.";
  if (/^\w+ = PWM\(/.test(t)) return "Sets the pin up for PWM: switched on and off very fast.";
  if (/\.freq\(/.test(t)) return "Sets the PWM frequency: how many times a second the pin switches.";
  if (/\.duty_u16\(/.test(t)) return "Sets the PWM duty: how much of each cycle the pin is on (0 to 65535).";
  if (/\.deinit\(\)/.test(t)) return "Stops PWM on the pin.";
  if (/SH1106_I2C\(/.test(t)) return "Sets up the 128 × 64 screen on the I2C wires.";
  if (/\.text\(/.test(t)) return /read_u16|temperature|humidity/.test(t) ? "Draws a reading into the picture, as text: the text, then x and y." : "Draws text into the picture: the text, then x and y.";
  if (/ADC\(\d+\)/.test(t)) return "Sets up the ADC on this pin, to read its voltage.";
  if (/\.read_u16\(\)/.test(t)) return "Reads the ADC: a number from 0 (0 V) to 65535 (3.3 V).";
  if (/I2C\(/.test(t)) return "Sets up I2C: the two wires (SDA, SCL) the screen talks on.";
  if (/\.fill\(0\)/.test(t)) return "Clears the picture (in the Pico's memory).";
  if (/\.show\(\)/.test(t)) return "Sends the picture to the screen.";
  if (/dht\.DHT11\(/.test(t)) return "Sets up the DHT11 on its data pin.";
  if (/\.measure\(\)/.test(t)) return "Asks the sensor for a new reading.";
  if (/\.temperature\(\)|\.humidity\(\)/.test(t)) return "Gives the last reading's temperature or humidity.";
  if (/^\w+ = .+$/.test(t)) return "Keeps a value under a name, to use later.";
  if (/^\w+\(.*\)$/.test(t)) return "Uses our own function, with the values in the brackets.";
  return null;
}

/** What common lines of an Arduino sketch do, in plain words (M22; the Uno lessons' programs use these). */
export function sketchMeaning(raw: string): string | null {
  const t = raw.replace(/\/\/.*$/, "").trim();
  let m: RegExpExecArray | null;
  if (/^\}$/.test(t)) return "Ends the group of lines that the matching { began.";
  if (/^void setup\(\)/.test(t)) return "Starts setup(): its lines run once, when the Uno starts.";
  if (/^void loop\(\)/.test(t)) return "Starts loop(): its lines run again and again.";
  if ((m = /^\w+ (\w+)\(.*\) \{$/.exec(t))) return `Starts our own function, ${m[1]}: its lines run when the program uses that name.`;
  if (/^\} else if\b/.test(t)) return "Otherwise: runs the lines up to its } when this is true.";
  if (/^\} else \{/.test(t)) return "In every other case: runs the lines up to its }.";
  if (/^if\b/.test(t)) return "Runs the lines up to its } only when this is true.";
  if (/^(for|while)\b/.test(t)) return "Repeats the lines up to its }.";
  if (/^const \w+ \w+\[\d*\]\s*=/.test(t)) return "Gives a list of values one name: an array. const means they never change.";
  if (/^const \w+ \w+\s*=/.test(t)) return "Gives a value a name. const means it never changes.";
  if (/^pinMode\(.*INPUT_PULLUP\)/.test(t)) return "Sets the pin up as an input with the pull-up on.";
  if (/^pinMode\(.*OUTPUT\)/.test(t)) return "Sets the pin up as an output, so the Uno drives it.";
  if (/^pinMode\(/.test(t)) return "Sets the pin up as an input, so the Uno reads it.";
  if (/^digitalWrite\(.*HIGH\)/.test(t)) return "Sets the pin HIGH: about 5 V.";
  if (/^digitalWrite\(.*LOW\)/.test(t)) return "Sets the pin LOW: 0 V.";
  if (/^digitalWrite\(/.test(t)) return "Sets the pin HIGH or LOW, as the second value says.";
  if (/^analogWrite\(/.test(t)) return "Sets how much of the time the pin is on, from 0 (never) to 255 (always).";
  if ((m = /^delay\((\d+)\)/.exec(t))) return `Waits ${Number(m[1]) / 1000} second${m[1] === "1000" ? "" : "s"}.`;
  if (/^delay\(/.test(t)) return "Waits, for the time in the brackets (in milliseconds).";
  if (/^Serial\.begin\(/.test(t)) return "Starts sending text to the computer.";
  if (/^Serial\.print/.test(t)) return "Sends text to the computer.";
  if (/digitalRead\(/.test(t)) return "Reads the pin: HIGH or LOW.";
  if (/analogRead\(/.test(t)) return "Reads the pin's voltage: a number from 0 (0 V) to 1023 (about 5 V).";
  if (/^(int|bool|long|float|unsigned long) \w+\s*=/.test(t)) return "Makes a variable: a value under a name, which can change.";
  if (/^\w+\s*=(?!=)/.test(t)) return "Puts a new value into the variable.";
  if (/^\w+\(.*\);$/.test(t)) return "Uses our own function, with the values in the brackets.";
  return null;
}

/** Why a code line is there: the lesson's own note first, then what it does, then what it controls. */
export function explainLine(source: string, line: number, build: Build, note?: string, board: Board = boardOf(build)): Explanation | null {
  const text = source.split("\n")[line - 1];
  if (text === undefined || !text.trim()) return null;
  const link = codeLinks(source, build, board).get(line);
  const lines = [note, isUno(board) ? sketchMeaning(text) : lineMeaning(text)].filter((x): x is string => !!x);
  const highlights: string[] = [];
  if (link) {
    const pins = link.gpios.map((g) => (isUno(board) ? board.pins.find((p) => p.gpio === g) : pinByGpio(board, `GP${g}`))).filter((p): p is NonNullable<typeof p> => !!p);
    lines.push(`Uses ${pins.map((p) => pinText(board, p)).join(", ")}${link.parts.length ? `: ${link.parts.join(", ")}` : ""}.`);
    highlights.push(...pins.map((p) => `pin:${p.phys}`));
    for (const ref of link.parts) highlights.push(...(explainPart(build, ref)?.highlights ?? []));
  }
  return lines.length ? { title: `Line ${line}`, lines, highlights } : null;
}

/** The lines that control a part (for highlighting them when the part is clicked). */
export function linesOfPart(source: string, build: Build, ref: string): number[] {
  return [...codeLinks(source, build)].filter(([, l]) => l.parts.includes(ref)).map(([n]) => n);
}

export function explain(build: Build | undefined, target: ExplainTarget, code?: { source: string; notes?: Map<number, string> }): Explanation | null {
  if (target.kind === "line") return code && build ? explainLine(code.source, target.line, build, code.notes?.get(target.line)) : null;
  if (!build) return target.kind === "pin" ? explainPin({ boardId: PICO_2_W.id, parts: [], wires: [], gpioModes: {} }, target.phys) : null;
  if (target.kind === "part") return explainPart(build, target.ref);
  if (target.kind === "wire") return explainWire(build, target.index);
  return explainPin(build, target.phys);
}
