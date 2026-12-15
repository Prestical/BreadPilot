// compile(): an Uno sketch to a .hex with the bundled avr-gcc and Arduino AVR core, using the same commands and flags as arduino-cli (platform.txt and boards.txt of core 1.8.8); no network, no arduino-cli.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCompilerOutput, placeProblems, type CompileProblem } from "./errors";
import { sketchToCpp } from "./sketch";

/** Where the bundled toolchain is: `avr-gcc/<version>/bin` and `avr-core/<version>/`, laid out by tools/arduino/fetch.mjs. */
export interface Toolchain {
  root: string;
  gccBin: string;
  coreDir: string;
  /** The ARDUINO define arduino-cli passes (its version, 1.6.0 → 10607), so programs see the same value. */
  arduinoDefine: string;
}

const DEFAULT_ROOT = resolve(fileURLToPath(new URL("../../../tools/arduino/fetched", import.meta.url)));

/** Finds the toolchain in `root`, the BREADPILOT_AVR_TOOLCHAIN folder, or the development folder `tools/arduino/fetched`; null when it isn't installed. */
export function findToolchain(root = process.env.BREADPILOT_AVR_TOOLCHAIN ?? DEFAULT_ROOT): Toolchain | null {
  try {
    const info = JSON.parse(readFileSync(join(root, "installed.json"), "utf8")) as { core: string; avrGcc: string; arduinoVersionDefine: string };
    const gccBin = join(root, "avr-gcc", info.avrGcc, "bin");
    const coreDir = join(root, "avr-core", info.core);
    if (!existsSync(gccBin) || !existsSync(join(coreDir, "platform.txt"))) return null;
    return { root, gccBin, coreDir, arduinoDefine: info.arduinoVersionDefine };
  } catch {
    return null;
  }
}

/** The Uno's limits from boards.txt (upload.maximum_size: the bootloader takes the rest of the 32 KB). */
export const UNO_FLASH_BYTES = 32256;
export const UNO_RAM_BYTES = 2048;
/** A sketch longer than this isn't a learner's program; refusing it also bounds the compiler's memory. */
export const MAX_SOURCE_BYTES = 100_000;

export interface CompileResult {
  ok: boolean;
  hex?: string;
  /** Program memory and global variables, as the IDE reports them. */
  size?: { flash: number; ram: number };
  problems: CompileProblem[];
  ms: number;
}

export interface CompileOptions {
  toolchain?: Toolchain;
  /** The whole compile stops after this long (default 20 s). */
  timeoutMs?: number;
  /** Where the built core is kept between compiles (default BREADPILOT_AVR_CACHE, else `<toolchain>/cache`: an installed app's own folder is read-only, so the desktop app points it at its data folder). */
  cacheDir?: string;
  /** The folder the compile's own temporary folder goes in (default the system's temp folder). */
  workRoot?: string;
}

const EXE = process.platform === "win32" ? ".exe" : "";
// The tools get only what they need: a temp folder (gcc writes its own temporary files) and, on Windows, SystemRoot.
const TOOL_ENV: NodeJS.ProcessEnv = { TMPDIR: tmpdir(), TEMP: tmpdir(), TMP: tmpdir(), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) };

function run(tc: Toolchain, tool: string, args: string[], signal: AbortSignal): Promise<{ code: number; output: string }> {
  return new Promise((done, fail) => {
    execFile(join(tc.gccBin, tool + EXE), args, { signal, maxBuffer: 4 << 20, env: TOOL_ENV }, (err, stdout, stderr) => {
      if (err && (err as { name?: string }).name === "AbortError") return fail(new Error("timeout"));
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      done({ code, output: `${stdout}${stderr}` });
    });
  });
}

