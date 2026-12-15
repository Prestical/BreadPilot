// One Uno run in a Node worker thread (checks, tests); the run itself is core.mjs.
import { parentPort, workerData } from "node:worker_threads";
import { runAvr } from "./core.mjs";

runAvr(workerData, (msg) => parentPort.postMessage(msg));
