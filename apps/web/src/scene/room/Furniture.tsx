// M20 20.1.1: the room's furniture and equipment as coded shapes (no model files, like the parts:
// docs/3d-models.md). Materials are shared module-wide, repeated pieces (drawers, handles) are
// instanced, nothing catches the pointer, and only the tables cast real shadows; everything else is
// grounded with soft painted shadows. The theme changes only light-driven glow (LightRig), never
// colours.
import { useLayoutEffect, useMemo, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
import { useQualitySettings } from "../quality";
import { useThree } from "@react-three/fiber";
import { BackSide, InstancedMesh, MeshStandardMaterial, Object3D, Quaternion, Shape, ShapeGeometry, Vector3, type Texture } from "three";
import { woodTexture } from "../textures";
import { BUILD, LEARN, ROOM_COLORS, type LightRig } from "./palette";
import { colourCodePosterTexture, drawerLabelsTexture, softBoxShadowTexture, softShadowTexture } from "./roomTextures";

export const none = () => null;

/**
 * For a thin layer lying on another surface (the whiteboard's face, painted shadows, a poster, the
 * mat's print): drawn a little nearer in depth than the surface under it, so the two never fight
 * (flicker) at a distance, whatever the depth precision (with the near plane in layout.ts nearFor).
 */
export const DECAL = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 } as const;
type V3 = [number, number, number];

const mats = new Map<string, MeshStandardMaterial>();
/** One shared material per look (never one per mesh). */
export function mat(key: string, make: () => MeshStandardMaterial): MeshStandardMaterial {
  let m = mats.get(key);
  if (!m) mats.set(key, (m = make()));
  return m;
}
export const M = {
  wood: () => mat("wood", () => new MeshStandardMaterial({ map: woodTexture(), roughness: 0.55 })),
  learnMetal: () => mat("learn-metal", () => new MeshStandardMaterial({ color: LEARN.metal, roughness: 0.45, metalness: 0.55 })),
  graphite: () => mat("graphite", () => new MeshStandardMaterial({ color: BUILD.graphite, roughness: 0.62, metalness: 0.15 })),
  buildMetal: () => mat("build-metal", () => new MeshStandardMaterial({ color: BUILD.metal, roughness: 0.38, metalness: 0.7 })),
  aluminium: () => mat("aluminium", () => new MeshStandardMaterial({ color: ROOM_COLORS.frame, roughness: 0.38, metalness: 0.3 })),
  darkPlastic: () => mat("dark-plastic", () => new MeshStandardMaterial({ color: ROOM_COLORS.handle, roughness: 0.5 })),
  cabinet: () => mat("cabinet", () => new MeshStandardMaterial({ color: ROOM_COLORS.cabinet, roughness: 0.55, metalness: 0.25 })),
  drawer: () => mat("drawer", () => new MeshStandardMaterial({ color: ROOM_COLORS.drawer, roughness: 0.22, metalness: 0 })),
  shelf: () => mat("shelf", () => new MeshStandardMaterial({ color: ROOM_COLORS.shelf, roughness: 0.6 })),
  matSlab: () => mat("mat-slab", () => new MeshStandardMaterial({ color: "#245c47", roughness: 0.9 })),
  matPrint: (tex: Texture) => mat("mat-print", () => new MeshStandardMaterial({ map: tex, roughness: 0.85, ...DECAL })),
  paper: (tex: Texture, key: string) => mat(`paper-${key}`, () => new MeshStandardMaterial({ map: tex, roughness: 0.85, ...DECAL })),
  shadow: () => mat("soft-shadow", () => new MeshStandardMaterial({ color: "#000000", alphaMap: softShadowTexture(), transparent: true, depthWrite: false, opacity: 0.38, ...DECAL })),
  boxShadow: () => mat("soft-box-shadow", () => new MeshStandardMaterial({ color: "#000000", alphaMap: softBoxShadowTexture(), transparent: true, depthWrite: false, opacity: 0.4, ...DECAL })),
};

