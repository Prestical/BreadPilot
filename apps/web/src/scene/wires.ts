// Wire routing for the 3D scene (M22, boards beside the breadboard): each jumper goes straight up out of its plug, bends, runs level, bends and goes down; its run height clears the parts and plugs under it and the wires it crosses.
import { CatmullRomCurve3, Vector3 } from "three";
import { laneRuns } from "@breadpilot/circuit-core";
import type { Box3 } from "./bounds";
import type { Vec3 } from "./coords";

/** Where the wire leaves its plug, above the hole or socket it is in (mm). */
export const PLUG_TOP = 7;
/** A drawn plug: where it stands (its end, a hole or a socket opening, at that end's own height) and its sleeve's top, which the tube must start inside. */
export const plugStand = (end: Vec3): { base: Vec3; top: number } => ({ base: end, top: end[1] + PLUG_TOP - 0.1 });
/** The wire tube's radius (mm). */
export const TUBE_R = 0.55;
/** A plug's radius at its widest (the grip), for the clearance of wires passing over it. */
const PLUG_R = 1.05;
/** Room left between a wire and what it passes over or under (mm). */
const CLEAR = 1.5;
/** Run heights of wires that meet are at least this far apart: one tube width and a gap. */
export const LEVEL_STEP = 2 * TUBE_R + 1.4;
/** Two wires closer than this seen from above meet (two tube radii and a little air). */
const MEET = 2 * TUBE_R + 0.3;
/** The bends' radius (mm), smaller on short wires. */
const BEND = 3;


type P2 = readonly [number, number];
const plan = (p: Vec3): P2 => [p[0], p[2]];
const sameSpot = (a: Vec3, b: Vec3) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[2] - b[2]) < 0.01;

function pointToSeg(p: P2, s: P2, e: P2): number {
  const vx = e[0] - s[0];
  const vz = e[1] - s[1];
  const len = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - s[0]) * vx + (p[1] - s[1]) * vz) / len));
  return Math.hypot(p[0] - (s[0] + t * vx), p[1] - (s[1] + t * vz));
}

