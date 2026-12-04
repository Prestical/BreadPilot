// The room's lights, the reflections metal parts pick up, and the tables with their cutting mats.
// Everything is made at run time (no image or HDR files), so it works offline.
//
// M20 20.1.1 lighting rig (room/palette.ts lightRig): a restrained sky/ground fill and reflections
// for the whole room, daylight through the window (evening: dim), and per table a key light (the
// ceiling panel above it, the only light casting shadows, near-neutral so component colours stay
// true) and a weaker fill from the other side. The room looks the same in both app themes (user,
// 28/11/2026); the theme changes only the UI.
import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { ExtrudeGeometry, Object3D, type DirectionalLight } from "three";
import { BOARD } from "./coords";
import { MAT, matTexture } from "./textures";
import { BuildDesk, LearnBench, M, roundedRectGeometry, roundedRectShape } from "./room/Furniture";
import { lightRig, type LightRig } from "./room/palette";
import { perfMark } from "../perf/marks";

/** Table top size in mm (x across, z toward the user) and where its top surface is. */
export const DESK = { width: 1100, depth: 620, thickness: 36, centerZ: 6, topY: -BOARD.height - MAT.thickness };

/** How bright the part previews' lights are: full in the light theme, a little lower in the dark one. */
export const lightLevel = (dark: boolean) => (dark ? 0.8 : 1);

/** Where the daylight comes from: the window on the room's +x wall, high up. */
const WINDOW_LIGHT_POS: [number, number, number] = [1700, 1500, 1100];