/** A soft painted shadow lying on a surface (floor: rotation -90° about x). */
export function SoftShadow({ position, size, rotation = [-Math.PI / 2, 0, 0], box = false, opacity }: { position: V3; size: [number, number]; rotation?: V3; box?: boolean; opacity?: number }) {
  const material = box ? M.boxShadow() : M.shadow();
  const m = useMemo(() => (opacity === undefined ? material : Object.assign(material.clone(), { opacity })), [material, opacity]);
  return (
    <mesh position={position} rotation={rotation} raycast={none} renderOrder={1}>
      <planeGeometry args={size} />
      <primitive object={m} attach="material" />
    </mesh>
  );
}

/** A plain box with a shared material. */
export function Part({ size, position, material, rotation }: { size: V3; position: V3; material: MeshStandardMaterial; rotation?: V3 }) {
  return (
    <mesh position={position} rotation={rotation} material={material} raycast={none} castShadow receiveShadow>
      <boxGeometry args={size} />
    </mesh>
  );
}

/** A box with rounded edges and a shared material. */
export function Rounded({ size, position, radius, material, rotation, shadows = true }: { size: V3; position: V3; radius: number; material: MeshStandardMaterial; rotation?: V3; shadows?: boolean }) {
  const q = useQualitySettings();
  return <RoundedBox args={size} radius={radius} smoothness={q.roundedSmoothness} position={position} rotation={rotation} material={material} raycast={none} castShadow={shadows} receiveShadow />;
}

/** A rounded rectangle outline centred on 0 (w across, h along). */
export function roundedRectShape(w: number, h: number, r: number): Shape {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A flat rounded rectangle with 0..1 UVs (the cutting mat's printed top). */
export function roundedRectGeometry(w: number, h: number, r: number): ShapeGeometry {
  const x = -w / 2;
  const y = -h / 2;
  const g = new ShapeGeometry(roundedRectShape(w, h, r), 6);
  const pos = g.attributes.position!;
  const uv = g.attributes.uv!;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - x) / w, (pos.getY(i) - y) / h);
  uv.needsUpdate = true;
  return g;
}

export interface TableSize {
  width: number;
  depth: number;
  thickness: number;
  centerZ: number;
  topY: number;
}

/**
 * The learning & playground workbench: a solid wood top with rounded edges on a steel frame
 * (apron, four square legs with feet, stretchers), and a lower shelf. Grounded with soft shadows.
 */
export function LearnBench({ t, floorY }: { t: TableSize; floorY: number }) {
  const under = t.topY - t.thickness;
  const legH = under - floorY;
  const leg = 42;
  const inX = t.width / 2 - 60;
  const inZ = t.depth / 2 - 55;
  const legs: [number, number][] = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * inX, t.centerZ + sz * inZ] as [number, number]));
  const metal = M.learnMetal();
  return (
    <group>
      <Rounded size={[t.width, t.thickness, t.depth]} position={[0, t.topY - t.thickness / 2, t.centerZ]} radius={7} material={M.wood()} />
      {/* Apron: a steel frame just under the top. */}
      <Part size={[t.width - 120, 60, 22]} position={[0, under - 30, t.centerZ - inZ]} material={metal} />
      <Part size={[t.width - 120, 60, 22]} position={[0, under - 30, t.centerZ + inZ]} material={metal} />
      <Part size={[22, 60, t.depth - 110]} position={[-inX, under - 30, t.centerZ]} material={metal} />
      <Part size={[22, 60, t.depth - 110]} position={[inX, under - 30, t.centerZ]} material={metal} />
      {legs.map(([x, z]) => (
        <group key={`${x},${z}`}>
          <Part size={[leg, legH - 12, leg]} position={[x, floorY + 12 + (legH - 12) / 2, z]} material={metal} />
          <Part size={[leg + 14, 12, leg + 14]} position={[x, floorY + 6, z]} material={M.darkPlastic()} />
          <SoftShadow position={[x, floorY + 0.6, z]} size={[150, 150]} opacity={0.45} />
        </group>
      ))}
      {/* Side stretchers and a lower shelf. */}
      <Part size={[22, 34, t.depth - 110]} position={[-inX, floorY + 190, t.centerZ]} material={metal} />
      <Part size={[22, 34, t.depth - 110]} position={[inX, floorY + 190, t.centerZ]} material={metal} />
      <Rounded size={[t.width - 150, 18, t.depth - 130]} position={[0, floorY + 216, t.centerZ]} radius={4} material={M.wood()} />
      <SoftShadow position={[0, floorY + 0.5, t.centerZ]} size={[t.width + 220, t.depth + 220]} box opacity={0.32} />
    </group>
  );
}

