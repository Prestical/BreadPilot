// M22 U5: compiling an Arduino Uno sketch in the engine, offline, with the bundled avr-gcc and Arduino AVR
// core (packages/arduino). Only code the Arduino C++ checker passes is compiled (its errors come back
// instead), only for an Arduino board, one compile at a time, with a time limit and a size cap; the
// compiler runs as a child process in a temporary folder with a cleaned environment (no proxy settings).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { compile, compilerBlock, findToolchain, MAX_SOURCE_BYTES, type CompileResult, type CompilerBlock, type Toolchain } from "@breadpilot/arduino";
import type { ArduinoTools } from "./agent/sketch";
import { checkArduino, getBoard, parseConnections, type Build, type GpioMode } from "@breadpilot/circuit-core";

const PartSchema = z.object({
  ref: z.string().min(1).max(32),
  type: z.string().min(1).max(64),
  legs: z.record(z.string().max(16), z.string().max(8)),
  props: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export const CompileBodySchema = z.object({
  boardId: z.string().default("arduino-uno-r3"),
  code: z.string().max(MAX_SOURCE_BYTES),
  /** The wiring the code is checked against (connection DSL, one per line). */
  parts: z.array(PartSchema).max(100).default([]),
  connections: z.string().max(20_000).default(""),
  gpioModes: z.record(z.string().max(8), z.string().max(16)).default({}),
});

export interface ArduinoDeps {
  /** The compiler to use; by default the one BREADPILOT_AVR_TOOLCHAIN or the development folder holds. */
  toolchain?: () => Toolchain | null;
  /** Compile time limit (default 20 s). */
  timeoutMs?: number;
  /** Whether the compiler can run here (default: compilerBlock, which finds a missing Rosetta 2 on Apple Silicon). */
  block?: (tc: Toolchain) => Promise<CompilerBlock | null>;
}

/** One compile at a time: a second request waits for the first (bounds the CPU and memory avr-gcc takes). */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

const NO_COMPILER = { code: "NO_COMPILER", message: "The Arduino compiler isn't installed with this copy of BreadPilot." };

/** Why a sketch can't be compiled on this computer (no compiler, or one that can't start: D6's Rosetta text), or the compiler. */
async function compilerHere(deps: ArduinoDeps): Promise<{ toolchain: Toolchain } | { blocked: { code: string; message: string } }> {
  const toolchain = (deps.toolchain ?? (() => findToolchain()))();
  if (!toolchain) return { blocked: NO_COMPILER };
  const blocked = await (deps.block ?? compilerBlock)(toolchain);
  return blocked ? { blocked } : { toolchain };
}

/** The compiler as Build mode uses it (M22 U10b): the same toolchain, limits and queue as the compile route. */
export function arduinoTools(deps: ArduinoDeps = {}): Pick<ArduinoTools, "blocked" | "compile"> {
  return {
    blocked: async () => {
      const here = await compilerHere(deps);
      return "blocked" in here ? here.blocked.message : null;
    },
    compile: async (code) => {
      const here = await compilerHere(deps);
      if ("blocked" in here) throw new Error(here.blocked.message);
      return oneAtATime(() => compile(code, { toolchain: here.toolchain, timeoutMs: deps.timeoutMs ?? 20_000 }));
    },
  };
}

export function registerArduinoRoutes(app: FastifyInstance, deps: ArduinoDeps = {}) {
  app.post("/api/arduino/compile", async (req, reply) => {
    const parsed = CompileBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.status(400).send({ code: "BAD_REQUEST", message: "Invalid request body", details: parsed.error.issues });
    const body = parsed.data;
    const board = getBoard(body.boardId);
    if (!board) return reply.status(404).send({ code: "NOT_FOUND", message: `Unknown board "${body.boardId}"` });
    if (board.codeLanguage !== "arduino-cpp") return reply.status(400).send({ code: "WRONG_BOARD", message: `The ${board.name} isn't programmed in Arduino C++.` });

    const dsl = parseConnections(body.connections, board);
    if (dsl.errors.length) return reply.status(400).send({ code: "BAD_WIRING", message: "The wiring can't be read.", details: dsl.errors });
    const build: Build = { boardId: board.id, parts: body.parts, wires: dsl.wires, gpioModes: body.gpioModes as Record<string, GpioMode> };

    // The checker first: code it finds errors in is never compiled.
    const check = checkArduino(body.code, build, board);
    if (!check.ok) return reply.status(422).send({ code: "CODE_CHECK", message: "Fix the code check's errors first.", check });

    // Decision D6: on an Apple Silicon Mac without Rosetta 2 the answer says what to install, on screen.
    const here = await compilerHere(deps);
    if ("blocked" in here) return reply.status(503).send(here.blocked);
    const result: CompileResult = await oneAtATime(() => compile(body.code, { toolchain: here.toolchain, timeoutMs: deps.timeoutMs ?? 20_000 }));
    return reply.send({ ...result, check });
  });
}
