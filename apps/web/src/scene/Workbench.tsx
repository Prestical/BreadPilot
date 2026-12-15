import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { Canvas, invalidate as invalidateAll, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { CameraControls } from "@react-three/drei";
import { Box3, CanvasTexture, NeutralToneMapping, SRGBColorSpace, Vector3, WebGLRenderTarget, type Object3D, type PerspectiveCamera } from "three";
import { getBoard, PICO_2_W, type Resolved } from "@breadpilot/circuit-core";
import { BenchArea, boardKey } from "./BenchArea";
import { BOARD } from "./coords";
import { describePart, describeTarget } from "./describe";
import { clampPopup, POPUP, popupAnchor, lessonAnchor as lessonCardAnchor, type Insets, type SceneModel } from "./model";
import { DESK, ROOM_RIG, RoomKeyLights, RoomLights, ShadowsOnChange } from "./Studio";
import { PerfProbe, perfEnabled } from "./PerfProbe";
import { useRun } from "../run/runStore";
import { perfMark } from "../perf/marks";
import { useShowPerf } from "../perf/perfSetting";
import { QUALITY, useQuality } from "../perf/quality";
import { QualityContext } from "./quality";
import type { Target } from "./targets";
import { BuildCorner, LearnCorner, Room, SideWalls, Whiteboard } from "./room/Room";
import { AREAS, FOV, nearFor, toWorld, azimuthOf, cameraPath, cameraPathReversed, focusView, playsReversed, moveDuration, nearestAngle, roomDistanceLimit, viewFor, viewOf, whiteboardCorners, type AreaId, type CameraView, type LearnView, type ViewId } from "./room/layout";
import { quadTransform, type Pt } from "./room/homography";
import { BOARD_BG, paintPanel } from "./room/boardTexture";
import type { Vec3 } from "./coords";

export { STEP_VIEW } from "./room/layout";

export interface HoverInfo {
  lines: string[];
  x: number;
  y: number;
}

export interface WorkbenchProps {
  /** Which area the camera is in (M20 20.1). */
  mode: AreaId;
  /** In Learn: looking at the whiteboard or at the table. */
  learnView: LearnView;
  /** The build table's board (the open project or example) and the learning table's (the lesson). */
  build: { model: SceneModel; resolved: Resolved | null };
  learn: { model: SceneModel; resolved: Resolved | null };
  /** Increment to fly back to the current view's home. */
  resetSignal: number;
  onHover(info: HoverInfo | null): void;
  /** A hole or pin clicked on the learning table (the tutorial's answers). */
  onTarget(target: Target): void;
  /** Learn: a part or a wire on the learning table was clicked (20.4e explain). */
  onLearnPart?(ref: string): void;
  onLearnWire?(index: number): void;
  /** The hole, pin or rail under the pointer on the active table (the Playground's ghost follows it). */
  onHoverTarget?(target: Target | null): void;
  /**
   * The step pop-up (a normal DOM element in the stage). Every frame it is moved to the screen
   * position of the current step's anchor, just right of the board.
   */
  popupTarget?: RefObject<HTMLDivElement | null>;
  /**
   * The whiteboard's lesson as an invisible DOM panel at the board's size: painted onto the 3D board
   * (boardTexture.ts), and laid exactly over it to take clicks while the camera rests on the board.
   */
  whiteboardEl?: HTMLDivElement | null;
  /** Told when, at rest, the whiteboard is too small or off screen (the lesson then shows beside the view). */
  onWhiteboardDock?(docked: boolean): void;
  /** Told when the camera has arrived in an area (the whiteboard's text stays until it has left Learn). */
  onSettled?(area: AreaId): void;
  /**
   * The lesson's step card while the camera rests away from the whiteboard (M20 20.1): moved every
   * frame to just right of the practising table's board, like the builder's step pop-up.
   */
  lessonPopupTarget?: RefObject<HTMLDivElement | null>;
  /** The lesson card goes under the Uno, not to the left (a your-turn page: the parts tray is there). */
  lessonBelow?: boolean;
  /** Called once the 3D view has drawn (the page shows "Loading…" until then). */
  onReady?: () => void;
}

/** The whiteboard panel's layout size in CSS px; it is scaled to the board's size on screen. */
export const WHITEBOARD_PX = { width: 1000, height: Math.round((1000 * 850) / 1400) };
/** How long after a move ends the arrival's changes are made (the camera is still by then). */
const SETTLE_DELAY_MS = 350;
/** The painted whiteboard is this many canvas pixels per CSS pixel of the panel (sharp up close). */
const BOARD_PAINT_SCALE = 2;
/** Below this scale the text would be too small to read: the panel docks instead. */
const MIN_BOARD_SCALE = 0.55;
/** Developer check (`?freecam` in the address): orbit and zoom anywhere inside the room, to inspect it. */
const freeCam = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("freecam");

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Goal = { pos: Vec3; target: Vec3 };

/**
 * The camera: each mode/view has a home view and limits (layout.ts). Every move to another view or
 * a step is one smooth motion (cameraPath: turning and walking together, the short way round),
 * driven frame by frame; the user can't drag during it. Zooming out stops before the walls
 * (roomDistanceLimit, checked every frame in the current direction).
 */
function CameraRig({ mode, learnView, focus, resetSignal, onSettled, moving }: { mode: AreaId; learnView: LearnView; focus: SceneModel["focus"]; resetSignal: number; onSettled(area: AreaId): void; moving: MutableRefObject<boolean> }) {
  const ref = useRef<CameraControls>(null);
  const seq = useRef(0);
  const view = useRef<CameraView | null>(null);
  const last = useRef<{ viewId: ViewId; reset: number; aspectKey: string } | null>(null);
  const tween = useRef<{ from: Goal; to: Goal; start: number; ms: number; area: AreaId; seq: number; reverse: boolean } | null>(null);
  // 20.6a: a program running on this table: the top view (screens readable, buttons and knobs in
  // reach); a knob being turned in 3D holds the camera still.
  const top = useRun((s) => s.run?.area === mode);
  const grabbing = useRun((s) => s.grabbing);
  const viewId = viewFor(mode, learnView, top);
  // The whiteboard view fits the board to the window's shape; other views don't depend on it.
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const aspectKey = viewId === "learn-board" ? aspect.toFixed(2) : "";
  const requestFrame = useThree((s) => s.invalidate);
  const tmpA = useMemo(() => new Vector3(), []);
  const tmpB = useMemo(() => new Vector3(), []);

  const limit = (c: CameraControls, v: CameraView) => {
    if (freeCam()) {
      unlimit(c);
      c.maxPolarAngle = Math.PI * 0.95;
      return;
    }
    c.minDistance = v.minDistance;
    c.maxDistance = v.maxDistance;
    c.minPolarAngle = v.minPolar;
    c.maxPolarAngle = v.maxPolar;
    const az = nearestAngle(azimuthOf(v), c.azimuthAngle);
    c.minAzimuthAngle = az - v.azimuthRange;
    c.maxAzimuthAngle = az + v.azimuthRange;
    c.setBoundary(new Box3(new Vector3(...v.bounds.min), new Vector3(...v.bounds.max)));
  };
  const unlimit = (c: CameraControls) => {
    c.minDistance = 0;
    c.maxDistance = Infinity;
    c.minPolarAngle = 0;
    c.maxPolarAngle = Math.PI;
    c.minAzimuthAngle = -Infinity;
    c.maxAzimuthAngle = Infinity;
    c.setBoundary();
  };

  const goTo = (goal: Goal, v: CameraView, to: AreaId, animate: boolean, reverse = false) => {
    const c = ref.current;
    if (!c) return;
    // Drawing on demand: the move (or the jump) starts on the next frame, so ask for one.
    requestFrame();
    const my = ++seq.current;
    view.current = v;
    tween.current = null;
    unlimit(c);
    if (!animate) {
      moving.current = false;
      void c.setLookAt(...goal.pos, ...goal.target, false);
      limit(c, v);
      c.enabled = true;
      onSettled(to);
      return;
    }
    // From where the camera is now (not where an earlier move was heading).
    const from: Goal = { pos: c.getPosition(tmpA, false).toArray(), target: c.getTarget(tmpB, false).toArray() };
    c.enabled = false;
    moving.current = true;
    tween.current = { from, to: goal, start: performance.now(), ms: moveDuration(from, goal), area: to, seq: my, reverse };
  };

  useFrame(({ invalidate }) => {
    const c = ref.current;
    if (!c) return;
    // The near plane follows the camera's distance (nearFor): no depth fighting far away, no
    // clipping close up. Re-set only on a real change (a projection update each frame is wasted).
    const cam = c.camera as PerspectiveCamera;
    const near = nearFor(c.getPosition(tmpA, false).distanceTo(c.getTarget(tmpB, false)));
    if (Math.abs(near - cam.near) > cam.near * 0.08) {
      cam.near = near;
      cam.updateProjectionMatrix();
    }
    const tw = tween.current;
    if (tw && tw.seq === seq.current) {
      const t = Math.min(1, (performance.now() - tw.start) / tw.ms);
      const p = (tw.reverse ? cameraPathReversed : cameraPath)(tw.from, tw.to, t);
      void c.setLookAt(...p.pos, ...p.target, false);
      // Drawing on demand (20.2b): a move asks for every frame until it ends.
      invalidate();
      if (t >= 1) {
        tween.current = null;
        moving.current = false;
        if (view.current) limit(c, view.current);
        c.enabled = true;
        onSettled(tw.area);
      }
      return;
    }
    // Zooming out: never past the walls, floor or ceiling, whichever way the camera looks.
    const v = view.current;
    if (!v) return;
    const room = roomDistanceLimit(c.getTarget(tmpB, false).toArray(), c.getPosition(tmpA, false).toArray());
    c.maxDistance = freeCam() ? room : Math.max(v.minDistance, Math.min(v.maxDistance, room));
  });

  useEffect(() => {
    const c = ref.current;
    if (c && !tween.current) c.enabled = !grabbing;
  }, [grabbing]);

  // Keyed by value: re-renders with equal focus points must not move the camera.
  const focusKey = focus ? JSON.stringify(focus) : "";
  useEffect(() => {
    const v = viewOf(viewId, aspect);
    const prev = last.current;
    last.current = { viewId, reset: resetSignal, aspectKey };
    // A new view (mode, whiteboard/table) or Reset view: the view's home, the whole table or board
    // (user, 28/11/2026: the practising table came in too close, on the step's close-up). Only
    // moving through the steps while staying at a table goes to a step's close-up.
    const home = !prev || prev.viewId !== viewId || prev.reset !== resetSignal || prev.aspectKey !== aspectKey;
    const stepView = !home && viewId !== "learn-board" && !viewId.endsWith("-top") && !!focus?.length;
    // Only the step changed and it has no points: the camera stays where the user put it.
    if (!home && !stepView) return;
    const goal = stepView ? focusView(AREAS[mode], focus!) : v;
    // A window resize at the whiteboard refits without a move.
    const resizeOnly = !!prev && prev.viewId === viewId && prev.reset === resetSignal && prev.aspectKey !== aspectKey;
    goTo(goal, v, mode, !!prev && !resizeOnly && !reducedMotion(), !!prev && playsReversed(prev.viewId, viewId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewId, focusKey, resetSignal, aspectKey]);

  return <CameraControls ref={ref} makeDefault smoothTime={0.45} />;
}

/**
 * Pins a DOM element to a 3D point. Replaces drei's <Html>, whose separate React root stayed
 * empty (and left the first frame undrawn) when the canvas mounted with a step already open,
 * e.g. after a page reload.
 */
/**
 * The band of the stage a floating card may use: below the tool buttons (and the project title)
 * and above whatever sits at the bottom (step strip + prompt, the run bar), with a small gap.
 */
function freeBand(anchor: HTMLElement): Insets {
  const stage = anchor.closest(".stage");
  if (!stage) return { top: POPUP.top, bottom: POPUP.bottom };
  const s = stage.getBoundingClientRect();
  let top = 12;
  for (const e of stage.querySelectorAll<HTMLElement>(".stage-top, .project-head")) {
    const r = e.getBoundingClientRect();
    if (r.height > 0) top = Math.max(top, r.bottom - s.top + 12);
  }
  let bottom = 12;
  for (const e of stage.querySelectorAll<HTMLElement>(".stage-bottom:not(.is-hidden) > *, .run-bar")) {
    const r = e.getBoundingClientRect();
    if (r.height > 0 && getComputedStyle(e).visibility !== "hidden") bottom = Math.max(bottom, s.bottom - r.top + 12);
  }
  return { top, bottom };
}

function PinToScreen({ anchor, target, keepVisible = false }: { anchor: [number, number, number]; target: RefObject<HTMLDivElement | null>; keepVisible?: boolean }) {
  const v = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size }) => {
    const el = target.current;
    if (!el) return;
    // The controls moved the camera this frame; its matrices are refreshed only at render time.
    camera.updateMatrixWorld();
    v.set(...anchor).project(camera);
    const behind = v.z > 1;
    // The card's real size and the stage's free band (measured: the tools wrap on narrow stages).
    const card = el.firstElementChild as HTMLElement | null;
    const box = card ? { width: card.offsetWidth, height: card.offsetHeight } : undefined;
    const insets = freeBand(el);
    el.style.setProperty("--pop-room", `${Math.max(160, Math.round(size.height - insets.top - insets.bottom))}px`);
    // `keepVisible`: an anchor behind the camera keeps the card at the right edge instead of hiding it.
    const [x, y] = behind && keepVisible ? clampPopup(Infinity, NaN, size, box, insets) : clampPopup((v.x + 1) * (size.width / 2), (1 - v.y) * (size.height / 2), size, box, insets);
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    el.style.visibility = behind && !keepVisible ? "hidden" : "visible"; // behind the camera
  });
  return null;
}