/**
 * The AI build workstation: a graphite top on matte metal side frames, a riser shelf at the back
 * and a small side panel. Cyan and violet LED strips light the edges only, never the circuit.
 */
export function BuildDesk({ t, floorY, rig }: { t: TableSize; floorY: number; rig: LightRig }) {
  const under = t.topY - t.thickness;
  const legH = under - floorY;
  const sideX = t.width / 2 - 70;
  const back = t.centerZ - t.depth / 2;
  const front = t.centerZ + t.depth / 2;
  const metal = M.buildMetal();
  return (
    <group>
      <Rounded size={[t.width, t.thickness, t.depth]} position={[0, t.topY - t.thickness / 2, t.centerZ]} radius={8} material={M.graphite()} />
      {/* Two side frames: an upright with a foot bar and a top bar each. */}
      {[-1, 1].map((sx) => (
        <group key={sx}>
          <Part size={[56, legH - 20, 56]} position={[sx * sideX, floorY + 20 + (legH - 20) / 2, t.centerZ]} material={metal} />
          <Rounded size={[70, 26, t.depth - 40]} position={[sx * sideX, floorY + 13, t.centerZ]} radius={6} material={metal} />
          <Part size={[60, 40, t.depth - 80]} position={[sx * sideX, under - 20, t.centerZ]} material={metal} />
          <SoftShadow position={[sx * sideX, floorY + 0.6, t.centerZ]} size={[180, t.depth + 60]} box opacity={0.5} />
        </group>
      ))}
      <Part size={[t.width - 2 * sideX + 40, 70, 30]} position={[0, floorY + legH * 0.55, t.centerZ]} material={metal} />
      {/* Cyan strip under the front edge: lights the floor, not the board. */}
      <mesh position={[0, under - 4, front - 14]} raycast={none}>
        <boxGeometry args={[t.width - 60, 5, 6]} />
        <meshStandardMaterial color={BUILD.cyan} emissive={BUILD.cyan} emissiveIntensity={rig.accentGlow} toneMapped={false} />
      </mesh>
      {/* Riser shelf at the back, violet strip along its top front edge. */}
      <Rounded size={[t.width - 80, 24, 150]} position={[0, t.topY + 150, back + 80]} radius={5} material={M.graphite()} />
      {[-1, 1].map((sx) => (
        <Part key={sx} size={[24, 150, 130]} position={[sx * (t.width / 2 - 70), t.topY + 75, back + 80]} material={metal} />
      ))}
      <mesh position={[0, t.topY + 163, back + 156]} raycast={none}>
        <boxGeometry args={[t.width - 120, 4, 4]} />
        <meshStandardMaterial color={BUILD.violet} emissive={BUILD.violet} emissiveIntensity={rig.accentGlow} toneMapped={false} />
      </mesh>
      {/* The AI panel on the riser's right: a dark screen with a faint violet edge. */}
      <group position={[t.width / 2 - 230, t.topY + 270, back + 90]} rotation={[-0.12, 0, 0]}>
        <Rounded size={[300, 190, 16]} position={[0, 0, 0]} radius={6} material={M.graphite()} />
        <mesh position={[0, 0, 8.6]} raycast={none}>
          <planeGeometry args={[272, 162]} />
          <meshStandardMaterial color="#11141c" emissive="#2a2550" emissiveIntensity={0.6} roughness={0.2} {...DECAL} />
        </mesh>
        <mesh position={[0, -98, 4]} raycast={none}>
          <boxGeometry args={[280, 3, 3]} />
          <meshStandardMaterial color={BUILD.violet} emissive={BUILD.violet} emissiveIntensity={rig.accentGlow * 0.8} toneMapped={false} />
        </mesh>
      </group>
      <SoftShadow position={[0, floorY + 0.5, t.centerZ]} size={[t.width + 200, t.depth + 200]} box opacity={0.3} />
    </group>
  );
}

