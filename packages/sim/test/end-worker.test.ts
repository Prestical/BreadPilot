// A finished run's thread leaves by itself; one that still runs is stopped (src/endWorker.ts).
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { describe, expect, it, vi } from "vitest";
import { endWorker } from "../src/endWorker";
import { keepEngine } from "../src/run";

const worker = (code: string) => {
  const w = new Worker(code, { eval: true });
  return { w, stop: vi.spyOn(w, "terminate") };
};

describe("ending a run's thread", () => {
  it("lets a finished one leave by itself", async () => {
    const { w, stop } = worker("require('node:worker_threads').parentPort.postMessage('done')");
    await once(w, "message");
    const gone = once(w, "exit");
    endWorker(w, true);
    expect(await gone).toEqual([0]);
    expect(stop).not.toHaveBeenCalled();
  });

  it("stops one that still runs, at once", async () => {
    const { w, stop } = worker("for (;;);");
    await once(w, "online");
    const gone = once(w, "exit");
    endWorker(w, false);
    expect(stop).toHaveBeenCalledOnce();
    await gone;
  });

  it("stops a finished one that doesn't leave", async () => {
    const { w, stop } = worker("setInterval(() => {}, 1000); require('node:worker_threads').parentPort.postMessage('done')");
    await once(w, "message");
    const gone = once(w, "exit");
    endWorker(w, true);
    await gone;
    expect(stop).toHaveBeenCalledOnce();
  });
});

// V8 can crash while it frees WebAssembly code that several threads use (vitest.wasm.ts, src/run.ts).
describe("the simulator's compiled code", () => {
  it("is compiled once and kept", () => {
    expect(String(keepEngine())).toBe("[object WebAssembly.Module]");
    expect(keepEngine()).toBe(keepEngine());
  });

  it("test processes run without V8's WebAssembly code cleanup", () => {
    expect(process.execArgv).toContain("--no-wasm-code-gc");
  });
});