/** Whether two segments cross seen from above (touching ends don't count). */
export function crossesFromAbove(a: Vec3, b: Vec3, c: Vec3, d: Vec3): boolean {
  const [A, B, C, D] = [plan(a), plan(b), plan(c), plan(d)];
  const o = (p: P2, q: P2, r: P2) => Math.sign(Math.round(((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) * 1000));
  return o(C, D, A) * o(C, D, B) < 0 && o(A, B, C) * o(A, B, D) < 0;
}

/** The closest distance between two segments seen from above. */
export function gapFromAbove(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number {
  if (crossesFromAbove(a, b, c, d)) return 0;
  const [A, B, C, D] = [plan(a), plan(b), plan(c), plan(d)];
  return Math.min(pointToSeg(A, C, D), pointToSeg(B, C, D), pointToSeg(C, A, B), pointToSeg(D, A, B));
}

/** Where a wire's plug top is: the wire starts there. */
const plugTop = (p: Vec3): Vec3 => [p[0], p[1] + PLUG_TOP - 0.6, p[2]];

/** The lowest run height a wire can have: above its own plugs with room for the bends. */
const minLevel = (w: WireEnds) => Math.max(plugTop(w.from)[1], plugTop(w.to)[1]) + BEND;

/** A wire's run seen from above: corner points from one end to the other. */
type Plan = P2[];

/** Points every half millimetre along a plan, for checking what lies under it. */
function planSamples(run: Plan): P2[] {
  const out: P2[] = [];
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!;
    const b = run[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let k = 0; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** Whether a box lies under a run (seen from above), grown by `margin`. */
const underRun = (run: Plan, box: Box3, margin: number) =>
  planSamples(run).some(([x, z]) => x >= box.min[0] - margin && x <= box.max[0] + margin && z >= box.min[2] - margin && z <= box.max[2] + margin);

/** The closest a point comes to a run seen from above. */
const pointToPlan = (p: P2, run: Plan) => Math.min(...run.slice(1).map((b, i) => pointToSeg(p, run[i]!, b)));

/** The closest two runs come seen from above (0 when they cross). */
function planGap(r: Plan, q: Plan): number {
  let gap = Infinity;
  for (let i = 1; i < r.length; i++) {
    for (let k = 1; k < q.length; k++) {
      const a: Vec3 = [r[i - 1]![0], 0, r[i - 1]![1]];
      const b: Vec3 = [r[i]![0], 0, r[i]![1]];
      gap = Math.min(gap, gapFromAbove(a, b, [q[k - 1]![0], 0, q[k - 1]![1]], [q[k]![0], 0, q[k]![1]]));
    }
  }
  return gap;
}

/** A plug standing in a hole or socket, as a box (for wires that pass over it). */
export const plugBox = (p: Vec3): Box3 => ({ min: [p[0] - PLUG_R, p[1], p[2] - PLUG_R], max: [p[0] + PLUG_R, p[1] + PLUG_TOP, p[2] + PLUG_R] });

/** A wire's route: its run's height and its run seen from above (corner points from one end to the other). */
export interface Route {
  level: number;
  run: [number, number][];
}

/** How far a nudged run moves sideways (mm): clear of the other wire with a little air. */
const NUDGE = MEET + 0.6;

/** A wire whose end is in a header socket: which end, so its run can leave the header straight out. */
export interface WireEnds {
  id: string;
  from: Vec3;
  to: Vec3;
  socket?: "from" | "to";
}

/**
 * Routes for all the wires on a table at once. Wires from a header leave it straight out to a lane of their own and run along it (no fan of nearly parallel
 * wires); a wire whose run would lie along another's moves sideways; then each run is as low as it can be (its plugs, the parts and other plugs under it),
 * with wires that meet seen from above at least LEVEL_STEP apart, the one over the other's end on top.
 */
export function wireRoutes(wires: WireEnds[], parts: Box3[]): Map<string, Route> {
  const length = (w: WireEnds) => Math.hypot(w.to[0] - w.from[0], w.to[2] - w.from[2]);
  const shares = (w: WireEnds, o: WireEnds) => sameSpot(w.from, o.from) || sameSpot(w.from, o.to) || sameSpot(w.to, o.from) || sameSpot(w.to, o.to);
  const runs = new Map<string, Plan>(wires.map((w) => [w.id, [plan(w.from), plan(w.to)]]));

  // Lanes (circuit-core lanes.ts, shared with the layout engine's scoring): header wires that go far along the
  // header get a lane each, the one going farthest nearest the header, so lanes and wires don't cross.
  for (const [id, run] of laneRuns(wires.map((w) => ({ id: w.id, from: plan(w.from), to: plan(w.to), ...(w.socket ? { socket: w.socket } : {}) })))) runs.set(id, run.map((p) => [p[0], p[1]]));

  // Nudges, longest wire first stays put: a straight run that would pass over another's end while that one passes over its end moves sideways.
  const over = (run: Plan, o: WireEnds) => [o.from, o.to].some((p) => pointToPlan(plan(p), run) <= MEET);
  const order = [...wires].sort((a, b) => length(b) - length(a));
  const placed: WireEnds[] = [];
  for (const w of order) {
    const base = runs.get(w.id)!;
    if (base.length === 2) {
      const len = length(w) || 1;
      const perp: P2 = [-(w.to[2] - w.from[2]) / len, (w.to[0] - w.from[0]) / len];
      const shifted = (k: number): Plan => base.map((p) => [p[0] + perp[0] * k * NUDGE, p[1] + perp[1] * k * NUDGE]);
      const clash = (run: Plan) => placed.some((o) => !shares(w, o) && over(run, o) && over(runs.get(o.id)!, w));
      const k = [0, 1, -1, 2, -2, 3, -3].find((n) => !clash(shifted(n))) ?? 0;
      runs.set(w.id, shifted(k));
    }
    placed.push(w);
  }

  const ends = wires.flatMap((w) => [w.from, w.to].map((p) => ({ id: w.id, at: p, box: plugBox(p) })));
  const floor = new Map<string, number>();
  for (const w of wires) {
    const run = runs.get(w.id)!;
    let level = minLevel(w);
    for (const box of parts) if (underRun(run, box, TUBE_R + 0.2)) level = Math.max(level, box.max[1] + CLEAR + TUBE_R);
    for (const e of ends) {
      if (e.id === w.id || sameSpot(e.at, w.from) || sameSpot(e.at, w.to)) continue;
      if (underRun(run, e.box, TUBE_R)) level = Math.max(level, e.box.max[1] + CLEAR + TUBE_R);
    }
    floor.set(w.id, level);
  }
  // Which wire must be above which: the one whose run passes over the other's end; otherwise the longer one.
  const above = new Map<string, Set<string>>(wires.map((w) => [w.id, new Set()]));
  for (let i = 0; i < wires.length; i++) {
    for (let j = i + 1; j < wires.length; j++) {
      const w = wires[i]!;
      const o = wires[j]!;
      if (shares(w, o)) continue;
      const wr = runs.get(w.id)!;
      const or = runs.get(o.id)!;
      const wOverO = over(wr, o);
      const oOverW = over(or, w);
      if (planGap(wr, or) > MEET && !wOverO && !oOverW) continue;
      const top = wOverO && !oOverW ? w : oOverW && !wOverO ? o : length(w) >= length(o) ? w : o;
      above.get(top.id)!.add((top === w ? o : w).id);
    }
  }
  const levels = new Map<string, number>();
  const visiting = new Set<string>();
  const levelOf = (id: string): number => {
    const known = levels.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return floor.get(id)!; // a loop of "above" (rare): broken here
    visiting.add(id);
    let level = floor.get(id)!;
    for (const low of above.get(id)!) level = Math.max(level, levelOf(low) + LEVEL_STEP);
    visiting.delete(id);
    levels.set(id, level);
    return level;
  };
  return new Map(wires.map((w) => [w.id, { level: levelOf(w.id), run: runs.get(w.id)!.map((p) => [p[0], p[1]] as [number, number]) }]));
}

/** A wire's control points: up out of its plug, along its run at `level` (corners as given), down into the other plug; the drawn tube is a smooth curve through them. */
export function wirePath(from: Vec3, to: Vec3, level: number, run: readonly (readonly [number, number])[] = [[from[0], from[2]], [to[0], to[2]]]): Vec3[] {
  const a = plugTop(from);
  const b = plugTop(to);
  const pts = run.map(([x, z]): Vec3 => [x, level, z]);
  const total = run.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - run[i]![0], p[1] - run[i]![1]), 0);
  if (total < 1e-6) return [a, [a[0], level, a[2]], b];
  const r = Math.max(0.3, Math.min(BEND, total / 2 - 0.01, level - Math.max(a[1], b[1])));
  // The run's first and last points move a bend's length inward, so the wire rounds over from its rising leg.
  const inward = (p: Vec3, q: Vec3): Vec3 => {
    const d = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1;
    const t = Math.min(r, d / 2) / d;
    return [p[0] + (q[0] - p[0]) * t, level, p[2] + (q[2] - p[2]) * t];
  };
  const first = inward(pts[0]!, pts[1]!);
  const last = inward(pts.at(-1)!, pts.at(-2)!);
  // Each inner corner gets a point just before and after it, so the smooth curve turns tightly instead of swinging out toward a neighbour.
  const near = (p: Vec3, q: Vec3): Vec3 => {
    const d = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1;
    const t = Math.min(0.8, d / 3) / d;
    return [p[0] + (q[0] - p[0]) * t, level, p[2] + (q[2] - p[2]) * t];
  };
  const inner = pts.slice(1, -1).flatMap((c, i) => [near(c, i === 0 ? first : pts[i]!), c, near(c, i === pts.length - 3 ? last : pts[i + 2]!)]);
  return [a, [a[0], level - r, a[2]], first, ...inner, last, [b[0], level - r, b[2]], b];
}

/** The smooth curve the tube is drawn along, as points (the same curve Jumper draws). */
export function wireCurve(path: Vec3[], segments = 64): Vec3[] {
  const curve = new CatmullRomCurve3(path.map((p) => new Vector3(...p)), false, "centripetal");
  return curve.getPoints(segments).map((v) => [v.x, v.y, v.z] as Vec3);
}

/** What a set of drawn wires looks like: crossings seen from above, the closest two wires come in 3D, parts they pass through, their highest point and longest length. */
export interface WireReport {
  crossings: number;
  minGap: number;
  /** The two wires that come closest, and where (scene mm). */
  closest: { ids: [string, string]; at: Vec3 } | null;
  partHits: string[];
  highest: number;
  longest: number;
}

function segDist(p: Vec3, a: Vec3, b: Vec3): number {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = v[0]! * v[0]! + v[1]! * v[1]! + v[2]! * v[2]! || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0]! + (p[1] - a[1]) * v[1]! + (p[2] - a[2]) * v[2]!) / len));
  return Math.hypot(p[0] - (a[0] + t * v[0]!), p[1] - (a[1] + t * v[1]!), p[2] - (a[2] + t * v[2]!));
}