/**
 * The desk lamp in its own frame (mm, base at 0, +z = towards the board): the joints the arms run
 * between, and the head's tilt. The arms are made from these points, so they always meet at their
 * hinges. Used by the model and by its light.
 */
const LAMP = {
  /** Turned on the table so the head reaches over towards the board. */
  turn: 1.05,
  scale: 0.85,
  /** Hinge on the base, elbow, and the hinge the shade hangs from. */
  foot: [0, 30, -10] as V3,
  elbow: [0, 228, -62] as V3,
  head: [0, 262, 150] as V3,
  /** The shade's tilt about x: negative points its mouth forward, down onto the table. */
  headTilt: -0.42,
  /** The bulb, in the shade's frame (the shade hangs down from the head hinge). */
  bulb: [0, -40, 0] as V3,
};

/**
 * The lamp's light, placed where the model's bulb is. Kept apart from the model (20.2c): it must
 * stay in the scene even while its table is hidden, because a light in a hidden group drops out of
 * three.js's light count and every shader is rebuilt (a stutter after each mode switch).
 */
export function DeskLampLight({ at, rig, on = true }: { at: V3; rig: LightRig; on?: boolean }) {
  return (
    <group position={at} rotation={[0, LAMP.turn, 0]} scale={LAMP.scale}>
      <group position={LAMP.head} rotation={[LAMP.headTilt, 0, 0]}>
        <pointLight position={LAMP.bulb} color={rig.lamp.color} intensity={on ? rig.lamp.intensity : 0} distance={560} decay={0} />
      </group>
    </group>
  );
}

const UP = new Vector3(0, 1, 0);
/** A round rod from one point to another (a cylinder turned onto the line between them). */
function Strut({ from, to, radius, material, shadow = true }: { from: V3; to: V3; radius: number; material: MeshStandardMaterial; shadow?: boolean }) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const d = b.clone().sub(a);
    return { position: a.add(b).multiplyScalar(0.5).toArray() as V3, quaternion: new Quaternion().setFromUnitVectors(UP, d.clone().normalize()), length: d.length() };
  }, [from, to]);
  return (
    <mesh position={position} quaternion={quaternion} material={material} raycast={none} castShadow={shadow}>
      <cylinderGeometry args={[radius, radius, length, 10]} />
    </mesh>
  );
}

/** A hinge: a short barrel across the arm (along x). */
function Knuckle({ at, radius, width, material }: { at: V3; radius: number; width: number; material: MeshStandardMaterial }) {
  return (
    <mesh position={at} rotation={[0, 0, Math.PI / 2]} material={material} raycast={none} castShadow>
      <cylinderGeometry args={[radius, radius, width, 16]} />
    </mesh>
  );
}

/** Twin rods side by side, like a real lamp's arm. */
const pair = (p: V3, dx: number): V3 => [p[0] + dx, p[1], p[2]];
const ROD_GAP = 7;

/** The inside of the shade: light, lit by the bulb (the outside's material shows only one face). */
const shadeInside = () => mat("lamp-shade-inside", () => new MeshStandardMaterial({ color: "#efe7d8", roughness: 0.6, side: BackSide }));