/**
 * What you see on the whiteboard is painted on the 3D board (useBoardTexture), so it moves with the
 * board in every camera move and never glitches (user, 28/11/2026). This keeps the real, invisible
 * lesson panel exactly over the painted one while the camera rests facing the board, so clicks,
 * the keyboard and screen readers work there; at any other time it is switched off (inert, no
 * pointer). At rest with the board off screen or too small to read, the lesson shows beside the
 * view instead (onDock); while the camera moves it never does.
 */
function PinWhiteboard({ el, onDock, moving, arrived }: { el: HTMLDivElement; onDock(docked: boolean): void; moving: MutableRefObject<boolean>; arrived: boolean }) {
  const corners = useMemo(() => whiteboardCorners().map((p) => new Vector3(...p)), []);
  const v = useMemo(() => new Vector3(), []);
  const docked = useRef<boolean | null>(null);
  const active = useRef<boolean | null>(null);
  // Drawing on demand: nothing else may draw once the camera has stopped, so ask for the frame that
  // makes the arrival's dock decision now, not at the next unrelated redraw.
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (arrived) invalidate();
  }, [arrived, invalidate]);
  // Leaving Learn: the panel stays in the page (20.2c), so switch it off on the way out.
  useEffect(
    () => () => {
      el.inert = true;
      delete el.dataset.active;
      el.style.transform = "";
    },
    [el],
  );
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    let behind = false;
    const quad = corners.map((c) => {
      v.copy(c).project(camera);
      if (v.z > 1) behind = true;
      return [(v.x + 1) * (size.width / 2), (1 - v.y) * (size.height / 2)] as Pt;
    }) as [Pt, Pt, Pt, Pt];
    let matrix: string | null = null;
    if (!moving.current && !behind) {
      const xs = quad.map((p) => p[0]);
      const ys = quad.map((p) => p[1]);
      const scale = (Math.max(...xs) - Math.min(...xs)) / WHITEBOARD_PX.width;
      const margin = 8;
      const onScreen = Math.min(...xs) >= -margin && Math.min(...ys) >= -margin && Math.max(...xs) <= size.width + margin && Math.max(...ys) <= size.height + margin;
      const minScale = docked.current === false ? MIN_BOARD_SCALE - 0.05 : MIN_BOARD_SCALE;
      if (onScreen && scale >= minScale) matrix = quadTransform(WHITEBOARD_PX.width, WHITEBOARD_PX.height, quad);
    }
    // Only once the camera has arrived in Learn (user, 04/12/2026: the whiteboard flickered on the
    // way from Build): on the first frame of a switch the board is still off screen and the move
    // hasn't started yet, which docked the lesson card for one frame, then undocked it.
    const dock = arrived && !moving.current && !matrix;
    if (docked.current !== dock) {
      docked.current = dock;
      perfMark(dock ? "dock" : "undock");
      onDock(dock);
    }
    const on = !!matrix;
    el.style.transform = matrix ?? "";
    if (active.current !== on) {
      active.current = on;
      el.inert = !on;
      // Only its buttons and links take the pointer (styles.css); scrolling and dragging over the
      // board's text still reach the 3D view (zoom, orbit).
      if (on) el.dataset.active = "";
      else delete el.dataset.active;
    }
  });
  return null;
}

