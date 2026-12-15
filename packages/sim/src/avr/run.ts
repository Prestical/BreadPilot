// Running an Uno program (M22 U6): a compiled .hex on its circuit in a worker thread, in virtual time, with the result shape the checks read (SimResult).
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { UNO_R3, getBoard, type Build } from "@breadpilot/circuit-core";
import { electricalModel } from "../circuit";
import { endOf, type Scenario, type SimError, type SimEvent, type SimInputs } from "../trace";
import type { SimResult } from "../run";
import { endWorker } from "../endWorker";
import { avrPinsOf } from "./pins";

export { avrPinsOf as avrPins } from "./pins";

export interface UnoRunOptions {
  /** The compiled program (Intel HEX). */
  hex: string;
  circuit?: Build;
  scenario?: Scenario;
  /** Raw pin/ADC schedules (single-pin checks; they win over the circuit for their pins). */
  inputs?: SimInputs;
  /** Virtual time to run (default 10 s); an Arduino program never ends by itself. */
  virtualSeconds?: number;
  /** Real time before the run is stopped (default: 3 s for each virtual second, plus 3 s). */
  wallMs?: number;
  live?: { sab: SharedArrayBuffer; slots: { group: "switches" | "pots" | "sensors"; key: string }[]; speed?: number };
  onEvents?: (events: SimEvent[]) => void;
}

/**
 * Where the AVR worker is: next to this file in the source tree, or in "sim/avr" next to the API bundle
 * (apps/api/build.mjs copies it there; this file is then inlined into the bundle, whose own folder holds
 * the MicroPython worker).
 */
const here = (() => {
  const dir = dirname(fileURLToPath(import.meta.url));
  return existsSync(join(dir, "uno.mjs")) ? dir : join(dir, "sim", "avr");
})();

export function runUnoProgram(opts: UnoRunOptions): Promise<SimResult> {
  const started = performance.now();
  const seconds = opts.virtualSeconds ?? 10;
  const board = (opts.circuit && getBoard(opts.circuit.boardId)) || UNO_R3;
  const events: SimEvent[] = [];
  const reads = new Map<string, Set<number>>();
  let progressT = 0;
  const worker = new Worker(join(here, "worker.mjs"), {
    workerData: {
      hex: opts.hex,
      pins: avrPinsOf(board),
      // The board's own LED ("L" on the Uno) is the pin the board file marks LED_BUILTIN.
      onboardLed: board.pins.find((p) => p.functions?.includes("LED_BUILTIN"))?.name,
      model: opts.circuit ? electricalModel(opts.circuit) : undefined,
      scenario: opts.scenario ?? {},
      inputs: opts.inputs ?? {},
      limitUs: Math.round(seconds * 1_000_000),
      ...(opts.live ? { live: { sab: opts.live.sab, slots: opts.live.slots.map(({ group, key }) => ({ group, key })), speed: opts.live.speed ?? 1 } } : {}),
    },
  });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ended: string, error?: SimError, done = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      endWorker(worker, done);
      const last = Math.max(events.at(-1)?.t ?? 0, progressT);
      resolve({
        ended,
        ...(error ? { error } : {}),
        events,
        prints: events.filter((e) => e.kind === "print").map((e) => String(e.a)),
        virtualMs: Math.round(last / 1000),
        wallMs: Math.round(performance.now() - started),
        reads: Object.fromEntries([...reads].map(([k, set]) => [k, [...set].sort((a, b) => a - b)])),
        stuck: false,
      });
    };
    // About 6x real time on a 2024 laptop. Emulated time always moves on, so a program can't get stuck:
    // the limit is only for a computer far too slow, and a busy one still gets its whole test run.
    const timer = setTimeout(() => finish("wall limit"), opts.wallMs ?? (opts.live ? 6 * 3600_000 : Math.round(seconds * 3000 + 3000)));
    worker.on("message", (msg: { type: string; t?: number; reads?: Record<string, number[]>; events?: [number, string, unknown, unknown, unknown][] }) => {
      if (msg.type === "progress") {
        progressT = Math.max(progressT, msg.t!);
        for (const [k, list] of Object.entries(msg.reads ?? {})) {
          const set = reads.get(k) ?? new Set<number>();
          for (const b of list) set.add(b);
          reads.set(k, set);
        }
        return;
      }
      if (msg.type === "events") {
        const batch = msg.events!.map(([t, kind, a, b, c]) => ({ t, kind, a, b, c }));
        events.push(...batch);
        opts.onEvents?.(batch);
        return;
      }
      if (msg.type !== "done") return;
      const end = endOf(events);
      finish(end.ended, end.error, true);
    });
    worker.on("error", (err) => finish("error", { type: "SimulatorError", message: err.message, traceback: String(err.stack ?? err) }));
  });
}
