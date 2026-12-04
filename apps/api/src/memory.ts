// M20 20.2a (user, 28/11/2026: "look for memory usage while the program is running"): how much
// memory BreadPilot uses, for the performance overlay and check. GET /api/debug/memory (behind the
// session token like every route): the engine's own memory (it holds the database), and in the
// desktop app every BreadPilot process, which only Electron's main process can list (it answers
// a message from here). Numbers only: no names of files, projects or anything personal.
import type { FastifyInstance } from "fastify";

/** One process as Electron's app.getAppMetrics() reports it (main.mjs sends exactly these fields). */
export interface ProcessMetric {
  /** Electron's process type: Browser (main), Tab (window), GPU, Utility (the engine), … */
  type: string;
  /** For utility processes, its service name (the engine is "BreadPilot API"). */
  serviceName?: string;
  /** Set by main.mjs: this is the engine (matched by process id; the service name doesn't always come through). */
  isEngine?: boolean;
  /** Working set, kB (what the operating system counts as in use). */
  workingSetKB: number;
  /** CPU use since the last reading, %. */
  cpuPercent: number;
}

export interface MemoryReport {
  /** The engine process (API + database), MB. */
  engine: { rssMB: number; heapUsedMB: number; externalMB: number; arrayBuffersMB: number };
  /** Every BreadPilot process grouped by role, MB, and the total; null outside the desktop app. */
  processes: { byRole: Record<ProcessRole, { count: number; memoryMB: number; cpuPercent: number }>; totalMB: number } | null;
}

export type ProcessRole = "window" | "graphics" | "engine" | "main" | "other";

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

/** What a process does, from its Electron type. */
export function roleOf(m: Pick<ProcessMetric, "type" | "serviceName" | "isEngine">): ProcessRole {
  if (m.isEngine) return "engine";
  if (m.type === "Browser") return "main";
  if (m.type === "Tab" || m.type === "Renderer") return "window";
  if (m.type === "GPU") return "graphics";
  if (m.type === "Utility" && m.serviceName === "BreadPilot API") return "engine";
  return "other";
}

/** The processes grouped by role, MB. */
export function summarizeProcesses(list: ProcessMetric[]): NonNullable<MemoryReport["processes"]> {
  const byRole = Object.fromEntries((["window", "graphics", "engine", "main", "other"] as const).map((r) => [r, { count: 0, memoryMB: 0, cpuPercent: 0 }])) as NonNullable<MemoryReport["processes"]>["byRole"];
  let total = 0;
  for (const m of list) {
    const r = byRole[roleOf(m)];
    const memoryMB = mb(m.workingSetKB * 1024);
    r.count += 1;
    r.memoryMB = Math.round((r.memoryMB + memoryMB) * 10) / 10;
    r.cpuPercent = Math.round((r.cpuPercent + m.cpuPercent) * 10) / 10;
    total += memoryMB;
  }
  return { byRole, totalMB: Math.round(total * 10) / 10 };
}

/** The engine's own memory now. */
export function engineMemory(usage: NodeJS.MemoryUsage = process.memoryUsage()): MemoryReport["engine"] {
  return { rssMB: mb(usage.rss), heapUsedMB: mb(usage.heapUsed), externalMB: mb(usage.external), arrayBuffersMB: mb(usage.arrayBuffers) };
}

export interface MemoryDeps {
  /** The desktop app's process list (asks Electron's main process); absent or null elsewhere. */
  appMetrics?: () => Promise<ProcessMetric[] | null>;
}

export function registerMemoryRoute(app: FastifyInstance, deps: MemoryDeps): void {
  app.get("/api/debug/memory", async (): Promise<MemoryReport> => {
    const list = deps.appMetrics ? await deps.appMetrics().catch(() => null) : null;
    return { engine: engineMemory(), processes: list ? summarizeProcesses(list) : null };
  });
}