/**
 * The lesson painted onto the whiteboard: a canvas texture repainted from the invisible panel
 * whenever its content, hover or focus changes (not every frame).
 */
function useBoardTexture(el: HTMLDivElement | null | undefined): CanvasTexture {
  const { canvas, texture } = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = WHITEBOARD_PX.width * BOARD_PAINT_SCALE;
    canvas.height = WHITEBOARD_PX.height * BOARD_PAINT_SCALE;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = BOARD_BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    return { canvas, texture };
  }, []);
  useEffect(() => {
    if (!el) return;
    const ctx = canvas.getContext("2d")!;
    let frame = 0;
    const paint = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        perfMark("board paint");
        paintPanel(el, ctx, WHITEBOARD_PX.width, WHITEBOARD_PX.height, BOARD_PAINT_SCALE, paint);
        texture.needsUpdate = true;
        // Drawing on demand (20.2b): the new picture needs a frame.
        invalidateAll();
      });
    };
    paint();
    // Not "style": the pin writes the transform every frame.
    const watch = new MutationObserver(paint);
    watch.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "disabled", "aria-current", "aria-pressed"] });
    const events = ["pointerover", "pointerout", "pointerdown", "pointerup", "focusin", "focusout"];
    for (const e of events) el.addEventListener(e, paint);
    void document.fonts?.ready.then(paint);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      for (const e of events) el.removeEventListener(e, paint);
    };
  }, [el, canvas, texture]);
  return texture;
}

