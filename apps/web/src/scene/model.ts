import { picoPinHole, type BuildStep, type Resolved, type ResolvedEnd, type ResolvedPart, type Wire } from "@breadpilot/circuit-core";
import { BOARD, holePos, parseHoleKey, railPos, type Vec3 } from "./coords";
import type { JumperState } from "./Jumper";
import { unoObstacles, unoSocketPos, unoPos, UNO_SIZE } from "./uno";
import { shapeBounds, type Box3 } from "./bounds";
import { partShapes } from "./shapes";
import { wirePath, wireRoutes } from "./wires";
import type { ItemState } from "./shapes";

export interface SceneWire {
  id: string;
  from: Vec3;
  to: Vec3;
  color: string;
  state: JumperState;
  /** Arc height (see wireLifts): a wire that crosses a lower one goes over it. */
  lift?: number;
  /** Boards beside the breadboard (M22): the routed wire's control points (wires.ts), instead of an arc. */
  path?: Vec3[];
}

export interface ScenePart {
  /** React key; defaults to the part's ref (a part being removed and its new form share a ref). */
  key?: string;
  part: ResolvedPart;
  state: ItemState;
  lit?: boolean;
}

/** Everything the 3D view draws. Built by pure functions so the scene stays a dumb renderer. */
export interface SceneModel {
  /** The board's state on the table ("pico": named before M22, it is the board's whichever board it is). */
  pico: "hidden" | "ghost" | "done";
  /** The board on the table when it isn't the Pico (M22: "arduino-uno-r3"). */
  board?: string;
  parts: ScenePart[];
  wires: SceneWire[];
  /** Target keys to glow ("27g", "RR-:12", "pin:20"). */
  highlights: string[];
  /** Points the camera should frame; null = keep the current view. */
  focus: Vec3[] | null;
}

export const EMPTY_SCENE: SceneModel = { pico: "done", parts: [], wires: [], highlights: [], focus: null };

const endRow = (e: ResolvedEnd) => (e.kind === "hole" ? e.hole.row : e.kind === "rail" ? e.row : undefined);

export function endPos(end: ResolvedEnd, other: ResolvedEnd): Vec3 {
  if (end.kind === "hole") return holePos(end.hole);
  // A header socket of the Uno beside the breadboard (M22): the wire's plug stands in the socket's opening.
  if (end.kind === "socket") return unoSocketPos(end.phys);
  return railPos(end.rail, end.row ?? endRow(other) ?? 32);
}

/** A jumper's own arc height from its length (the same formula Jumper used before wireLifts). */
export const baseLift = (from: Vec3, to: Vec3) => 5 + Math.min(18, Math.hypot(to[0] - from[0], to[2] - from[2]) * 0.18);

/** Closest distance between two segments seen from above (x, z). */
function segmentGap(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number {
  const P = (p: Vec3) => [p[0], p[2]] as const;
  const [A, B, C, D] = [P(a), P(b), P(c), P(d)];
  const cross = (o: readonly number[], p: readonly number[], q: readonly number[]) => (p[0]! - o[0]!) * (q[1]! - o[1]!) - (p[1]! - o[1]!) * (q[0]! - o[0]!);
  const d1 = cross(C, D, A), d2 = cross(C, D, B), d3 = cross(A, B, C), d4 = cross(A, B, D);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  const toSeg = (p: readonly number[], s: readonly number[], e: readonly number[]) => {
    const vx = e[0]! - s[0]!, vz = e[1]! - s[1]!;
    const len = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((p[0]! - s[0]!) * vx + (p[1]! - s[1]!) * vz) / len));
    return Math.hypot(p[0]! - (s[0]! + t * vx), p[1]! - (s[1]! + t * vz));
  };
  return Math.min(toSeg(A, C, D), toSeg(B, C, D), toSeg(C, A, B), toSeg(D, A, B));
}

/**
 * Arc heights for all the wires on a board at once (user, 11/11/2026: crossing wires went through
 * each other). Seen from above, wires that cross or run within a tube's width of each other must not
 * share a height: shorter wires stay low, and a wire that meets a lower one is lifted until it clears
 * it. A jumper rises straight up at its ends to 80 % of its height, so clearing means 80 % of the
 * upper one is at least 2.2 mm above the lower one's top. Wires that share a hole are left alone.
 */
export function wireLifts(segs: { id: string; from: Vec3; to: Vec3 }[]): Map<string, number> {
  const same = (p: Vec3, q: Vec3) => Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[2] - q[2]) < 0.01;
  const order = [...segs].sort((x, y) => Math.hypot(x.to[0] - x.from[0], x.to[2] - x.from[2]) - Math.hypot(y.to[0] - y.from[0], y.to[2] - y.from[2]));
  const lifts = new Map<string, number>();
  const placed: typeof segs = [];
  for (const w of order) {
    let lift = baseLift(w.from, w.to);
    for (const o of placed) {
      const shared = same(w.from, o.from) || same(w.from, o.to) || same(w.to, o.from) || same(w.to, o.to);
      if (shared || segmentGap(w.from, w.to, o.from, o.to) > 1.4) continue;
      lift = Math.max(lift, (lifts.get(o.id)! + 2.2) / 0.8);
    }
    lifts.set(w.id, lift);
    placed.push(w);
  }
  return lifts;
}

