// Development only (needs npm run arduino:fetch): compares the Uno simulator's timing with a real Arduino Uno R3.
//   npm run timing:uno                      the simulator's numbers only
//   npm run timing:uno -- --board [--port <path>] [--json <file>]
// --board uploads data/hardware-tests/uno-timing to the Uno with the toolchain's avrdude (it replaces the program on the board),
// reads the results over USB for about 75 seconds and prints both side by side. macOS and Linux (uses stty).
import { spawn, spawnSync } from "node:child_process";
import { closeSync, constants, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findToolchain } from "../../arduino/src";
import { runUnoProgram } from "../src";

const SKETCH = fileURLToPath(new URL("../../../data/hardware-tests/uno-timing/uno-timing.hex", import.meta.url));

export interface Line {
  text: string;
  /** When the line arrived, in milliseconds on the computer's clock (board runs). */
  at?: number;
}

export interface Measured {
  /** Every round's value in microseconds, by measurement. */
  values: Map<string, number[]>;
  /** The board's clock compared with the computer's, in percent: above 0 the board runs fast. */
  clockPercent?: number;
  measured: boolean;
  done: boolean;
}

/** Reads the sketch's lines; a reset in the middle (opening the port restarts an Uno) starts over at START. */
export function readLines(lines: Line[]): Measured {
  const start = lines.findLastIndex((l) => l.text === "START");
  const run = start < 0 ? [] : lines.slice(start);
  const values = new Map<string, number[]>();
  const ticks: { us: number; at: number }[] = [];
  for (const l of run) {
    const m = /^(\w+) (\d+)$/.exec(l.text);
    if (!m) continue;
    if (m[1] === "tick") {
      if (l.at !== undefined) ticks.push({ us: Number(m[2]), at: l.at });
    } else values.set(m[1]!, [...(values.get(m[1]!) ?? []), Number(m[2])]);
  }
  return {
    values,
    ...(ticks.length >= 10 ? { clockPercent: (slope(ticks.map((t) => [t.at, t.us / 1000])) - 1) * 100 } : {}),
    measured: run.some((l) => l.text === "MEASURED"),
    done: run.some((l) => l.text === "DONE"),
  };
}

/** Least-squares slope: one late line doesn't decide the result. */
function slope(points: [number, number][]): number {
  const mx = points.reduce((s, p) => s + p[0], 0) / points.length;
  const my = points.reduce((s, p) => s + p[1], 0) / points.length;
  return points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / points.reduce((s, [x]) => s + (x - mx) ** 2, 0);
}

export const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;

export interface Row {
  name: string;
  simUs: number;
  boardUs?: number;
  /** Simulator against board, in percent: above 0 the simulator is slower than the board. */
  percent?: number;
  boardRange?: [number, number];
}

export function compare(sim: Measured, board?: Measured): Row[] {
  return [...sim.values].map(([name, v]) => {
    const b = board?.values.get(name);
    const simUs = median(v);
    if (!b) return { name, simUs };
    const boardUs = median(b);
    return { name, simUs, boardUs, percent: (simUs / boardUs - 1) * 100, boardRange: [Math.min(...b), Math.max(...b)] };
  });
}

export async function simulate(): Promise<Measured> {
  const r = await runUnoProgram({ hex: readFileSync(SKETCH, "utf8"), virtualSeconds: 10, wallMs: 120_000 });
  const m = readLines(r.prints.map((text) => ({ text })));
  if (r.error || !m.measured) throw new Error(`The simulator run didn't finish: ${r.error?.message ?? r.ended}`);
  return m;
}

function findPort(): string {
  const names = readdirSync("/dev").filter((n) => /^(cu\.(usbserial|wchusbserial|usbmodem)|ttyUSB|ttyACM)/.test(n));
  // macOS can list one CH340 twice, once for its own driver and once for the maker's.
  const ports = names.filter((n) => !(n.startsWith("cu.usbserial") && names.includes(n.replace("cu.usbserial", "cu.wchusbserial"))));
  if (ports.length === 1) return `/dev/${ports[0]}`;
  throw new Error(ports.length ? `More than one USB port: add --port with one of these:\n${ports.map((p) => `  /dev/${p}`).join("\n")}` : "No Uno found. Plug it in with a USB data cable and try again.");
}