/** Which parts and wires a table holds (not their step states: a new step needs no new shaders). */
const contentsKey = (m: SceneModel) => [m.pico, ...m.parts.map((p) => p.key ?? p.part.ref), ...m.wires.map((w) => w.id)].join("|");

/**
 * 20.2c: no stutter on the first trip to a table. Three.js builds a material's shader and uploads a
 * shape or texture the first time it draws it, which happened in the middle of a move (the user's
 * Mac: 63-104 ms frames on the first trip to Build). Once the room has loaded, and again whenever
 * a table's contents change, this draws the whole room once into a 1 × 1 picture nobody sees:
 * hidden areas shown and nothing skipped for being out of view, shadows included. Then everything
 * is put back. The cost is one frame at load (behind the loading screen) or when a project opens.
 */
function WarmUp({ warmKey }: { warmKey: string }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    // Two frames later: every piece of the new contents is mounted and has its material.
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        const hidden: Object3D[] = [];
        const culled: Object3D[] = [];
        scene.traverse((o) => {
          if (!o.visible) {
            hidden.push(o);
            o.visible = true;
          }
          if (o.frustumCulled) {
            culled.push(o);
            o.frustumCulled = false;
          }
        });
        // Shaders as the screen needs them (drawing into a picture builds other variants: no tone
        // mapping, another colour output), then one draw into a picture for the uploads.
        perfMark("warm-up");
        gl.compile(scene, camera);
        const target = new WebGLRenderTarget(1, 1);
        const before = gl.getRenderTarget();
        gl.shadowMap.needsUpdate = true;
        gl.setRenderTarget(target);
        gl.render(scene, camera);
        gl.setRenderTarget(before);
        target.dispose();
        for (const o of hidden) o.visible = false;
        for (const o of culled) o.frustumCulled = true;
        // The shadow map now has everything in it: draw it again as it should be.
        gl.shadowMap.needsUpdate = true;
        invalidate();
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [warmKey, gl, scene, camera, invalidate]);
  return null;
}

