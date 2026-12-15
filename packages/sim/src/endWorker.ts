// How a run's worker thread ends. A finished one leaves by itself: stopping a thread by force while V8
// may still be compiling its WebAssembly is the likely cause of two rare crashes of Node itself on CI
// ("corrupted size vs. prev_size" on Linux, "jit_page" on Windows). Only a thread that still runs (the
// time limit), or one that doesn't leave within two seconds, is stopped.
import type { Worker } from "node:worker_threads";

const GRACE_MS = 2000;

export function endWorker(worker: Worker, done: boolean): void {
  if (!done) {
    void worker.terminate();
    return;
  }
  const timer = setTimeout(() => void worker.terminate(), GRACE_MS);
  worker.once("exit", () => clearTimeout(timer));
}