/** The parts' bodies on the board, and a board beside the breadboard's tall pieces, as boxes (what routed wires must pass over). */
export function partBoxes(resolved: Resolved): Box3[] {
  const parts = resolved.parts.flatMap((part) => {
    const box = shapeBounds(partShapes(part, "done"));
    return box ? [box] : [];
  });
  return resolved.board.placement.kind === "beside" ? [...parts, ...unoObstacles()] : parts;
}

export function resolvedWires(resolved: Resolved, wires: Wire[], state: (index: number) => JumperState | null): SceneWire[] {
  // Heights from every wire of the build (not only the ones shown yet), so a wire keeps its height
  // while the steps add the others.
  const all = resolved.wires.map((w) => ({
    id: `w${w.index}`,
    from: endPos(w.ends[0], w.ends[1]),
    to: endPos(w.ends[1], w.ends[0]),
    ...(w.ends[0].kind === "socket" ? { socket: "from" as const } : w.ends[1].kind === "socket" ? { socket: "to" as const } : {}),
  }));
  // A board beside the breadboard (the Uno, M22): every wire routed in lanes over the parts (wires.ts);
  // the Pico's wires keep their arcs.
  if (resolved.board.placement.kind === "beside") {
    const routes = wireRoutes(all, partBoxes(resolved));
    return resolved.wires.flatMap((w, i) => {
      const s = state(w.index);
      if (!s) return [];
      const { from, to, id } = all[i]!;
      const r = routes.get(id)!;
      return [{ id, from, to, color: wires[w.index]?.color ?? "yellow", state: s, path: wirePath(from, to, r.level, r.run) }];
    });
  }
  const lifts = wireLifts(all);
  return resolved.wires.flatMap((w, i) => {
    const s = state(w.index);
    if (!s) return [];
    const { from, to, id } = all[i]!;
    return [{ id, from, to, color: wires[w.index]?.color ?? "yellow", state: s, lift: lifts.get(id) }];
  });
}

/** Key → world position, for camera framing. Rails without a row are skipped. */
export function keyPos(key: string): Vec3 | null {
  const hole = parseHoleKey(key);
  if (hole) return holePos(hole);
  const rail = /^(R[LR][+-]):(\d+)$/.exec(key);
  if (rail) return railPos(rail[1] as never, Number(rail[2]));
  const pin = /^pin:(\d+)$/.exec(key);
  if (pin) return holePos(picoPinHole(Number(pin[1])));
  return null;
}

/**
 * Guided build: steps up to the current one are shown, later ones are hidden. `removed` (M9 change
 * steps): the board before the change; its parts and wires with a removal step are drawn until that
 * step (highlighted at it) and gone after it.
 */