/** An articulated desk lamp (its light is DeskLampLight). `at`: its base on the table top. */
export function DeskLampModel({ at, rig, on = true }: { at: V3; rig: LightRig; on?: boolean }) {
  const metal = M.learnMetal();
  const joint = M.darkPlastic();
  const { foot, elbow, head } = LAMP;
  return (
    <group position={at} rotation={[0, LAMP.turn, 0]} scale={LAMP.scale}>
      {/* A heavy round base with a post for the foot hinge. */}
      <mesh position={[0, 6, 0]} material={metal} raycast={none} castShadow receiveShadow>
        <cylinderGeometry args={[54, 60, 12, 32]} />
      </mesh>
      <mesh position={[0, 13, 0]} material={joint} raycast={none}>
        <cylinderGeometry args={[46, 50, 2, 32]} />
      </mesh>
      <mesh position={[0, 20, -10]} material={metal} raycast={none} castShadow>
        <boxGeometry args={[26, 16, 18]} />
      </mesh>
      <Knuckle at={foot} radius={9} width={30} material={joint} />

      {/* Lower arm leans back to the elbow; upper arm reaches forward over the table. */}
      <Strut from={pair(foot, -ROD_GAP)} to={pair(elbow, -ROD_GAP)} radius={3.6} material={metal} />
      <Strut from={pair(foot, ROD_GAP)} to={pair(elbow, ROD_GAP)} radius={3.6} material={metal} />
      <Knuckle at={elbow} radius={10} width={30} material={joint} />
      <Strut from={pair(elbow, -ROD_GAP)} to={pair(head, -ROD_GAP)} radius={3.2} material={metal} />
      <Strut from={pair(elbow, ROD_GAP)} to={pair(head, ROD_GAP)} radius={3.2} material={metal} />
      <Knuckle at={head} radius={7} width={26} material={joint} />

      {/* The shade hangs from the head hinge: a cap, then a cone opening down and forward. */}
      <group position={head} rotation={[LAMP.headTilt, 0, 0]}>
        <mesh position={[0, -8, 0]} material={metal} raycast={none} castShadow>
          <cylinderGeometry args={[11, 13, 16, 20]} />
        </mesh>
        <mesh position={[0, -46, 0]} material={metal} raycast={none} castShadow>
          <cylinderGeometry args={[14, 48, 64, 32, 1, true]} />
        </mesh>
        <mesh position={[0, -46, 0]} material={shadeInside()} raycast={none}>
          <cylinderGeometry args={[13.4, 47.2, 63.6, 32, 1, true]} />
        </mesh>
        <mesh position={LAMP.bulb} raycast={none}>
          <sphereGeometry args={[12, 16, 12]} />
          <meshStandardMaterial color="#fff6e6" emissive="#ffe2b8" emissiveIntensity={on ? rig.lamp.glow : 0} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/** Supported part kinds for the drawer labels (only parts BreadPilot knows, plus "Spare"). */
export const DRAWER_LABELS = ["LEDs", "Resistors", "Buttons", "Switches", "Knobs", "Buzzers", "OLED", "DHT11", "Jumpers", "Headers", "Light", "Thermistor", "Tilt", "Reed", "Touch", "IR", "Sound", "Water", "Soil", "Hall", "Motion", "Clock", "Spare", "Spare"];

/** The drawer grid, in the cabinet's own mm (centre of each drawer front): kept for 20.3 (open a drawer). */
export function drawerSlots(cols: number, rows: number, cell: { w: number; h: number }, top: number): V3[] {
  const out: V3[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([(c - (cols - 1) / 2) * cell.w, top - r * cell.h - cell.h / 2, 0]);
  return out;
}

/**
 * The component organizer: a painted steel cabinet with a grid of small plastic drawers, each with
 * a handle and a label. Drawer fronts and handles are two instanced meshes; labels are one plane.
 * Nothing is drawn inside the drawers while they're closed (20.3 adds open drawers).
 */
export function DrawerCabinet({ width, depth, height, floorY }: { width: number; depth: number; height: number; floorY: number }) {
  const cols = 3;
  const rows = 8;
  const cell = { w: (width - 50) / cols, h: (height - 360) / rows };
  const top = floorY + height - 30;
  const slots = useMemo(() => drawerSlots(cols, rows, cell, top), [cell.w, cell.h, top]);
  const invalidate = useThree((s) => s.invalidate);
  const fronts = useRef<InstancedMesh>(null);
  const handles = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = new Object3D();
    slots.forEach(([x, y], i) => {
      o.position.set(x, y, depth / 2 + 6);
      o.updateMatrix();
      fronts.current?.setMatrixAt(i, o.matrix);
      o.position.set(x, y - cell.h * 0.18, depth / 2 + 16);
      o.updateMatrix();
      handles.current?.setMatrixAt(i, o.matrix);
    });
    if (fronts.current) fronts.current.instanceMatrix.needsUpdate = true;
    if (handles.current) handles.current.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [slots, depth, cell.h, invalidate]);
  const labels = useMemo(() => drawerLabelsTexture(DRAWER_LABELS, cols, rows), []);
  const gridH = cell.h * rows;
  return (
    <group>
      <Rounded size={[width, height, depth]} position={[0, floorY + height / 2, 0]} radius={10} material={M.cabinet()} />
      {/* Plinth and a lower door with a long handle. */}
      <Part size={[width - 20, 40, depth - 20]} position={[0, floorY + 20, 0]} material={M.darkPlastic()} />
      <Rounded size={[width - 40, 250, 10]} position={[0, floorY + 190, depth / 2 + 3]} radius={4} material={M.cabinet()} shadows={false} />
      <Part size={[180, 12, 14]} position={[0, floorY + 285, depth / 2 + 14]} material={M.aluminium()} />
      <instancedMesh ref={fronts} args={[undefined, undefined, slots.length]} material={M.drawer()} raycast={none} castShadow={false}>
        <boxGeometry args={[cell.w - 10, cell.h - 10, 12]} />
      </instancedMesh>
      <instancedMesh ref={handles} args={[undefined, undefined, slots.length]} material={M.darkPlastic()} raycast={none}>
        <boxGeometry args={[cell.w * 0.42, 9, 14]} />
      </instancedMesh>
      {/* Label strips across the drawers' tops: one plane, one texture. */}
      <mesh position={[0, top - gridH / 2, depth / 2 + 12.4]} raycast={none}>
        <planeGeometry args={[cell.w * cols, gridH]} />
        <meshStandardMaterial map={labels} transparent alphaTest={0.5} roughness={0.8} {...DECAL} />
      </mesh>
      <SoftShadow position={[0, floorY + 0.5, 0]} size={[width + 160, depth + 160]} box opacity={0.45} />
    </group>
  );
}

/** A framed picture (poster or blueprint) on a wall: thin frame, the picture, a shadow behind. */
export function Framed({ tex, texKey, size, position, rotation = [0, 0, 0], frame = "#2f3634" }: { tex: Texture; texKey: string; size: [number, number]; position: V3; rotation?: V3; frame?: string }) {
  const [w, h] = size;
  const frameMat = mat(`frame-${frame}`, () => new MeshStandardMaterial({ color: frame, roughness: 0.5, metalness: 0.2 }));
  return (
    <group position={position} rotation={rotation}>
      <SoftShadow position={[0, -14, 0.5]} size={[w + 80, h + 80]} rotation={[0, 0, 0]} box opacity={0.22} />
      <Rounded size={[w + 24, h + 24, 14]} position={[0, 0, 7]} radius={3} material={frameMat} shadows={false} />
      <mesh position={[0, 0, 14.6]} material={M.paper(tex, texKey)} raycast={none}>
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  );
}

/** The resistor colour code poster (used on a side wall). */
export const colourPoster = () => colourCodePosterTexture();

/** A pegboard of tools: board with holes, a wooden frame, and the tools hanging on hooks. */
export function ToolBoard({ width, height, board }: { width: number; height: number; board: Texture }) {
  const q = useQualitySettings();
  const steel = M.aluminium();
  const dark = M.darkPlastic();
  const red = mat("tool-red", () => new MeshStandardMaterial({ color: "#c8372d", roughness: 0.45 }));
  const yellow = mat("tool-yellow", () => new MeshStandardMaterial({ color: "#e8b923", roughness: 0.5 }));
  const blue = mat("tool-blue", () => new MeshStandardMaterial({ color: "#2f62c9", roughness: 0.45 }));
  const green = mat("tool-green", () => new MeshStandardMaterial({ color: LEARN.accent, roughness: 0.45 }));
  const boardMat = mat("pegboard", () => {
    const t = board.clone();
    t.needsUpdate = true;
    t.repeat.set(width / 200, height / 200);
    return new MeshStandardMaterial({ map: t, roughness: 0.8, ...DECAL });
  });
  const hook = (x: number, y: number) => (
    <mesh key={`h${x},${y}`} position={[x, y, 22]} rotation={[Math.PI / 2, 0, 0]} material={steel} raycast={none}>
      <cylinderGeometry args={[2, 2, 34, 8]} />
    </mesh>
  );
  return (
    <group>
      <SoftShadow position={[0, -16, 0.5]} size={[width + 90, height + 90]} rotation={[0, 0, 0]} box opacity={0.25} />
      <Rounded size={[width + 30, height + 30, 18]} position={[0, 0, 9]} radius={4} material={M.wood()} shadows={false} />
      <mesh position={[0, 0, 18.6]} material={boardMat} raycast={none}>
        <planeGeometry args={[width, height]} />
      </mesh>
      {/* Small props: left out on Low quality (20.2d). */}
      {q.smallProps && (
        <>
      {/* Two screwdrivers: handle + shaft, hanging point down. */}
      {[
        [-width / 2 + 90, red],
        [-width / 2 + 150, blue],
      ].map(([x, m], i) => (
        <group key={i} position={[x as number, height / 2 - 150, 34]}>
          {hook(0, 70)}
          <mesh position={[0, 30, 0]} material={m as MeshStandardMaterial} raycast={none}>
            <cylinderGeometry args={[13, 15, 100, 12]} />
          </mesh>
          <mesh position={[0, -60, 0]} material={steel} raycast={none}>
            <cylinderGeometry args={[3.5, 3.5, 90, 8]} />
          </mesh>
        </group>
      ))}
      {/* Pliers: two handles and the jaws, slightly open. */}
      <group position={[-width / 2 + 260, height / 2 - 170, 32]}>
        {hook(0, 80)}
        {[-1, 1].map((s) => (
          <group key={s} rotation={[0, 0, s * 0.12]}>
            <mesh position={[s * 12, -10, 0]} material={yellow} raycast={none}>
              <boxGeometry args={[14, 120, 12]} />
            </mesh>
            <mesh position={[s * 6, 68, 0]} material={steel} raycast={none}>
              <boxGeometry args={[9, 50, 9]} />
            </mesh>
          </group>
        ))}
      </group>
      {/* Multimeter: a rounded yellow case, a screen and a dial. */}
      <group position={[width / 2 - 140, height / 2 - 200, 40]}>
        {hook(0, 120)}
        <Rounded size={[150, 250, 50]} position={[0, 0, 0]} radius={14} material={yellow} shadows={false} />
        <mesh position={[0, 60, 25.5]} raycast={none}>
          <planeGeometry args={[110, 60]} />
          <meshStandardMaterial color="#9fb19a" emissive="#9fb19a" emissiveIntensity={0.15} roughness={0.3} {...DECAL} />
        </mesh>
        <mesh position={[0, -35, 27]} rotation={[Math.PI / 2, 0, 0]} material={dark} raycast={none}>
          <cylinderGeometry args={[34, 34, 8, 24]} />
        </mesh>
        <mesh position={[0, -35, 32]} material={steel} raycast={none}>
          <boxGeometry args={[6, 44, 4]} />
        </mesh>
      </group>
      {/* Wire spools on a rod: red, black, green. */}
      <group position={[0, -height / 2 + 150, 60]}>
        <mesh rotation={[0, 0, Math.PI / 2]} material={steel} raycast={none}>
          <cylinderGeometry args={[5, 5, width - 300, 8]} />
        </mesh>
        {[
          [-120, red],
          [0, dark],
          [120, green],
        ].map(([x, m], i) => (
          <group key={i} position={[x as number, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <mesh material={m as MeshStandardMaterial} raycast={none}>
              <cylinderGeometry args={[42, 42, 50, 24]} />
            </mesh>
            <mesh material={M.wood()} raycast={none}>
              <cylinderGeometry args={[52, 52, 58, 24, 1, true]} />
            </mesh>
          </group>
        ))}
      </group>
        </>
      )}
    </group>
  );
}

/** A wall shelf on brackets, with storage boxes and a small spool. `at`: centre of its top. */
export function WallShelf({ width }: { width: number }) {
  const q = useQualitySettings();
  const boxMat = mat("storage-box", () => new MeshStandardMaterial({ color: LEARN.accent, roughness: 0.5 }));
  const boxMat2 = mat("storage-box-2", () => new MeshStandardMaterial({ color: "#d9d4c7", roughness: 0.55 }));
  return (
    <group>
      <SoftShadow position={[0, -40, 0.5]} size={[width + 60, 120]} rotation={[0, 0, 0]} box opacity={0.25} />
      <Rounded size={[width, 24, 220]} position={[0, -12, 110]} radius={4} material={M.shelf()} />
      {[-1, 1].map((s) => (
        <Part key={s} size={[18, 120, 150]} position={[s * (width / 2 - 70), -84, 76]} material={M.learnMetal()} />
      ))}
      {q.smallProps &&
        [
        [-width / 2 + 120, 180, boxMat],
        [-width / 2 + 330, 140, boxMat2],
        [-width / 2 + 520, 180, boxMat],
      ].map(([x, h, m], i) => (
        <Rounded key={i} size={[180, h as number, 170]} position={[x as number, (h as number) / 2, 110]} radius={8} material={m as MeshStandardMaterial} />
      ))}
    </group>
  );
}

/** A window with a frame, mullions and a glass pane that glows with the daylight (or the evening). */
export function RoomWindow({ width, height, rig }: { width: number; height: number; rig: LightRig }) {
  const frame = mat("window-frame", () => new MeshStandardMaterial({ color: ROOM_COLORS.windowFrame, roughness: 0.5 }));
  return (
    <group>
      <mesh position={[0, 0, 1]} raycast={none}>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial color={rig.window.glass} emissive={rig.window.glass} emissiveIntensity={rig.window.glow} roughness={0.1} {...DECAL} />
      </mesh>
      {/* Outer frame, a mullion and a transom. */}
      <Part size={[width + 60, 40, 60]} position={[0, height / 2 + 20, 20]} material={frame} />
      <Part size={[width + 60, 40, 60]} position={[0, -height / 2 - 20, 20]} material={frame} />
      <Part size={[40, height, 60]} position={[-width / 2 - 20, 0, 20]} material={frame} />
      <Part size={[40, height, 60]} position={[width / 2 + 20, 0, 20]} material={frame} />
      <Part size={[30, height, 40]} position={[0, 0, 14]} material={frame} />
      <Part size={[width, 30, 40]} position={[0, height * 0.18, 14]} material={frame} />
      {/* Sill. */}
      <Rounded size={[width + 140, 26, 150]} position={[0, -height / 2 - 52, 70]} radius={5} material={frame} />
    </group>
  );
}

/** A ceiling light panel: aluminium frame and a glowing diffuser, motivating a table's key light. */
export function CeilingPanel({ size, rig }: { size: [number, number]; rig: LightRig }) {
  const [w, d] = size;
  return (
    <group>
      <Rounded size={[w + 40, 30, d + 40]} position={[0, -15, 0]} radius={6} material={M.aluminium()} shadows={false} />
      <mesh position={[0, -30.6, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={none}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color="#ffffff" emissive="#fff7ec" emissiveIntensity={rig.ceilingGlow} toneMapped={false} {...DECAL} />
      </mesh>
    </group>
  );
}