function flags(tc: Toolchain) {
  const defs = ["-mmcu=atmega328p", "-DF_CPU=16000000L", `-DARDUINO=${tc.arduinoDefine}`, "-DARDUINO_AVR_UNO", "-DARDUINO_ARCH_AVR"];
  const inc = [`-I${join(tc.coreDir, "cores", "arduino")}`, `-I${join(tc.coreDir, "variants", "standard")}`];
  return {
    c: ["-c", "-g", "-Os", "-w", "-std=gnu11", "-ffunction-sections", "-fdata-sections", "-MMD", "-flto", "-fno-fat-lto-objects", ...defs, ...inc],
    cpp: ["-c", "-g", "-Os", "-w", "-std=gnu++11", "-fpermissive", "-fno-exceptions", "-ffunction-sections", "-fdata-sections", "-fno-threadsafe-statics", "-Wno-error=narrowing", "-MMD", "-flto", ...defs, ...inc],
    S: ["-c", "-g", "-x", "assembler-with-cpp", "-flto", "-MMD", ...defs, ...inc],
  };
}

/** The core built once into core.a (files in name order, as arduino-cli adds them), kept in the cache until the toolchain changes. */
async function coreArchive(tc: Toolchain, cacheDir: string, signal: AbortSignal): Promise<string> {
  const key = `${tc.coreDir.split(/[\\/]/).pop()}-${tc.gccBin.split(/[\\/]/).at(-2)}-uno-${tc.arduinoDefine}`;
  const archive = join(cacheDir, key, "core.a");
  if (existsSync(archive)) return archive;
  const work = mkdtempSync(join(tmpdir(), "bp-core-"));
  try {
    const f = flags(tc);
    const src = join(tc.coreDir, "cores", "arduino");
    const files = readdirSync(src).filter((n) => /\.(c|cpp|S)$/.test(n)).sort();
    const queue = [...files];
    const fail: string[] = [];
    const worker = async () => {
      for (let n = queue.shift(); n; n = queue.shift()) {
        const ext = n.split(".").pop()!;
        const r = await run(tc, ext === "cpp" ? "avr-g++" : "avr-gcc", [...(ext === "cpp" ? f.cpp : ext === "c" ? f.c : f.S), join(src, n), "-o", join(work, `${n}.o`)], signal);
        if (r.code !== 0) fail.push(`${n}: ${r.output}`);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(8, cpus().length)) }, worker));
    if (fail.length) throw new Error(`the Arduino core didn't build:\n${fail.join("\n")}`);
    const tmpArchive = join(work, "core.a");
    for (const n of files) {
      const r = await run(tc, "avr-gcc-ar", ["rcs", tmpArchive, join(work, `${n}.o`)], signal);
      if (r.code !== 0) throw new Error(`avr-gcc-ar: ${r.output}`);
    }
    mkdirSync(join(cacheDir, key), { recursive: true });
    renameSync(tmpArchive, archive);
    return archive;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** avr-size -A output → the IDE's numbers: flash = .text + .data, RAM = .data + .bss + .noinit. */
