// M20 20.2a: the memory readout (src/memory.ts, GET /api/debug/memory).
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { engineMemory, registerMemoryRoute, roleOf, summarizeProcesses, type ProcessMetric } from "../src/memory";

const list: ProcessMetric[] = [
  { type: "Browser", workingSetKB: 102400, cpuPercent: 1.5 },
  { type: "Tab", workingSetKB: 307200, cpuPercent: 12 },
  { type: "GPU", workingSetKB: 204800, cpuPercent: 8.2 },
  { type: "Utility", serviceName: "BreadPilot API", workingSetKB: 614400, cpuPercent: 0.4 },
  { type: "Utility", serviceName: "Network Service", workingSetKB: 20480, cpuPercent: 0 },
];

describe("memory readout", () => {
  it("names each process by what it does", () => {
    expect(list.map(roleOf)).toEqual(["main", "window", "graphics", "engine", "other"]);
    // The engine marked by main.mjs (process id), whatever its service name says.
    expect(roleOf({ type: "Utility", serviceName: "node.mojom.NodeService", isEngine: true })).toBe("engine");
    expect(roleOf({ type: "Utility", serviceName: "node.mojom.NodeService" })).toBe("other");
  });

  it("groups the processes and adds them up, in MB", () => {
    const s = summarizeProcesses(list);
    expect(s.byRole.window).toEqual({ count: 1, memoryMB: 300, cpuPercent: 12 });
    expect(s.byRole.engine.memoryMB).toBe(600);
    expect(s.byRole.other.count).toBe(1);
    expect(s.totalMB).toBe(1220);
  });

  it("reads the engine's own memory in MB", () => {
    const m = engineMemory({ rss: 512 * 1024 * 1024, heapUsed: 64 * 1024 * 1024, heapTotal: 0, external: 3 * 1024 * 1024, arrayBuffers: 1024 * 1024 });
    expect(m).toEqual({ rssMB: 512, heapUsedMB: 64, externalMB: 3, arrayBuffersMB: 1 });
  });

  it("answers with the engine alone outside the desktop app, and with every process inside it", async () => {
    const plain = Fastify();
    registerMemoryRoute(plain, {});
    const a = (await plain.inject("/api/debug/memory")).json();
    expect(a.processes).toBeNull();
    expect(a.engine.rssMB).toBeGreaterThan(0);

    const desktop = Fastify();
    registerMemoryRoute(desktop, { appMetrics: async () => list });
    const b = (await desktop.inject("/api/debug/memory")).json();
    expect(b.processes.totalMB).toBe(1220);

    // main not answering: still a report, without the process list.
    const silent = Fastify();
    registerMemoryRoute(silent, { appMetrics: async () => Promise.reject(new Error("no answer")) });
    expect((await silent.inject("/api/debug/memory")).json().processes).toBeNull();
  });
});
