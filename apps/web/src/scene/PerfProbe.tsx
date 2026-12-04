// Performance probe (M20 20.1.1 / 20.2a): measured numbers instead of guesses. On when the page is
// opened with `?perf`, or with Settings → General → "Show performance numbers"; then
// `window.__bpPerf` gives frame times, the renderer's counts (draw calls, triangles, geometries,
// textures, shader programs) and memory: the page's JavaScript memory and an estimate of what the
// 3D scene keeps on the graphics card. Nothing is sent anywhere.
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { BufferGeometry, Light, Material, Mesh, Object3D, Texture } from "three";
import { marksBetween } from "../perf/marks";

export interface SlowFrame {
  at: number;
  ms: number;
  before: number;
  update: number;
  draw: number;
  marks: string[];
  atRest?: boolean;
}

export interface PerfSample {
  frames: number;
  /** Redraws a second since the last reset (0 at rest when drawing on demand). */
  redrawsPerSecond: number;
  /**
   * Frames over 50 ms since the last reset: when (ms after the reset), how long, and where the time
   * went: `before` = outside the frame (React updates, effects, page layout, garbage collection,
   * waiting for the graphics card), `update` = the scene's per-frame code, `draw` = three.js
   * drawing; `marks` = what happened just before (arrival, shadow redraw…). `atRest`: after a pause,
   * so nothing was moving and the slow frame couldn't be seen.
   */
  slow: SlowFrame[];
  /** Frame time in ms: median, 95th percentile, worst. */
  frameMs: { p50: number; p95: number; max: number };
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  /** Page JavaScript memory (Chromium only, else null) and the 3D scene's graphics-memory estimate, MB. */
  memory: { jsHeapMB: number | null; gpu: { texturesMB: number; geometryMB: number; shadowMB: number; totalMB: number } };
}

declare global {
  interface Window {
    __bpPerf?: { sample(): PerfSample; reset(): void; programKeys(): string[]; notUploaded(): string[]; renderer(): unknown; three(): { gl: unknown; scene: unknown; camera: unknown } };
  }
}

export const perfEnabled = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("perf");

/** Percentile of a sorted list. */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

const MB = 1024 * 1024;
/** Frames further apart than this are a pause (nothing to draw), not a frame time. */
export const IDLE_GAP_MS = 250;
/** A frame longer than this is a visible stutter. */
export const SLOW_MS = 50;
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Bytes a texture takes on the graphics card: 4 bytes a pixel, plus a third for mipmaps. */
export function textureBytes(width: number, height: number, mipmaps: boolean): number {
  return width * height * 4 * (mipmaps ? 4 / 3 : 1);
}

/** Bytes of a geometry's buffers (positions, normals, uvs, index, instance data). */
export function geometryBytes(g: Pick<BufferGeometry, "attributes" | "index">): number {
  let b = 0;
  for (const a of Object.values(g.attributes)) b += (a as { array?: { byteLength: number } }).array?.byteLength ?? 0;
  return b + (g.index?.array.byteLength ?? 0);
}

/** The 3D scene's graphics memory, estimated from what is in it (unique textures and geometries, shadow maps). */
function gpuEstimate(scene: Object3D): PerfSample["memory"]["gpu"] {
  const textures = new Set<Texture>();
  const geometries = new Set<BufferGeometry>();
  let shadow = 0;
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry as BufferGeometry);
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const m of mats as (Material & Record<string, unknown>)[])
      for (const v of Object.values(m)) if (v && typeof v === "object" && (v as Texture).isTexture) textures.add(v as Texture);
    const light = o as Light & { shadow?: { mapSize: { x: number; y: number } } };
    if (light.isLight && light.castShadow && light.shadow) shadow += light.shadow.mapSize.x * light.shadow.mapSize.y * 4;
  });
  let tex = 0;
  for (const t of textures) {
    const img = t.image as { width?: number; height?: number } | undefined;
    if (img?.width && img.height) tex += textureBytes(img.width, img.height, t.generateMipmaps);
  }
  let geo = 0;
  for (const g of geometries) geo += geometryBytes(g);
  return { texturesMB: round1(tex / MB), geometryMB: round1(geo / MB), shadowMB: round1(shadow / MB), totalMB: round1((tex + geo + shadow) / MB) };
}

