// M20 20.2a: the performance check. A fixed camera tour (rest at the whiteboard, the learning table
// and the build table; each move between them) with the probe's numbers and the app's memory, so
// numbers from different computers or versions compare (pure, unit-tested with fakes).
import type { PerfSample } from "../scene/PerfProbe";

export type CheckView = "learn-board" | "learn-table" | "build";

export interface AppMemory {
  /** Engine (API + database) MB, and every BreadPilot process in MB (desktop app only). */
  engineMB: number;
  processes: { totalMB: number; byRole: Record<string, { memoryMB: number }> } | null;
}

export interface CheckDeps {
  go(view: CheckView): void;
  wait(ms: number): Promise<void>;
  sample(): PerfSample;
  reset(): void;
  memory(): Promise<AppMemory | null>;
}

export interface CheckRow {
  name: string;
  kind: "rest" | "move";
  sample: PerfSample;
}

export interface CheckResult {
  rows: CheckRow[];
  /** Renderer resources at the start and the end: growth after one tour hints at a leak. */
  growth: { geometries: number; textures: number; programs: number };
  memoryStart: AppMemory | null;
  memoryEnd: AppMemory | null;
}

/** Long enough for any camera move (the longest is 1.9 s). */
export const MOVE_MS = 2200;
export const SETTLE_MS = 1500;
export const REST_MS = 3000;

const STEPS: { kind: "rest" | "move"; view: CheckView; name: string }[] = [
  { kind: "rest", view: "learn-board", name: "Rest: whiteboard" },
  { kind: "move", view: "learn-table", name: "Move: whiteboard → table" },
  { kind: "rest", view: "learn-table", name: "Rest: learning table" },
  { kind: "move", view: "build", name: "Move: table → build" },
  { kind: "rest", view: "build", name: "Rest: build table" },
  { kind: "move", view: "learn-board", name: "Move: build → whiteboard" },
];

export async function runPerfCheck(d: CheckDeps, onStep?: (name: string) => void): Promise<CheckResult> {
  d.go("learn-board");
  await d.wait(MOVE_MS);
  // Memory is read only before and after the tour, at rest: reading it stalls a frame (PerfOverlay).
  const memoryStart = await d.memory();
  await d.wait(500);
  const start = d.sample();
  const rows: CheckRow[] = [];
  for (const s of STEPS) {
    onStep?.(s.name);
    if (s.kind === "rest") {
      d.go(s.view);
      await d.wait(SETTLE_MS);
      d.reset();
      await d.wait(REST_MS);
    } else {
      d.reset();
      d.go(s.view);
      await d.wait(MOVE_MS);
    }
    rows.push({ name: s.name, kind: s.kind, sample: d.sample() });
  }
  const end = d.sample();
  return {
    rows,
    growth: { geometries: end.geometries - start.geometries, textures: end.textures - start.textures, programs: end.programs - start.programs },
    memoryStart,
    memoryEnd: await d.memory(),
  };
}

const fps = (ms: number) => (ms > 0 ? Math.round(1000 / ms) : 0);

/** The result as plain text to copy into a message or MEMORY.md. */
export function formatPerfReport(r: CheckResult, meta: { app: string; quality?: string; screen: string }): string {
  const lines = [`BreadPilot ${meta.app} performance check (${meta.screen}${meta.quality ? `, ${meta.quality}` : ""})`, ""];
  lines.push("Step | redraws/s | ms p50 / p95 / max | fps while drawing | draw calls | triangles");
  for (const row of r.rows) {
    const s = row.sample;
    lines.push(`${row.name} | ${s.redrawsPerSecond} | ${s.frameMs.p50} / ${s.frameMs.p95} / ${s.frameMs.max} | ${fps(s.frameMs.p50)} | ${s.calls} | ${s.triangles}`);
  }
  const slowRows = r.rows.filter((row) => row.sample.slow?.length);
  if (slowRows.length) {
    lines.push("");
    lines.push("Slow frames (when after the step started; where the time went: before the frame / scene code / drawing; what happened just before):");
    for (const row of slowRows)
      for (const s of row.sample.slow)
        lines.push(`${row.name}: ${s.ms} ms at +${s.at} ms${s.atRest ? " (at rest, not visible)" : ""} = ${s.before} / ${s.update} / ${s.draw}${s.marks.length ? ` [${s.marks.join(", ")}]` : ""}`);
  }
  const last = r.rows.at(-1)?.sample;
  lines.push("");
  lines.push("Reading it: at rest 0 redraws/s is the aim (nothing changes, nothing is drawn). A move's redraws/s is averaged over the whole step, including the stop after it; \"fps while drawing\" is the speed during the move. Draw calls and triangles are from the last frame drawn. A max over 50 ms is a visible stutter.");
  lines.push("");
  if (last) lines.push(`3D memory (estimate): ${last.memory.gpu.totalMB} MB (textures ${last.memory.gpu.texturesMB}, shapes ${last.memory.gpu.geometryMB}, shadows ${last.memory.gpu.shadowMB}); page JavaScript: ${last.memory.jsHeapMB ?? "n/a"} MB`);
  const mem = (m: AppMemory | null) => (m ? (m.processes ? `${m.processes.totalMB} MB in all (${Object.entries(m.processes.byRole).filter(([, v]) => v.memoryMB > 0).map(([k, v]) => `${k} ${v.memoryMB}`).join(", ")})` : `engine ${m.engineMB} MB`) : "n/a");
  lines.push(`App memory: start ${mem(r.memoryStart)}; end ${mem(r.memoryEnd)}`);
  lines.push(`After the tour: geometries ${signed(r.growth.geometries)}, textures ${signed(r.growth.textures)}, shader programs ${signed(r.growth.programs)}`);
  return lines.join("\n");
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