/** Light that fills the whole room: sky/ground light, daylight from the window, reflections. */
export function RoomLights({ rig, envResolution = 128 }: { rig: LightRig; envResolution?: number }) {
  return (
    <>
      <hemisphereLight args={[rig.hemisphere.sky, rig.hemisphere.ground, rig.hemisphere.intensity]} />
      <directionalLight position={WINDOW_LIGHT_POS} color={rig.window.color} intensity={rig.window.intensity} />
      {/* What shiny metal reflects: a big soft lamp above, a window on the left, a dim room. */}
      <Environment resolution={envResolution} frames={1} environmentIntensity={rig.environment}>
        <color attach="background" args={["#6f757f"]} />
        <Lightformer form="rect" intensity={3} position={[0, 6, 1]} rotation-x={Math.PI / 2} scale={[9, 7, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[-7, 2.5, 0]} rotation-y={Math.PI / 2} scale={[7, 3.5, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[6, 2, 4]} rotation-y={-Math.PI / 3} scale={[4, 2.5, 1]} color="#ffe9c9" />
      </Environment>
    </>
  );
}

/** Where the room's key light comes from: mostly from above (the ceiling panels), a little from the side. */
export const KEY_DIR: [number, number, number] = [0.32, 1, 0.22];
/** The fill comes from the opposite side, lower. */
export const FILL_DIR: [number, number, number] = [-0.55, 0.6, -0.4];
const KEY_DISTANCE = 1100;

/**
 * The room's key and fill lights: one fixed direction for the whole room, always on, so nothing
 * changes brightness or colour while the camera moves (user, 28/11/2026). Each table used to have
 * its own pair, switched with the mode; directional lights light the whole room, so during a move
 * both pairs were on and everything got brighter and then darker again.
 * Only the key light's shadow area moves: `at` is the table the camera has arrived at (its shadow
 * camera covers that table alone, sharp enough for the breadboard's small parts).
 */
export function RoomKeyLights({ rig, at, shadowMapSize = 2048, shadowRadius = 3 }: { rig: LightRig; at: [number, number, number]; shadowMapSize?: number; shadowRadius?: number }) {
  const target = useMemo(() => new Object3D(), []);
  const key = useRef<DirectionalLight>(null);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  // A new shadow map size (quality preset, 20.2d): free the old map and let the next frame make the
  // new one. The light itself stays: rebuilding it left materials pointing at a freed map for a
  // frame (WebGL "texture format and sampler type" errors in the console).
  const sizeRef = useRef(shadowMapSize);
  useEffect(() => {
    const light = key.current;
    if (!light || sizeRef.current === shadowMapSize) return;
    sizeRef.current = shadowMapSize;
    light.shadow.map?.dispose();
    light.shadow.map = null;
    light.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [shadowMapSize, gl, invalidate]);
  const n = Math.hypot(...KEY_DIR);
  const pos: [number, number, number] = [at[0] + (KEY_DIR[0] / n) * KEY_DISTANCE, at[1] + (KEY_DIR[1] / n) * KEY_DISTANCE, at[2] + (KEY_DIR[2] / n) * KEY_DISTANCE];
  const fn = Math.hypot(...FILL_DIR);
  return (
    <>
      <primitive object={target} position={at} />
      <directionalLight ref={key} target={target} position={pos} color={rig.key.color} intensity={rig.key.intensity} castShadow shadow-mapSize={[sizeRef.current, sizeRef.current]} shadow-bias={-0.0004} shadow-normalBias={0.3} shadow-radius={shadowRadius}>
        <orthographicCamera attach="shadow-camera" args={[-700, 700, 520, -520, 100, 2200]} />
      </directionalLight>
      <directionalLight target={target} position={[at[0] + (FILL_DIR[0] / fn) * 900, at[1] + (FILL_DIR[1] / fn) * 900, at[2] + (FILL_DIR[2] / fn) * 900]} color={rig.fill.color} intensity={rig.fill.intensity} />
    </>
  );
}

/** Lights for the small part previews (Supported parts): their own, unchanged look, no shadows. */
export function StudioLights({ dark }: { dark: boolean }) {
  const k = lightLevel(dark);
  const target = useMemo(() => new Object3D(), []);
  return (
    <>
      <hemisphereLight args={["#ffffff", "#8a8f99", 1.05 * k]} />
      <primitive object={target} />
      <directionalLight target={target} position={[70, 180, 95]} intensity={2.1 * k} />
      <directionalLight target={target} position={[-80, 90, -60]} intensity={0.5 * k} />
      <Environment resolution={128} frames={1} environmentIntensity={0.55 * k}>
        <color attach="background" args={["#6f757f"]} />
        <Lightformer form="rect" intensity={3} position={[0, 6, 1]} rotation-x={Math.PI / 2} scale={[9, 7, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[-7, 2.5, 0]} rotation-y={Math.PI / 2} scale={[7, 3.5, 1]} />
      </Environment>
    </>
  );
}

/** The room's lighting: the same in both app themes (the theme changes only the UI). */
export const ROOM_RIG = lightRig();

/**
 * Draws the shadow map only when what stands on the board changes (`drawKey`), not every frame:
 * nothing in the scene moves by itself, so the camera can turn at no extra cost.
 */
export function ShadowsOnChange({ drawKey }: { drawKey: string }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    perfMark("shadow redraw");
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    // Once more after the new parts' geometry is on the GPU.
    const again = setTimeout(() => {
      gl.shadowMap.needsUpdate = true;
      invalidate();
    }, 120);
    return () => clearTimeout(again);
  }, [gl, invalidate, drawKey]);
  return null;
}

/** Mat corner radius (mm): a real cutting mat's rounded corners. */
const MAT_RADIUS = 8;

/** The cutting mat: a rounded slab with a little thickness and its printed top. */
export function CuttingMat() {
  const slab = useMemo(() => {
    const g = new ExtrudeGeometry(roundedRectShape(MAT.width, MAT.depth, MAT_RADIUS), { depth: MAT.thickness - 0.2, bevelEnabled: false, curveSegments: 6 });
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const top = useMemo(() => roundedRectGeometry(MAT.width, MAT.depth, MAT_RADIUS), []);
  const matY = DESK.topY + MAT.thickness;
  const slabMat = M.matSlab();
  const printMat = M.matPrint(matTexture());
  return (
    <group>
      <mesh geometry={slab} position={[0, DESK.topY + 0.05, DESK.centerZ]} material={slabMat} castShadow receiveShadow raycast={() => null} />
      <mesh geometry={top} position={[0, matY, DESK.centerZ]} rotation={[-Math.PI / 2, 0, 0]} material={printMat} receiveShadow raycast={() => null} />
    </group>
  );
}

/**
 * A table with its cutting mat: the learning workbench (wood on a steel frame) or the AI build
 * workstation (graphite, LED edges). `floorY` given: legs down to the floor.
 */
export function Desk({ floorY, variant = "learn", rig }: { floorY: number; variant?: "learn" | "build"; rig: LightRig }) {
  return (
    <group>
      {variant === "build" ? <BuildDesk t={DESK} floorY={floorY} rig={rig} /> : <LearnBench t={DESK} floorY={floorY} />}
      <CuttingMat />
    </group>
  );
}
