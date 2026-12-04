// M20 20.1: the room as data (pure, unit-tested). 1 unit = 1 mm, as everywhere in the scene.
//
// The build table (the AI workstation) stays at the origin with the coordinates the builder has
// always used, so nothing in it moves. Behind the camera, across the room, is the whiteboard wall;
// the learning & playground table stands in front of the whiteboard, with the component drawers on
// its left and the blueprints & tools board on its right (user's room sketch, 28/11/2026). Each
// place draws its contents in its own local coordinates; `toWorld` maps them into the room.
import type { Vec3 } from "../coords";
import { DESK } from "../Studio";

/** The two tables (build, learn = the practising table). */
export type AreaId = "build" | "learn";
/** Places in the room: the tables and the whiteboard wall. */
export type PlaceId = AreaId | "board";
/** Learn has two views: the whiteboard (reading) and the table (doing). */
export type LearnView = "board" | "table";
/** `-top`: straight above a table, while a program runs there (20.6a). */
export type ViewId = "build" | "learn-board" | "learn-table" | "build-top" | "learn-top";

export interface Area {
  /** Where the area's origin is in the room. */
  offset: Vec3;
  /** Turn about the vertical axis, radians. */
  rotY: number;
}

/** A table is 740 mm high: the floor is that far below the desk top. */
export const TABLE_HEIGHT = 740;
export const FLOOR_Y = DESK.topY - DESK.thickness - (TABLE_HEIGHT - DESK.thickness);

/** A place's back wall is this far behind its own origin (local -z). */
const WALL_BEHIND = 650;
const ROOM_HALF_WIDTH = 1700;
/** The far wall (the whiteboard's), in room mm. */
const FAR_WALL_Z = 3050;

export const AREAS: Record<PlaceId, Area> = {
  build: { offset: [0, 0, 0], rotY: 0 },
  // Faces -z: its back is the far wall.
  board: { offset: [0, 0, FAR_WALL_Z - WALL_BEHIND], rotY: Math.PI },
  // Faces -z like the whiteboard, in front of it, with room to stand between them.
  learn: { offset: [0, 0, 2100], rotY: Math.PI },
};

/** The room: walls, floor and ceiling, in world mm. */
export const ROOM = {
  minX: -ROOM_HALF_WIDTH,
  maxX: ROOM_HALF_WIDTH,
  /** Wall behind the build table. */
  minZ: -WALL_BEHIND,
  /** The whiteboard's wall. */
  maxZ: FAR_WALL_Z,
  floorY: FLOOR_Y,
  ceilingY: FLOOR_Y + 2700,
};

/** The whiteboard, in the board place's local mm: on its wall. */
export const WHITEBOARD = {
  // High enough that things on the table in front (the lamp, parts) stay below its bottom edge.
  center: [0, DESK.topY + 720, -630] as Vec3,
  width: 1400,
  height: 850,
  /** Frame width around the white surface. */
  frame: 22,
};

/** Room position of a point given in an area's own coordinates. */
export function toWorld(area: Area, p: Vec3): Vec3 {
  const c = Math.cos(area.rotY);
  const s = Math.sin(area.rotY);
  const [x, y, z] = p;
  return [x * c + z * s + area.offset[0], y + area.offset[1], -x * s + z * c + area.offset[2]];
}

export interface CameraView {
  /** Camera position and look-at point, in room mm. */
  pos: Vec3;
  target: Vec3;
  minDistance: number;
  maxDistance: number;
  minPolar: number;
  maxPolar: number;
  /** How far the camera may orbit left or right of the view's own direction, radians. */
  azimuthRange: number;
  /** Where the look-at point may be panned to (room mm), so panning can't drift to the other area. */
  bounds: { min: Vec3; max: Vec3 };
}

/** The room box around a box given in an area's own coordinates. */
export function areaBox(area: Area, min: Vec3, max: Vec3): { min: Vec3; max: Vec3 } {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => toWorld(area, [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]));
  return {
    min: [0, 1, 2].map((k) => Math.min(...corners.map((c) => c[k]!))) as Vec3,
    max: [0, 1, 2].map((k) => Math.max(...corners.map((c) => c[k]!))) as Vec3,
  };
}