export default function Workbench({ mode, learnView, build, learn, resetSignal, onHover, onTarget, onLearnPart, onLearnWire, onHoverTarget, popupTarget, whiteboardEl, onWhiteboardDock, onSettled, lessonPopupTarget, lessonBelow = false, onReady }: WorkbenchProps) {
  const moving = useRef(false);
  const showPerf = useShowPerf();
  // 3D quality preset (Settings → Appearance), live.
  const quality = useQuality();
  const qs = QUALITY[quality];
  const boardTexture = useBoardTexture(whiteboardEl);
  // The step pop-up belongs to the build table (which sits at the room's origin, so its own
  // coordinates are room coordinates).
  const anchor = popupTarget && mode === "build" ? popupAnchor(build.model.focus, build.model.board) : null;
  // The lesson card beside the practising table: by the step's points, or the board's middle.
  const lessonAnchor = useMemo(() => toWorld(AREAS.learn, lessonCardAnchor(learn.model.focus, learn.model.board, lessonBelow)), [learn.model.focus, learn.model.board, lessonBelow]);
  // Lights follow the theme (Settings → Appearance) without a reload: only their brightness.
  // The room's lighting, the same in both app themes.
  const rig = ROOM_RIG;
  // The area the camera last settled in: until the camera has arrived, both areas are drawn.
  const [settled, setSettledState] = useState<AreaId>(mode);
  // 20.2c: the arrival's changes (hide the table left behind, move the shadow area, redraw the
  // shadow map) wait until the camera has been still for a moment, so whatever they cost lands on a
  // frame where nothing moves (the user's Mac: ~95 ms frames right at the end of table-changing moves).
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (settleTimer.current && clearTimeout(settleTimer.current)), []);
  const setSettled = (a: AreaId) => {
    perfMark("arrived");
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      if (moving.current) return; // a new move began: its own arrival will settle
      perfMark("settle");
      setSettledState(a);
      onSettled?.(a);
    }, SETTLE_DELAY_MS);
  };
  const shown = (a: AreaId) => a === mode || a === settled;
  const active = mode === "build" ? build : learn;
  // The shadow area moves to a table once the camera has arrived there (lighting itself never changes).
  const shadowArea = settled;
  const shadowKey = `${shadowArea}:${boardKey((shadowArea === "build" ? build : learn).model)}`;
  const shadowAt = useMemo(() => toWorld(AREAS[shadowArea], [0, DESK.topY, DESK.centerZ]), [shadowArea]);
  const hoverTarget = (t: Target | null, e?: ThreeEvent<PointerEvent>) => {
    onHoverTarget?.(t && e ? t : null);
    if (!t || !e) return onHover(null);
    // The board on this table (M22: the Uno in the Playground), also while nothing is wired yet.
    onHover({ lines: describeTarget(t, active.resolved, getBoard(active.model.board ?? PICO_2_W.id) ?? PICO_2_W), x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
  };
  const hoverPart = (ref: string | null, e?: ThreeEvent<PointerEvent>) => {
    if (!ref || !e) return onHover(null);
    onHover({ lines: describePart(ref, active.resolved), x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
  };
  const clickBuild = () => {};

  return (
    <Canvas
      camera={{ fov: FOV, near: 1, far: 9000, position: [...viewOf(viewFor(mode, learnView)).pos] }}
      dpr={[1, qs.maxDpr]}
      // 20.2b: draw only when something changes (camera, a move, hover, a pulse, a repaint).
      frameloop="demand"
      shadows="percentage"
      onPointerMissed={() => onHover(null)}
      onCreated={({ gl }) => {
        // Neutral tone mapping keeps hues true (resistor bands, wire colours) where ACES shifts them.
        gl.toneMapping = NeutralToneMapping;
        gl.toneMappingExposure = 1;
        requestAnimationFrame(() => onReady?.());
      }}
      aria-label="3D view of the room: the learning table with its whiteboard, and the build table with the breadboard and the microcontroller board"
      role="img"
    >
      <QualityContext.Provider value={qs}>
      <RoomLights rig={rig} envResolution={qs.envResolution} />
      <RoomKeyLights rig={rig} at={shadowAt} shadowMapSize={qs.shadowMapSize} shadowRadius={qs.shadowRadius} />
      <ShadowsOnChange drawKey={`${shadowKey}#${quality}`} />
      <Room rig={rig} />
      <SideWalls />
      {/* Each corner is drawn only while the camera is there or on its way (like the tables). */}
      <group visible={shown("learn")}>
        <Whiteboard texture={boardTexture} rig={rig} />
        <LearnCorner />
      </group>
      <group visible={shown("build")}>
        <BuildCorner rig={rig} />
      </group>

      <BenchArea area="build" model={build.model} active={mode === "build"} shown={shown("build")} rig={rig} onHoverTarget={hoverTarget} onHoverPart={hoverPart} onTarget={clickBuild} />
      <BenchArea area="learn" model={learn.model} active={mode === "learn"} shown={shown("learn")} rig={rig} onHoverTarget={hoverTarget} onHoverPart={hoverPart} onTarget={onTarget} {...(onLearnPart ? { onPart: onLearnPart } : {})} {...(onLearnWire ? { onWire: onLearnWire } : {})} />

      {anchor && popupTarget && <PinToScreen anchor={anchor} target={popupTarget} />}
      {mode === "learn" && lessonPopupTarget && <PinToScreen anchor={lessonAnchor} target={lessonPopupTarget} keepVisible />}
      {/* Until the camera has left Learn, the board keeps its text. */}
      {(mode === "learn" || settled === "learn") && whiteboardEl && onWhiteboardDock && <PinWhiteboard el={whiteboardEl} onDock={onWhiteboardDock} moving={moving} arrived={mode === "learn" && settled === "learn"} />}

      {(perfEnabled() || showPerf) && <PerfProbe />}
      <WarmUp warmKey={`${contentsKey(build.model)}#${contentsKey(learn.model)}#${quality}`} />
      <CameraRig mode={mode} learnView={learnView} focus={active.model.focus} resetSignal={resetSignal} onSettled={setSettled} moving={moving} />
      </QualityContext.Provider>
    </Canvas>
  );
}
