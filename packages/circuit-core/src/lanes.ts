// Wire lanes seen from above (M22, boards beside the breadboard): the one place that decides how a jumper
// from a header socket runs, so the 3D scene draws it (apps/web/src/scene/wires.ts) and the layout engine
// scores it (layout.ts) the same way. Units: the scene's millimetres, x across the breadboard, z along it.

/** Two wires closer than this seen from above meet (two tube radii of 0.55 mm and a little air). */
export const LANE_MEET = 2 * 0.55 + 0.3;
/** The first lane this far out from the sockets, the next ones this far apart (mm). */
export const LANE_FIRST = 3.5;
export const LANE_GAP = LANE_MEET + 0.5;

export type PlanPoint = readonly [number, number];

/** A wire seen from above; `socket`: which end is in a header socket (its run leaves the header straight out). */
export interface LaneWire {
  id: string;
  from: PlanPoint;
  to: PlanPoint;
  socket?: "from" | "to";
}

/**
 * Each wire's run seen from above: corner points from one end to the other. Header wires that go far
 * along the header get a lane each, the one going farthest nearest the header, so lanes and wires don't
 * cross; every other wire runs straight.
 */
export function laneRuns(wires: LaneWire[]): Map<string, PlanPoint[]> {
  const runs = new Map<string, PlanPoint[]>(wires.map((w) => [w.id, [w.from, w.to]]));
  const laned = wires.filter((w) => w.socket);
  for (const sign of [1, -1]) {
    const group = laned
      .map((w) => {
        const s = w.socket === "from" ? w.from : w.to;
        const e = w.socket === "from" ? w.to : w.from;
        return { w, s, e, along: (e[1] - s[1]) * sign, out: Math.sign(e[0] - s[0]) || 1 };
      })
      .filter((g) => g.along > 2 * LANE_FIRST)
      .sort((a, b) => b.e[1] * sign - a.e[1] * sign);
    group.forEach((g, k) => {
      const x = g.s[0] + g.out * (LANE_FIRST + k * LANE_GAP);
      // Only while the lane lies between the socket and the other end; past it the wire goes straight.
      if ((x - g.e[0]) * g.out > -1) return;
      const run: PlanPoint[] = [g.s, [x, g.s[1]], [x, g.e[1]], g.e];
      runs.set(g.w.id, g.w.socket === "from" ? run : [...run].reverse());
    });
  }
  return runs;
}

const turn = (o: PlanPoint, p: PlanPoint, q: PlanPoint) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
function segmentsCross(a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint): boolean {
  const d1 = turn(c, d, a), d2 = turn(c, d, b), d3 = turn(a, b, c), d4 = turn(a, b, d);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}
const samePoint = (p: PlanPoint, q: PlanPoint) => Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) < 0.01;

function pointToSegment(p: PlanPoint, s: PlanPoint, e: PlanPoint): number {
  const vx = e[0] - s[0], vz = e[1] - s[1];
  const len = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - s[0]) * vx + (p[1] - s[1]) * vz) / len));
  return Math.hypot(p[0] - (s[0] + t * vx), p[1] - (s[1] + t * vz));
}

/** The closest two runs come seen from above (0 when they cross); Infinity for runs that share an end. */
export function runsGap(a: PlanPoint[], b: PlanPoint[]): number {
  if ([a[0]!, a.at(-1)!].some((p) => samePoint(p, b[0]!) || samePoint(p, b.at(-1)!))) return Infinity;
  let gap = Infinity;
  for (let i = 1; i < a.length; i++) {
    for (let k = 1; k < b.length; k++) {
      if (segmentsCross(a[i - 1]!, a[i]!, b[k - 1]!, b[k]!)) return 0;
      gap = Math.min(gap, pointToSegment(a[i - 1]!, b[k - 1]!, b[k]!), pointToSegment(a[i]!, b[k - 1]!, b[k]!), pointToSegment(b[k - 1]!, a[i - 1]!, a[i]!), pointToSegment(b[k]!, a[i - 1]!, a[i]!));
    }
  }
  return gap;
}

/** Whether two runs cross seen from above (runs that share an end don't count). */
export function runsCross(a: PlanPoint[], b: PlanPoint[]): boolean {
  if ([a[0]!, a.at(-1)!].some((p) => samePoint(p, b[0]!) || samePoint(p, b.at(-1)!))) return false;
  for (let i = 1; i < a.length; i++) for (let k = 1; k < b.length; k++) if (segmentsCross(a[i - 1]!, a[i]!, b[k - 1]!, b[k]!)) return true;
  return false;
}