function sizes(text: string): { flash: number; ram: number } {
  const sec = (name: string) => Number(new RegExp(`^\\${name}\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0);
  return { flash: sec(".text") + sec(".data"), ram: sec(".data") + sec(".bss") + sec(".noinit") };
}

/** Compiles one sketch for the Uno; the temporary folder is always removed, and a toolchain problem (not the learner's) throws. */
export async function compile(source: string, options: CompileOptions = {}): Promise<CompileResult> {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  const tc = options.toolchain ?? findToolchain();
  if (!tc) throw new Error("The Arduino toolchain isn't installed (npm run arduino:fetch).");
  if (Buffer.byteLength(source) > MAX_SOURCE_BYTES) return { ok: false, problems: [{ severity: "error", key: "sketchTooLong", vars: {}, message: `the sketch is longer than ${MAX_SOURCE_BYTES} bytes` }], ms: ms() };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? 20_000);
  const work = mkdtempSync(join(options.workRoot ?? tmpdir(), "bp-sketch-"));
  try {
    const core = await coreArchive(tc, options.cacheDir ?? process.env.BREADPILOT_AVR_CACHE ?? join(tc.root, "cache"), abort.signal);
    const cpp = join(work, "sketch.ino.cpp");
    writeFileSync(cpp, sketchToCpp(source, "sketch.ino"));
    const obj = join(work, "sketch.ino.cpp.o");
    const c = await run(tc, "avr-g++", [...flags(tc).cpp, cpp, "-o", obj], abort.signal);
    const problems = placeProblems(parseCompilerOutput(c.output), source);
    if (c.code !== 0) return { ok: false, problems: problems.length ? problems : [{ severity: "error", key: "other", vars: {}, message: c.output.trim() }], ms: ms() };
    const elf = join(work, "sketch.ino.elf");
    const l = await run(tc, "avr-gcc", ["-w", "-Os", "-g", "-flto", "-fuse-linker-plugin", "-Wl,--gc-sections", "-mmcu=atmega328p", "-o", elf, obj, core, `-L${work}`, "-lm"], abort.signal);
    const linked = parseCompilerOutput(l.output);
    if (l.code !== 0) return { ok: false, problems: linked.length ? linked : [{ severity: "error", key: "other", vars: {}, message: l.output.trim() }], ms: ms() };
    const hexFile = join(work, "sketch.ino.hex");
    const h = await run(tc, "avr-objcopy", ["-O", "ihex", "-R", ".eeprom", elf, hexFile], abort.signal);
    if (h.code !== 0) throw new Error(`avr-objcopy: ${h.output}`);
    const size = sizes((await run(tc, "avr-size", ["-A", elf], abort.signal)).output);
    const tooBig: CompileProblem[] = [];
    if (size.flash > UNO_FLASH_BYTES) tooBig.push({ severity: "error", key: "programTooBig", vars: { bytes: String(size.flash), max: String(UNO_FLASH_BYTES) }, message: `the program needs ${size.flash} bytes; the Uno has ${UNO_FLASH_BYTES}` });
    if (size.ram > UNO_RAM_BYTES) tooBig.push({ severity: "error", key: "memoryTooBig", vars: { bytes: String(size.ram), max: String(UNO_RAM_BYTES) }, message: `global variables need ${size.ram} bytes; the Uno has ${UNO_RAM_BYTES}` });
    const all = [...problems, ...linked, ...tooBig];
    if (tooBig.length) return { ok: false, size, problems: all, ms: ms() };
    return { ok: true, hex: readFileSync(hexFile, "utf8"), size, problems: all, ms: ms() };
  } catch (e) {
    if ((e as Error).message === "timeout") return { ok: false, problems: [{ severity: "error", key: "compileTimeout", vars: {}, message: "compiling took too long" }], ms: ms() };
    throw e;
  } finally {
    clearTimeout(timer);
    rmSync(work, { recursive: true, force: true });
  }
}

/** What the user must do before the compiler can run here, or null when it runs. */
export interface CompilerBlock {
  code: "NEEDS_ROSETTA" | "COMPILER_BROKEN";
  message: string;
}

/** The message shown when an Apple Silicon Mac lacks Rosetta 2 (decision D6: no own arm64 compiler; say what is needed). */
export const ROSETTA_MESSAGE =
  "The Arduino compiler BreadPilot uses is built for Intel Macs, so this Mac needs Apple's Rosetta 2 to run it. Install it once: open Terminal and run  softwareupdate --install-rosetta --agree-to-license  then try again.";

let checked: { key: string; block: CompilerBlock | null } | null = null;

/** Runs avr-gcc --version once per toolchain: an Intel binary on Apple Silicon without Rosetta 2 fails with "Bad CPU type" (EBADARCH). */
export async function compilerBlock(tc: Toolchain, platform = `${process.platform}-${process.arch}`): Promise<CompilerBlock | null> {
  const key = `${tc.gccBin}|${platform}`;
  if (checked?.key === key) return checked.block;
  const block = await new Promise<CompilerBlock | null>((done) => {
    execFile(join(tc.gccBin, `avr-gcc${EXE}`), ["--version"], { env: TOOL_ENV, timeout: 15_000 }, (err, stdout) => {
      if (!err && /avr-gcc/.test(stdout)) return done(null);
      const text = `${(err as NodeJS.ErrnoException | null)?.code ?? ""} ${err?.message ?? ""}`;
      if (platform === "darwin-arm64" && /EBADARCH|Bad CPU type|-86\b/i.test(text)) return done({ code: "NEEDS_ROSETTA", message: ROSETTA_MESSAGE });
      done({ code: "COMPILER_BROKEN", message: `The Arduino compiler didn't start (${text.trim() || "no output"}). Reinstall BreadPilot.` });
    });
  });
  checked = { key, block };
  return block;
}
