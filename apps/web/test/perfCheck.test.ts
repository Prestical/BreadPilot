// M20 20.2a: the performance check's tour and report (src/perf/check.ts) and the probe's helpers.
import { describe, expect, it } from "vitest";
import { formatPerfReport, MOVE_MS, REST_MS, runPerfCheck, type CheckView } from "../src/perf/check";
import { geometryBytes, percentile, textureBytes, type PerfSample } from "../src/scene/PerfProbe";

const sample = (over: Partial<PerfSample> = {}): PerfSample => ({
  frames: 180,
  redrawsPerSecond: 60,
  slow: [],
  frameMs: { p50: 16.7, p95: 18.2, max: 31 },
  calls: 120,
  triangles: 9000,
  geometries: 200,
  textures: 40,
  programs: 20,
  memory: { jsHeapMB: 85.2, gpu: { texturesMB: 40, geometryMB: 6, shadowMB: 16, totalMB: 62 } },
  ...over,
});

describe("performance check", () => {
  it("visits every view, resting and moving, in a fixed order", async () => {
    const visits: CheckView[] = [];
    const waits: number[] = [];
    let resets = 0;
    const r = await runPerfCheck({
      go: (v) => visits.push(v),
      wait: async (ms) => void waits.push(ms),
      sample: () => sample(),
      reset: () => void (resets += 1),
      memory: async () => ({ engineMB: 600, processes: null }),
    });
    expect(visits).toEqual(["learn-board", "learn-board", "learn-table", "learn-table", "build", "build", "learn-board"]);
    expect(r.rows.map((x) => x.kind)).toEqual(["rest", "move", "rest", "move", "rest", "move"]);
    expect(resets).toBe(6);
    expect(waits.filter((w) => w === REST_MS)).toHaveLength(3);
    expect(waits.filter((w) => w === MOVE_MS).length).toBeGreaterThanOrEqual(3);
  });

  it("reports growth of renderer resources over the tour", async () => {
    let n = 0;
    const r = await runPerfCheck({
      go: () => {},
      wait: async () => {},
      sample: () => sample({ geometries: 200 + n++, textures: 40, programs: 20 + (n > 3 ? 12 : 0) }),
      reset: () => {},
      memory: async () => null,
    });
    expect(r.growth.geometries).toBeGreaterThan(0);
    expect(r.growth.programs).toBe(12);
    const text = formatPerfReport(r, { app: "0.4.0-beta", screen: "1440x900 @2x", quality: "Balanced" });
    expect(text).toContain("Rest: whiteboard | 60 | 16.7 / 18.2 / 31 | 60 | 120 | 9000");
    expect(text).toContain("3D memory (estimate): 62 MB");
    expect(text).toContain("shader programs +12");
    expect(text).toContain("at rest 0 redraws/s is the aim");
    expect(text).toContain("App memory: start n/a");
  });

  it("lists when slow frames happened in a step", () => {
    const text = formatPerfReport(
      { rows: [{ name: "Move: table → build", kind: "move", sample: sample({ slow: [{ at: 40, ms: 97.5, before: 80, update: 2, draw: 15, marks: ["arrived", "shadow redraw"] }, { at: 1800, ms: 61, before: 0, update: 1, draw: 60, marks: [], atRest: true }] }) }], growth: { geometries: 0, textures: 0, programs: 0 }, memoryStart: null, memoryEnd: null },
      { app: "0.4.0-beta", screen: "1643x1032" },
    );
    expect(text).toContain("Move: table → build: 97.5 ms at +40 ms = 80 / 2 / 15 [arrived, shadow redraw]");
    expect(text).toContain("Move: table → build: 61 ms at +1800 ms (at rest, not visible) = 0 / 1 / 60");
  });

  it("names the processes' memory in the report", () => {
    const text = formatPerfReport(
      { rows: [{ name: "Rest: whiteboard", kind: "rest", sample: sample() }], growth: { geometries: 0, textures: 0, programs: 0 }, memoryStart: { engineMB: 600, processes: { totalMB: 1200, byRole: { window: { memoryMB: 300 }, other: { memoryMB: 0 } } } }, memoryEnd: null },
      { app: "0.4.0-beta", screen: "1440x900" },
    );
    expect(text).toContain("1200 MB in all (window 300)");
  });
});

describe("probe helpers", () => {
  it("percentiles, texture and geometry sizes", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 50)).toBe(0);
    expect(textureBytes(1024, 1024, false)).toBe(4 * 1024 * 1024);
    expect(textureBytes(1024, 1024, true)).toBeCloseTo((4 * 1024 * 1024 * 4) / 3, 0);
    expect(geometryBytes({ attributes: { position: { array: new Float32Array(9) }, normal: { array: new Float32Array(9) } }, index: { array: new Uint16Array(3) } } as never)).toBe(9 * 4 * 2 + 6);
  });
});