function upload(port: string) {
  const tc = findToolchain();
  const tools = tc && join(tc.root, "data/packages/arduino/tools/avrdude");
  const version = tools && readdirSync(tools)[0];
  if (!version) throw new Error("avrdude isn't installed (npm run arduino:fetch).");
  const dir = join(tools, version);
  console.log(`Uploading the timing sketch to ${port} ...`);
  const r = spawnSync(join(dir, "bin/avrdude"), ["-C", join(dir, "etc/avrdude.conf"), "-q", "-p", "m328p", "-c", "arduino", "-P", port, "-b", "115200", "-D", "-U", `flash:w:${SKETCH}:i`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`The upload failed. Close the app, the Arduino IDE or any serial monitor using the board and try again.\n${r.stderr ?? r.error}`);
}

/** Reads the port until the sketch says DONE. The line settings last only while the port is open, so stty works on the open port. */
function listen(port: string, seconds = 110): Promise<Line[]> {
  const fd = openSync(port, constants.O_RDWR | constants.O_NOCTTY);
  const set = spawnSync("stty", ["9600", "raw", "-echo"], { stdio: [fd, "ignore", "pipe"], encoding: "utf8" });
  if (set.status !== 0) {
    closeSync(fd);
    throw new Error(`The port's speed couldn't be set: ${set.stderr}`);
  }
  const cat = spawn("cat", [], { stdio: [fd, "pipe", "ignore"] });
  return new Promise((done) => {
    const lines: Line[] = [];
    let rest = "";
    const stop = () => {
      clearTimeout(timer);
      cat.kill();
    };
    const timer = setTimeout(stop, seconds * 1000);
    cat.stdout!.on("data", (chunk: Buffer) => {
      const at = performance.now();
      const parts = (rest + chunk.toString("latin1")).split("\n");
      rest = parts.pop()!;
      for (const p of parts) {
        const text = p.replace(/\r/g, "").trim();
        lines.push({ text, at });
        if (text === "MEASURED") console.log("Measured. Now comparing the board's clock with this computer's for a minute ...");
        if (text === "DONE") stop();
      }
    });
    cat.on("close", () => {
      closeSync(fd);
      done(lines);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const sim = await simulate();
  let board: Measured | undefined;
  if (args.includes("--board")) {
    const port = value("--port") ?? findPort();
    upload(port);
    const lines = await listen(port);
    board = readLines(lines);
    if (!board.measured) throw new Error(`The board's results didn't arrive. What it sent:\n${lines.map((l) => l.text).join("\n") || "(nothing)"}`);
    if (!board.done) console.log("The board stopped sending before the clock comparison ended.");
  }
  const rows = compare(sim, board);
  console.log(`\n${"measurement".padEnd(32)}${"simulator".padStart(12)}${board ? `${"board".padStart(12)}${"difference".padStart(12)}   board's range` : ""}`);
  for (const r of rows) {
    const b = r.boardUs === undefined ? "" : `${String(r.boardUs).padStart(12)}${`${r.percent! >= 0 ? "+" : ""}${r.percent!.toFixed(2)} %`.padStart(12)}   ${r.boardRange!.join(" to ")}`;
    console.log(`${r.name.padEnd(32)}${String(r.simUs).padStart(12)}${b}`);
  }
  console.log("(microseconds, middle of three rounds)");
  if (board?.clockPercent !== undefined) console.log(`The board's clock against this computer's: ${board.clockPercent >= 0 ? "+" : ""}${board.clockPercent.toFixed(3)} %`);
  const json = value("--json");
  // npm runs this in packages/sim: a file name is meant from where the command was typed.
  if (json) writeFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), json), JSON.stringify({ rows, clockPercent: board?.clockPercent }, null, 1) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