/** Page JavaScript memory in MB (Chromium's performance.memory; Electron has it), else null. */
export function jsHeapMB(): number | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return m ? round1(m.usedJSHeapSize / MB) : null;
}

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const times = useRef<number[]>([]);
  const last = useRef(0);
  const since = useRef(performance.now());
  const count = useRef(0);
  const slow = useRef<SlowFrame[]>([]);
  // Frame anatomy: when the frame's code starts, when drawing starts and ends.
  const frameStart = useRef(0);
  const prevDrawEnd = useRef(0);
  const prevFrameStart = useRef(0);
  useEffect(() => {
    const draw = gl.render.bind(gl);
    gl.render = (scene, camera) => {
      // Only the frame's main draw to the screen counts. Three.js's render() also draws off-screen
      // pictures (the reflections' six cube faces, the warm-up), outside or inside a frame: those
      // used a stale start time and showed as seconds-long "frames" (user's report, 29/11/2026).
      const main = frameStart.current > 0 && gl.getRenderTarget() === null;
      if (!main) return draw(scene, camera);
      const a = performance.now();
      draw(scene, camera);
      const b = performance.now();
      const start = frameStart.current;
      frameStart.current = 0;
      const interval = prevFrameStart.current ? start - prevFrameStart.current : 0;
      const before = prevDrawEnd.current ? start - prevDrawEnd.current : 0;
      const work = b - start;
      const moving = interval > 0 && interval < IDLE_GAP_MS;
      if ((moving && interval > SLOW_MS) || (!moving && work > SLOW_MS))
        slow.current.push({
          at: Math.round(start - since.current),
          ms: round1(moving ? interval : work),
          before: round1(moving ? before : 0),
          update: round1(a - start),
          draw: round1(b - a),
          marks: marksBetween(prevFrameStart.current || start - 1000, b),
          ...(moving ? {} : { atRest: true }),
        });
      prevDrawEnd.current = b;
      prevFrameStart.current = start;
    };
    return () => {
      gl.render = draw;
    };
  }, [gl]);
  // Runs first in every frame (before the camera controls and the scene's own code).
  useFrame(() => {
    frameStart.current = performance.now();
  }, -1000);
  useFrame(() => {
    const now = performance.now();
    count.current += 1;
    // A gap longer than this is the view resting between redraws (drawing on demand), not a slow frame.
    if (last.current && now - last.current < IDLE_GAP_MS) {
      times.current.push(now - last.current);
    }
    last.current = now;
    if (times.current.length > 2000) times.current.shift();
  });
  useEffect(() => {
    window.__bpPerf = {
      sample: () => {
        const sorted = [...times.current].sort((a, b) => a - b);
        return {
          frames: sorted.length,
          slow: [...slow.current],
          redrawsPerSecond: round1((count.current * 1000) / Math.max(1, performance.now() - since.current)),
          frameMs: { p50: round1(percentile(sorted, 50)), p95: round1(percentile(sorted, 95)), max: round1(sorted.at(-1) ?? 0) },
          calls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
          geometries: gl.info.memory.geometries,
          textures: gl.info.memory.textures,
          programs: gl.info.programs?.length ?? 0,
          memory: { jsHeapMB: jsHeapMB(), gpu: gpuEstimate(scene) },
        };
      },
      // The renderer itself, for timing experiments from the browser's console (developer use).
      renderer: () => gl,
      three: () => ({ gl, scene, camera: cameraRef.current }),
      // Which shader programs exist (material type + three's cache key), to see what a move adds.
      programKeys: () => (gl.info.programs ?? []).map((p) => `${(p as { name?: string }).name ?? "?"} ${(p as { cacheKey?: string }).cacheKey ?? ""}`),
      // Textures in the scene not yet on the graphics card (a first draw would upload them).
      notUploaded: () => {
        const out: string[] = [];
        const seen = new Set<Texture>();
        scene.traverse((o) => {
          const mesh = o as Mesh;
          const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
          for (const m of mats as (Material & Record<string, unknown>)[])
            for (const [k, v] of Object.entries(m))
              if (v && typeof v === "object" && (v as Texture).isTexture && !seen.has(v as Texture)) {
                seen.add(v as Texture);
                const props = gl.properties.get(v as Texture) as { __webglTexture?: unknown };
                if (!props.__webglTexture) {
                  const img = (v as Texture).image as { width?: number; height?: number } | undefined;
                  let path = "";
                  for (let p: Object3D | null = o; p && path.length < 80; p = p.parent) path = `${p.type}${p.name ? `:${p.name}` : ""}/${path}`;
                  out.push(`${m.type}.${k} ${img?.width}x${img?.height} visible=${o.visible} ${path}`);
                }
              }
        });
        return out;
      },
      reset: () => {
        times.current = [];
        last.current = 0;
        count.current = 0;
        slow.current = [];
        since.current = performance.now();
      },
    };
    return () => {
      delete window.__bpPerf;
    };
  }, [gl, scene]);
  return null;
}