export function buildScene(resolved: Resolved, wires: Wire[], steps: BuildStep[], current: number, removed?: { resolved: Resolved; wires: Wire[] }): SceneModel {
  const step = steps[current];
  // Only steps that put a part on the board (a removal step names the part it takes out).
  const stepOfPart = new Map(steps.filter((s) => s.kind === "place-part" && s.partRef).map((s) => [s.partRef!, s.index]));
  const stepOfWire = new Map(steps.filter((s) => s.wireIndex !== undefined).map((s) => [s.wireIndex!, s.index]));
  const picoStep = steps.find((s) => s.kind === "place-pico")?.index ?? 0;
  // M9 change steps (they start with "unplug"): parts and wires that stay have no step and are
  // already on the board, so they're shown as done.
  const changing = steps[0]?.kind === "unplug";
  const stateAt = (i: number | undefined): ItemState | null => (i === undefined ? (changing ? "done" : null) : i > current ? null : i === current ? "current" : "done");

  const parts: ScenePart[] = resolved.parts.flatMap((part) => {
    const s = stateAt(stepOfPart.get(part.ref));
    return s ? [{ part, state: s }] : [];
  });
  const sceneWires = resolvedWires(resolved, wires, (i) => stateAt(stepOfWire.get(i)));
  if (removed) {
    // Until it's taken out: on the board; at its step: highlighted; after: gone.
    const untilRemoved = (i: number | undefined): ItemState | null => (i === undefined || i < current ? null : i === current ? "current" : "done");
    const removeOfPart = new Map(steps.filter((s) => s.kind === "remove-part" && s.partRef).map((s) => [s.partRef!, s.index]));
    const removeOfWire = new Map(steps.filter((s) => s.kind === "remove-wire" && s.removedWire !== undefined).map((s) => [s.removedWire!, s.index]));
    for (const part of removed.resolved.parts) {
      const s = untilRemoved(removeOfPart.get(part.ref));
      if (s) parts.push({ key: `old-${part.ref}`, part, state: s });
    }
    for (const w of resolvedWires(removed.resolved, removed.wires, (i) => untilRemoved(removeOfWire.get(i)))) sceneWires.push({ ...w, id: `old-${w.id}` });
  }

  let focus: Vec3[] | null = null;
  const highlights: string[] = [];
  if (step) {
    // A board beside the breadboard (the Uno, M22): the header sockets the step is about.
    const sockets = step.focus.pins ?? [];
    // Intro/Pico/USB steps only move the camera; part and wire steps also light up their holes.
    if (step.kind === "place-part" || step.kind === "wire" || step.kind === "remove-part" || step.kind === "remove-wire") highlights.push(...step.focus.holes, ...sockets.map((n) => `pin:${n}`));
    const pts = [...step.focus.holes.map((k) => keyPos(k)).filter((p): p is Vec3 => !!p), ...sockets.map((n) => unoSocketPos(n))];
    const current = sceneWires.find((w) => w.id === `w${step.wireIndex}`);
    if (current) pts.push(current.from, current.to);
    focus = pts.length ? pts : null;
  }

  return {
    pico: current >= picoStep ? "done" : "ghost",
    ...(resolved.board.placement.kind === "beside" ? { board: resolved.board.id } : {}),
    parts,
    wires: sceneWires,
    highlights,
    focus,
  };
}

/**
 * Where the step pop-up is pinned: just past the board's right edge, level with the step's focus
 * points, so the card never covers the holes, pins or parts the step is about.
 */
export function popupAnchor(focus: SceneModel["focus"], board?: string): [number, number, number] | null {
  if (!focus?.length) return null;
  const sum = focus.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]);
  // The Uno lies on the breadboard's right: the card goes past it, so it never covers its sockets.
  const edge = board ? Math.max(BOARD.maxX, unoPos(0, 0)[0], unoPos(0, UNO_SIZE.across)[0]) : BOARD.maxX;
  return [edge + 3, sum[1] / focus.length + 2, sum[2] / focus.length];
}

/**
 * Where the lesson card is pinned at the learning table. Beside the Pico's breadboard as the step pop-up; with
 * the Uno on the breadboard's right (M22) the card goes to the left, over the half the Uno's circuits don't use,
 * or, on a your-turn page (`below`: the parts tray is on the left), under the Uno.
 */
export function lessonAnchor(focus: SceneModel["focus"], board?: string, below = false): [number, number, number] {
  if (!board) return popupAnchor(focus) ?? [BOARD.maxX + 3, 2, (BOARD.minZ + BOARD.maxZ) / 2];
  if (below) return [BOARD.maxX + 3, 2, BOARD.maxZ];
  return [BOARD.minX - 200, 2, (BOARD.minZ + BOARD.maxZ) / 2];
}

/** Step pop-up size in px (matches .step-pop in styles.css) and the stage areas it must avoid. */
export const POPUP = { width: 340, offset: 30, top: 190, bottom: 260, margin: 16 };

/** The stage's free band for a floating card: the room under the tool buttons and above the bottom bar. */
export interface Insets {
  top: number;
  bottom: number;
}

/**
 * Keeps the pop-up inside the stage: clear of the tool buttons at the top and the step strip +
 * prompt at the bottom. When the board's edge leaves the screen (zoomed in), the card stays at the
 * right edge instead of disappearing. (x, y) is the anchor's screen position; the card's left edge
 * is POPUP.offset to its right and it is centered on y.
 *
 * With the card's real size and the measured `insets` (user, 04/12/2026: narrow windows broke the
 * layout), the whole card stays in the free band: a tall card is moved up or down so its top and
 * bottom edges stay clear, not only its middle. Without them: the fixed POPUP margins, as before.
 */
export function clampPopup(x: number, y: number, size: { width: number; height: number }, card?: { width: number; height: number }, insets?: Insets): [number, number] {
  const w = card?.width ?? POPUP.width;
  const half = (card?.height ?? 0) / 2;
  const top = (insets?.top ?? POPUP.top) + half;
  const bottom = Math.max(top, size.height - (insets?.bottom ?? POPUP.bottom) - half);
  const maxX = size.width - w - POPUP.offset - POPUP.margin;
  const cx = Number.isFinite(x) ? x : maxX;
  const cy = Number.isFinite(y) ? y : top;
  return [Math.max(POPUP.margin, Math.min(maxX, cx)), Math.max(top, Math.min(bottom, cy))];
}