/** Today's overview of the board (camera above and in front, looking down). */
const OVERVIEW = { pos: [0, 175, 150] as Vec3, target: [0, 0, 8] as Vec3 };
/**
 * While a program runs (user, 03/12/2026: "Top view mode ... so the user can see the display ...
 * and click the buttons or turn knobs easily"): straight above the whole board, seen from its
 * left (-x) a little, so the board lies across the wide window (row 1 on the left) and a display's
 * pin header points up: its text reads the right way round.
 */
const TOP = { pos: [-40, 235, 4] as Vec3, target: [0, 0, 4] as Vec3 };
/** The camera's vertical field of view (degrees), as set on the canvas. */
export const FOV = 40;
/** At the whiteboard the board fills at most 80 % of the view's height and 88 % of its width. */
const BOARD_FILL = { height: 0.8, width: 0.88 };

/** How far from the whiteboard the camera stands so the whole board fits a view of this shape (width ÷ height). */
export function boardDistance(aspect: number): number {
  const t = 2 * Math.tan(((FOV / 2) * Math.PI) / 180);
  return Math.max(WHITEBOARD.height / BOARD_FILL.height / t, WHITEBOARD.width / BOARD_FILL.width / (t * Math.max(0.2, aspect)));
}

const TABLE_LIMITS = { minDistance: 25, maxDistance: 420, minPolar: 0, maxPolar: Math.PI * 0.47, azimuthRange: Math.PI * 0.45 };

/** `aspect`: the view's width ÷ height (the whiteboard view fits the board to it). */
export function viewOf(id: ViewId, aspect = 16 / 9): CameraView {
  if (id === "learn-board") {
    const [x, y, z] = WHITEBOARD.center;
    const d = boardDistance(aspect);
    return {
      pos: toWorld(AREAS.board, [x, y, z + d]),
      target: toWorld(AREAS.board, WHITEBOARD.center),
      minDistance: 700,
      maxDistance: Math.max(2000, d * 1.3),
      minPolar: Math.PI * 0.36,
      maxPolar: Math.PI * 0.6,
      azimuthRange: Math.PI * 0.14,
      bounds: areaBox(AREAS.board, [x - 700, y - 420, z - 20], [x + 700, y + 420, z + 300]),
    };
  }
  const area = id === "build" || id === "build-top" ? AREAS.build : AREAS.learn;
  if (id === "build-top" || id === "learn-top") return { pos: toWorld(area, TOP.pos), target: toWorld(area, TOP.target), ...TABLE_LIMITS, bounds: areaBox(area, [-DESK.width / 2, -60, DESK.centerZ - DESK.depth / 2], [DESK.width / 2, 200, DESK.centerZ + DESK.depth / 2]) };
  return { pos: toWorld(area, OVERVIEW.pos), target: toWorld(area, OVERVIEW.target), ...TABLE_LIMITS, bounds: areaBox(area, [-DESK.width / 2, -60, DESK.centerZ - DESK.depth / 2], [DESK.width / 2, 200, DESK.centerZ + DESK.depth / 2]) };
}

export const viewFor = (mode: AreaId, learnView: LearnView, top = false): ViewId => (top ? (mode === "build" ? "build-top" : "learn-top") : mode === "build" ? "build" : learnView === "board" ? "learn-board" : "learn-table");

/** The horizontal angle the camera looks from (camera-controls' azimuth: 0 = from +z). */
export function azimuthOf(view: Pick<CameraView, "pos" | "target">): number {
  return Math.atan2(view.pos[0] - view.target[0], view.pos[2] - view.target[2]);
}

/** The azimuth equal to `angle` (mod 2π) closest to `near`, so limits are set around where the camera really is. */
export function nearestAngle(angle: number, near: number): number {
  const turn = Math.PI * 2;
  return angle + Math.round((near - angle) / turn) * turn;
}

