// One Uno run in a browser Web Worker (the live table); the page sends the run's data in the first message.
import { runAvr } from "./core.mjs";

self.addEventListener(
  "message",
  (e) => {
    try {
      runAvr(e.data, (msg) => self.postMessage(msg));
    } catch (err) {
      self.postMessage({ type: "events", events: [[0, "error", "SimulatorError", String(err?.message ?? err), String(err?.stack ?? err)]] });
      self.postMessage({ type: "done" });
    }
  },
  { once: true },
);