/** Points every `step` mm along a polyline. */
function samples(path: Vec3[], step = 0.4): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]);
  }
  out.push(path.at(-1)!);
  return out;
}

export function wireReport(wires: (WireEnds & { path: Vec3[] })[], parts: Box3[]): WireReport {
  // The curves as drawn (Jumper draws a smooth curve through the path's points), densely sampled.
  const curves = new Map(wires.map((w) => [w.id, samples(wireCurve(w.path, 96), 0.4)]));
  let crossings = 0;
  let minGap = Infinity;
  let closest: WireReport["closest"] = null;
  for (let i = 0; i < wires.length; i++) {
    for (let j = i + 1; j < wires.length; j++) {
      const w = wires[i]!;
      const o = wires[j]!;
      if (crossesFromAbove(w.from, w.to, o.from, o.to)) crossings++;
      if (sameSpot(w.from, o.from) || sameSpot(w.from, o.to) || sameSpot(w.to, o.from) || sameSpot(w.to, o.to)) continue;
      const oc = curves.get(o.id)!;
      for (const p of curves.get(w.id)!) {
        for (let k = 1; k < oc.length; k++) {
          const d = segDist(p, oc[k - 1]!, oc[k]!);
          if (d < minGap) [minGap, closest] = [d, { ids: [w.id, o.id], at: p }];
        }
      }
    }
  }
  const inside = (p: Vec3, b: Box3, m: number) => p[0] > b.min[0] - m && p[0] < b.max[0] + m && p[1] > b.min[1] - m && p[1] < b.max[1] + m && p[2] > b.min[2] - m && p[2] < b.max[2] + m;
  const partHits = wires.filter((w) => curves.get(w.id)!.some((p) => parts.some((b) => inside(p, b, TUBE_R)))).map((w) => w.id);
  const highest = Math.max(0, ...wires.flatMap((w) => curves.get(w.id)!.map((p) => p[1])));
  const longest = Math.max(0, ...wires.map((w) => w.path.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - w.path[i]![0], p[1] - w.path[i]![1], p[2] - w.path[i]![2]), 0)));
  return { crossings, minGap, closest, partHits, highest, longest };
}