/** The white writing surface's corners in room mm (top-left, top-right, bottom-right, bottom-left, as seen from the front). */
export const WHITEBOARD_DEPTH = 24;
export function whiteboardCorners(): Vec3[] {
  const [x, y, z] = WHITEBOARD.center;
  const front = z + WHITEBOARD_DEPTH / 2 + 0.6;
  const w = WHITEBOARD.width / 2;
  const h = WHITEBOARD.height / 2;
  // Seen from the front (local +z), "left" is local -x.
  return [
    [x - w, y + h, front],
    [x + w, y + h, front],
    [x + w, y - h, front],
    [x - w, y - h, front],
  ].map((p) => toWorld(AREAS.board, p as Vec3));
}

/**
 * Direction from a step's focus to the camera (unit length, in an area's own coordinates): right
 * (+x), up (y), toward the user (+z). From the right, the board turns away from the step pop-up
 * (pinned past its right edge), so the pop-up no longer covers the holes of the step.
 */
export const STEP_VIEW: Vec3 = [0.42, 0.68, 0.6];

/** The camera for a build step: centred on the step's points (area coordinates), seen from STEP_VIEW. */
export function focusView(area: Area, points: Vec3[]): { pos: Vec3; target: Vec3 } {
  const lo = [0, 1, 2].map((i) => Math.min(...points.map((p) => p[i]!)) - (i === 1 ? 6 : 14));
  const hi = [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i]!)) + (i === 1 ? 6 : 14));
  const center = lo.map((v, i) => (v + hi[i]!) / 2) as Vec3;
  const size = Math.hypot(...hi.map((v, i) => v - lo[i]!));
  // A slight side view from the front-right (about 43° up, 35° to the side): a straight-down view
  // flattens the holes, so it was hard to see which hole a wire end or leg goes into.
  const dist = Math.max(70, size * 1.25);
  const local: Vec3 = [center[0] + dist * STEP_VIEW[0], center[1] + dist * STEP_VIEW[1], center[2] + dist * STEP_VIEW[2]];
  return { pos: toWorld(area, local), target: toWorld(area, center) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smooth start and smooth stop (zero speed and zero acceleration at both ends). */
const smoother = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
/** The part of a move spent turning, and the part spent walking: they overlap, so it never stops halfway. */
export const TURN_SPAN: [number, number] = [0, 0.7];
export const WALK_SPAN: [number, number] = [0.2, 1];
const span = (t: number, [a, b]: [number, number]) => smoother((t - a) / (b - a));

interface Look {
  yaw: number;
  pitch: number;
  len: number;
}
function lookOf(pos: Vec3, target: Vec3): Look {
  const d = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
  const len = Math.hypot(d[0]!, d[1]!, d[2]!);
  return { yaw: Math.atan2(d[0]!, d[2]!), pitch: Math.asin(d[1]! / len), len };
}

/**
 * Where the camera is at time t (0..1) of a move from one view to another (user, 28/11/2026): it
 * turns towards the new view and walks there at the same time, one smooth motion that eases in and
 * comes to rest exactly on the new view. The turn starts a little earlier and the walk ends a little
 * later, like turning your head before you step. Always the short way round (never a full circle).
 *
 * The up/down angle follows where the camera is heading (user, 28/11/2026: it looked down at the
 * floor halfway): it blends from the old angle to the angle that looks at the new view's target
 * from where the camera is now. From across the room that is nearly level, so it only tilts down
 * at a table as it arrives there.
 */
export function cameraPath(from: { pos: Vec3; target: Vec3 }, to: { pos: Vec3; target: Vec3 }, t: number): { pos: Vec3; target: Vec3 } {
  if (t >= 1) return { pos: [...to.pos], target: [...to.target] };
  const a = lookOf(from.pos, from.target);
  const b = lookOf(to.pos, to.target);
  let dy = b.yaw - a.yaw;
  dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
  const kt = span(t, TURN_SPAN);
  const kw = span(t, WALK_SPAN);
  const pos = [0, 1, 2].map((i) => lerp(from.pos[i]!, to.pos[i]!, kw)) as Vec3;
  const yaw = a.yaw + dy * kt;
  // Never tilts past the start or end angle.
  const heading = Math.min(Math.max(lookOf(pos, to.target).pitch, Math.min(a.pitch, b.pitch)), Math.max(a.pitch, b.pitch));
  const pitch = lerp(a.pitch, heading, kt);
  const len = lerp(a.len, b.len, kw);
  const dir: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  return { pos, target: [pos[0] + dir[0] * len, pos[1] + dir[1] * len, pos[2] + dir[2] * len] };
}

/**
 * A move played backwards: the path of the opposite move, from its end to its start. Whiteboard →
 * table is table → whiteboard in reverse (user, 28/11/2026: that one looked right), so going there
 * and coming back trace the same line.
 */
export function cameraPathReversed(from: { pos: Vec3; target: Vec3 }, to: { pos: Vec3; target: Vec3 }, t: number): { pos: Vec3; target: Vec3 } {
  return cameraPath(to, from, 1 - t);
}

/** Moves that are played as the reverse of the opposite move. */
export const playsReversed = (fromView: ViewId, toView: ViewId) => fromView === "learn-board" && toView === "learn-table";

/** How long a move takes (ms): longer the further it turns and walks. */
export function moveDuration(from: { pos: Vec3; target: Vec3 }, to: { pos: Vec3; target: Vec3 }): number {
  const a = lookOf(from.pos, from.target);
  const b = lookOf(to.pos, to.target);
  let dy = Math.abs(b.yaw - a.yaw) % (Math.PI * 2);
  if (dy > Math.PI) dy = Math.PI * 2 - dy;
  const walk = Math.hypot(...from.pos.map((v, i) => v - to.pos[i]!));
  return Math.round(Math.min(1900, Math.max(550, 450 + dy * 280 + walk * 0.35)));
}

/** Kept this far from walls, floor and ceiling. */
export const WALL_MARGIN = 120;

/**
 * The furthest the camera may be from `target` in the direction of `cameraPos` before it would
 * leave the room (user, 28/11/2026: zooming out left the room). Room box less WALL_MARGIN.
 */
export function roomDistanceLimit(target: Vec3, cameraPos: Vec3): number {
  const d = [cameraPos[0] - target[0], cameraPos[1] - target[1], cameraPos[2] - target[2]];
  const len = Math.hypot(d[0]!, d[1]!, d[2]!);
  if (len < 1e-6) return Infinity;
  const lo = [ROOM.minX + WALL_MARGIN, ROOM.floorY + WALL_MARGIN, ROOM.minZ + WALL_MARGIN];
  const hi = [ROOM.maxX - WALL_MARGIN, ROOM.ceilingY - WALL_MARGIN, ROOM.maxZ - WALL_MARGIN];
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const u = d[i]! / len;
    if (u > 1e-9) best = Math.min(best, (hi[i]! - target[i]!) / u);
    else if (u < -1e-9) best = Math.min(best, (lo[i]! - target[i]!) / u);
  }
  return Math.max(0, best);
}

