// M20 20.1: the room layout (scene/room/layout.ts) and the whiteboard text's mapping (homography.ts).
import { describe, expect, it } from "vitest";
import { AREAS, azimuthOf, boardDistance, cameraPath, cameraPathReversed, FLOOR_Y, playsReversed, focusView, moveDuration, NEAR, nearFor, nearestAngle, ROOM, roomDistanceLimit, toWorld, TURN_SPAN, viewFor, viewOf, WALK_SPAN, WALL_MARGIN, WHITEBOARD, whiteboardCorners } from "../src/scene/room/layout";
import { applyQuad, quadTransform, type Pt } from "../src/scene/room/homography";
import { DESK } from "../src/scene/Studio";
import type { Vec3 } from "../src/scene/coords";

const close = (a: number[], b: number[], digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
const inRoom = (p: Vec3) => p[0] > ROOM.minX && p[0] < ROOM.maxX && p[1] > ROOM.floorY && p[1] < ROOM.ceilingY && p[2] > ROOM.minZ && p[2] < ROOM.maxZ;
const VIEWS = ["build", "learn-board", "learn-table"] as const;

describe("room layout", () => {
  it("the build area is the builder's old coordinates, unchanged", () => {
    close(toWorld(AREAS.build, [12, 3, -40]), [12, 3, -40]);
    close(viewOf("build").pos, [0, 175, 150]);
    close(viewOf("build").target, [0, 0, 8]);
  });

  it("the whiteboard is on the far wall, facing the build table across the room", () => {
    const c = toWorld(AREAS.board, WHITEBOARD.center);
    expect(c[2]).toBeLessThan(ROOM.maxZ);
    expect(c[2]).toBeGreaterThan(ROOM.maxZ - 40);
    expect(Math.abs(azimuthOf(viewOf("learn-board")))).toBeCloseTo(Math.PI, 6);
  });

  it("the learning table stands in front of the whiteboard, facing the same way, with room between", () => {
    const t = viewOf("learn-table");
    const board = toWorld(AREAS.board, WHITEBOARD.center);
    const tableBack = toWorld(AREAS.learn, [0, 0, DESK.centerZ - DESK.depth / 2]);
    // Centred on the board, its back towards it, at least 60 cm of floor between.
    expect(Math.abs(toWorld(AREAS.learn, [0, 0, 0])[0] - board[0])).toBeLessThan(1);
    expect(board[2] - tableBack[2]).toBeGreaterThan(600);
    // Its camera looks the same way as the whiteboard view: whiteboard <-> table is a tilt, no turn.
    expect(Math.abs(azimuthOf(t))).toBeCloseTo(Math.PI, 6);
    for (const x of [-1, 1]) for (const z of [-1, 1]) expect(inRoom(toWorld(AREAS.learn, [(x * DESK.width) / 2, 0, DESK.centerZ + (z * DESK.depth) / 2]))).toBe(true);
  });

  it("from the whiteboard view, the board's bottom edge is seen over the table and the lamp on it", () => {
    const w = viewOf("learn-board");
    const bottom = toWorld(AREAS.board, [WHITEBOARD.center[0], WHITEBOARD.center[1] - WHITEBOARD.height / 2, WHITEBOARD.center[2]]);
    const tableBackZ = toWorld(AREAS.learn, [0, 0, DESK.centerZ - DESK.depth / 2])[2];
    const heightThere = w.pos[1] + (bottom[1] - w.pos[1]) * ((tableBackZ - w.pos[2]) / (bottom[2] - w.pos[2]));
    // The desk lamp reaches about 230 mm above the table top.
    expect(heightThere).toBeGreaterThan(DESK.topY + 260);
  });

  it("every home view stands inside the room, and its look-at point inside its pan limits", () => {
    for (const id of VIEWS) {
      const v = viewOf(id);
      expect(inRoom(v.pos), id).toBe(true);
      for (let i = 0; i < 3; i++) {
        expect(v.target[i]).toBeGreaterThanOrEqual(v.bounds.min[i]!);
        expect(v.target[i]).toBeLessThanOrEqual(v.bounds.max[i]!);
      }
    }
  });

  it("the whole whiteboard fits narrow and wide windows", () => {
    const t = 2 * Math.tan((20 * Math.PI) / 180);
    for (const aspect of [0.6, 1, 1.44, 16 / 9, 2.4]) {
      const v = viewOf("learn-board", aspect);
      const d = dist(v.pos, v.target);
      expect(WHITEBOARD.height / (d * t)).toBeLessThanOrEqual(0.8 + 1e-9);
      expect(WHITEBOARD.width / (d * t * aspect)).toBeLessThanOrEqual(0.88 + 1e-9);
      expect(inRoom(v.pos)).toBe(true);
    }
    expect(boardDistance(2.4)).toBeCloseTo(boardDistance(16 / 9), 6);
    expect(boardDistance(1)).toBeGreaterThan(boardDistance(16 / 9));
  });

  it("the whiteboard hangs above table height, below the ceiling", () => {
    expect(WHITEBOARD.center[1] - WHITEBOARD.height / 2).toBeGreaterThan(DESK.topY + 100);
    expect(WHITEBOARD.center[1] + WHITEBOARD.height / 2).toBeLessThan(ROOM.ceilingY - 300);
    expect(DESK.topY - FLOOR_Y).toBe(740);
  });

  it("picks the view from the mode", () => {
    expect(viewFor("build", "board")).toBe("build");
    expect(viewFor("learn", "board")).toBe("learn-board");
    expect(viewFor("learn", "table")).toBe("learn-table");
  });

  it("nearestAngle keeps limits next to where the camera is", () => {
    expect(nearestAngle(Math.PI, -Math.PI + 0.1)).toBeCloseTo(-Math.PI, 6);
    expect(nearestAngle(Math.PI, 3)).toBeCloseTo(Math.PI, 6);
    expect(nearestAngle(0, 2 * Math.PI + 0.2)).toBeCloseTo(2 * Math.PI, 6);
  });
});

describe("camera moves", () => {
  const pairs = VIEWS.flatMap((a) => VIEWS.filter((b) => b !== a).map((b) => [viewOf(a), viewOf(b), `${a} -> ${b}`] as const));
  const yaw = (p: { pos: Vec3; target: Vec3 }) => Math.atan2(p.target[0] - p.pos[0], p.target[2] - p.pos[2]);
  const turned = (from: { pos: Vec3; target: Vec3 }, to: { pos: Vec3; target: Vec3 }) => {
    let total = 0;
    let prev = yaw(from);
    for (let t = 0.01; t <= 1.0001; t += 0.01) {
      const y = yaw(cameraPath(from, to, t));
      let d = y - prev;
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      total += Math.abs(d);
      prev = y;
    }
    return total;
  };

  it("starts on the old view and rests exactly on the new one", () => {
    for (const [from, to] of pairs) {
      close(cameraPath(from, to, 0).pos, from.pos);
      close(cameraPath(from, to, 0).target, from.target, 3);
      close(cameraPath(from, to, 1).pos, to.pos);
      close(cameraPath(from, to, 1).target, to.target);
      // Just before the end it's already there (a soft stop, no jump at the last frame).
      expect(dist(cameraPath(from, to, 0.99).pos, to.pos)).toBeLessThan(1);
      expect(dist(cameraPath(from, to, 0.99).target, to.target)).toBeLessThan(5);
    }
  });

  it("turns and walks at the same time: it never stops halfway", () => {
    expect(TURN_SPAN[1]).toBeGreaterThan(WALK_SPAN[0]);
    for (const [from, to, name] of pairs) {
      const step = 0.02;
      for (let t = step; t < 1 - step; t += step) {
        const p = cameraPath(from, to, t);
        const q = cameraPath(from, to, t + step);
        const pitch = (v: { pos: Vec3; target: Vec3 }) => Math.asin((v.target[1] - v.pos[1]) / dist(v.pos, v.target));
        const moved = dist(p.pos, q.pos) + (Math.abs(yaw(p) - yaw(q)) + Math.abs(pitch(p) - pitch(q))) * 1000;
        expect(moved, `${name} at ${t.toFixed(2)}`).toBeGreaterThan(0.05);
      }
    }
  });

  it("always turns the short way round, never a full circle", () => {
    for (const [from, to, name] of pairs) expect(turned(from, to), name).toBeLessThanOrEqual(Math.PI + 0.05);
    // The table is in front of the whiteboard: going there is a tilt down, not a turn.
    expect(turned(viewOf("learn-board"), viewOf("learn-table"))).toBeLessThan(0.05);
    // Build <-> Learn is the half turn across the room.
    expect(turned(viewOf("build"), viewOf("learn-board"))).toBeGreaterThan(Math.PI * 0.9);
  });

  it("never looks further down (or up) on the way than at its start and end", () => {
    const pitch = (p: { pos: Vec3; target: Vec3 }) => Math.asin((p.target[1] - p.pos[1]) / dist(p.pos, p.target));
    for (const [from, to, name] of pairs) {
      const lo = Math.min(pitch(from), pitch(to)) - 1e-6;
      const hi = Math.max(pitch(from), pitch(to)) + 1e-6;
      for (let t = 0; t <= 1; t += 0.02) {
        const p = pitch(cameraPath(from, to, t));
        expect(p, `${name} at ${t.toFixed(2)}`).toBeGreaterThanOrEqual(lo);
        expect(p, `${name} at ${t.toFixed(2)}`).toBeLessThanOrEqual(hi);
      }
    }
  });

  it("whiteboard -> table is table -> whiteboard played backwards", () => {
    expect(playsReversed("learn-board", "learn-table")).toBe(true);
    expect(playsReversed("learn-table", "learn-board")).toBe(false);
    expect(playsReversed("build", "learn-table")).toBe(false);
    const board = viewOf("learn-board");
    const table = viewOf("learn-table");
    for (let t = 0; t <= 1; t += 0.1) {
      const a = cameraPathReversed(board, table, t);
      const b = cameraPath(table, board, 1 - t);
      close(a.pos, b.pos);
      close(a.target, b.target);
    }
    close(cameraPathReversed(board, table, 0).pos, board.pos);
    close(cameraPathReversed(board, table, 1).pos, table.pos);
    close(cameraPathReversed(board, table, 1).target, table.target);
  });

  it("stays inside the room the whole way", () => {
    for (const [from, to, name] of pairs) for (let t = 0; t <= 1; t += 0.05) expect(inRoom(cameraPath(from, to, t).pos), name).toBe(true);
  });

  it("longer moves take longer, within limits", () => {
    const short = moveDuration(viewOf("learn-board"), viewOf("learn-table"));
    const long = moveDuration(viewOf("build"), viewOf("learn-board"));
    expect(long).toBeGreaterThan(short);
    expect(short).toBeGreaterThanOrEqual(550);
    expect(long).toBeLessThanOrEqual(1900);
  });

  it("a step's view lands on the table it belongs to", () => {
    const pts: Vec3[] = [[10, 0, -20], [-10, 0, 30]];
    const b = focusView(AREAS.build, pts);
    const l = focusView(AREAS.learn, pts);
    close(b.target, [0, 0, 5]);
    close(l.target, toWorld(AREAS.learn, [0, 0, 5]));
    expect(dist(b.pos, b.target)).toBeCloseTo(dist(l.pos, l.target), 6);
    expect(inRoom(l.pos)).toBe(true);
  });
});

describe("zooming out stays in the room", () => {
  it("the distance limit stops the camera WALL_MARGIN before a wall, floor or ceiling", () => {
    const target: Vec3 = [0, 0, 0];
    expect(roomDistanceLimit(target, [0, 0, -10])).toBeCloseTo(-ROOM.minZ - WALL_MARGIN, 6);
    expect(roomDistanceLimit(target, [0, 10, 0])).toBeCloseTo(ROOM.ceilingY - WALL_MARGIN, 6);
    for (const id of VIEWS) {
      const v = viewOf(id);
      for (const dir of [[1, 1, 1], [-1, 0.2, 0], [0, 0.5, -1], [0.3, 1, 0.3], [1, 0, 0]] as Vec3[]) {
        const cam: Vec3 = [v.target[0] + dir[0], v.target[1] + dir[1], v.target[2] + dir[2]];
        const lim = roomDistanceLimit(v.target, cam);
        const n = Math.hypot(...dir);
        const at: Vec3 = [v.target[0] + (dir[0] / n) * lim, v.target[1] + (dir[1] / n) * lim, v.target[2] + (dir[2] / n) * lim];
        expect(inRoom(at), id).toBe(true);
      }
      expect(dist(v.pos, v.target)).toBeLessThanOrEqual(roomDistanceLimit(v.target, v.pos));
    }
  });
});

describe("whiteboard text mapping", () => {
  it("puts the panel's corners exactly on the board's corners on screen, perspective included", () => {
    const quads: [Pt, Pt, Pt, Pt][] = [
      [[100, 50], [900, 50], [900, 550], [100, 550]],
      [[120, 80], [880, 40], [910, 580], [90, 520]],
      [[0, 0], [500, 30], [520, 300], [10, 260]],
    ];
    for (const q of quads) {
      const m = quadTransform(1000, 607, q)!;
      expect(m).toMatch(/^matrix3d\(/);
      close(applyQuad(m, 0, 0), q[0], 4);
      close(applyQuad(m, 1000, 0), q[1], 4);
      close(applyQuad(m, 1000, 607), q[2], 4);
      close(applyQuad(m, 0, 607), q[3], 4);
    }
  });

  it("gives up on a board seen edge-on", () => {
    expect(quadTransform(1000, 607, [[10, 10], [10, 10], [10, 10], [10, 10]])).toBeNull();
  });

  it("the board's corners are listed top-left, top-right, bottom-right, bottom-left as seen from its front", () => {
    const c = whiteboardCorners();
    const w = viewOf("learn-board");
    expect(c[0]![0]).toBeGreaterThan(c[1]![0]);
    expect(c[0]![1]).toBeGreaterThan(c[3]![1]);
    for (const p of c) expect(p[2]).toBeGreaterThan(w.pos[2]);
  });
});

describe("the camera's near plane (no depth flicker, 04/12/2026)", () => {
  it("moves out with the camera's distance, between 1 mm (close-ups) and 60 mm", () => {
    expect(nearFor(25)).toBe(1); // the closest table view keeps 1 mm
    expect(nearFor(1000)).toBe(20);
    expect(nearFor(5000)).toBe(NEAR.max);
    // depth step ~ d² / (near · 2^24): at 5 m it stays under a tenth of a millimetre
    expect(5000 ** 2 / (nearFor(5000) * 2 ** 24)).toBeLessThan(0.1);
  });
});