/**
 * Where the learning corner's furniture stands, in the board place's own mm (AREAS.board). That
 * place is turned round, so from the whiteboard view its local -x is screen left and +x screen
 * right: the cabinet left of the table, the tools board right of it (user's sketch).
 */
export const LEARN_CORNER = {
  /** The component drawer cabinet, standing on the floor left of the table (z = its front, from the wall). */
  cabinet: { x: -1060, front: 560, width: 500, depth: 340, height: 1180 },
  /** The blueprints & tools pegboard on the far wall, right of the whiteboard; y = its centre above the desk top. */
  pegboard: { x: 1200, y: 520, width: 760, height: 820 },
};

/**
 * The camera's near plane for a view at `distance` mm from what it looks at (user, 04/12/2026: the
 * room flickered when zooming out and on the way from Build to the whiteboard). Depth precision
 * falls with the square of the distance divided by the near plane: with a fixed 1 mm near plane, at
 * 5 m the depth buffer could only tell surfaces about 1.5 mm apart, and thin layers (the whiteboard
 * 0.5 mm in front of its frame, the mat, painted shadows) fought through each other. A near plane
 * that moves out with the camera keeps the depth step far below a tenth of a millimetre at every
 * distance, and nothing ever comes that close to the camera (2 % of the way to what it looks at).
 */
export const NEAR = { share: 0.02, min: 1, max: 60 };
export const nearFor = (distance: number): number => Math.min(NEAR.max, Math.max(NEAR.min, distance * NEAR.share));
