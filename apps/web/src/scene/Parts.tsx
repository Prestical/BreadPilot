import { detailedCylinder } from "./detail";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { AdditiveBlending, CanvasTexture, NormalBlending, CurvePath, DataTexture, LatheGeometry, LineCurve3, NearestFilter, QuadraticBezierCurve3, RGBAFormat, SRGBColorSpace, TubeGeometry, Vector2, Vector3, type Curve, type MeshStandardMaterial, type Texture } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { ResolvedPart, ViewSpec } from "@breadpilot/circuit-core";
import { labelTexture } from "./labels";
import { SCREEN_H, SCREEN_W, screenRgba } from "./live";
import { useKeepAnimating } from "./animate";
import { Rod } from "./Rod";
import type { Vec3 } from "./coords";
import { partShapes, viewShapes, type Geometry, type ItemState, type Material, type ShapeNode } from "./shapes";

export type { ItemState } from "./shapes";

export interface PartViewProps {
  part: ResolvedPart;
  state: ItemState;
  /** An LED's glow: true, or its simulated brightness 0-1 while a program runs (20.6a). */
  lit?: boolean | number;
  /** A display's live picture: 128 × 64, one byte per pixel (1 = on), while a program runs (20.6a). */
  pixels?: Uint8Array;
  /** A look to draw instead of the part pack's own (for models whose pack isn't written yet). */
  view?: ViewSpec;
  onHover(ref: string | null, e?: ThreeEvent<PointerEvent>): void;
  /** A click on the part (the learning table explains it, 20.4e). */
  onClick?(ref: string): void;
}

/** Pulses the current item so beginners can spot it. */
function usePulse(state: ItemState) {
  const ref = useRef<MeshStandardMaterial>(null);
  // Drawing on demand (20.2b): while it pulses, it asks for frames.
  useKeepAnimating(state === "current");
  useFrame(({ clock }) => {
    if (ref.current) ref.current.emissiveIntensity = state === "current" ? 0.35 + 0.35 * Math.sin(clock.elapsedTime * 4) : 0;
  });
  return ref;
}

function hoverProps(ref: string, onHover: PartViewProps["onHover"], onClick?: PartViewProps["onClick"]) {
  return {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(ref, e);
    },
    onPointerOut: () => onHover(null),
    ...(onClick
      ? {
          onClick: (e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            onClick(ref);
          },
        }
      : {}),
  };
}

/** Leaves out unset props, so three.js keeps its own defaults (as when the prop isn't written). */
const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Renders a part from its shape data (scene/shapes.ts). */
export function PartView({ part, state, lit = false, pixels, view, onHover, onClick }: PartViewProps) {
  const tree = useMemo(() => (view ? viewShapes(view, part, state, lit) : partShapes(part, state, lit)), [part, state, lit, view]);
  const hover = useMemo(() => hoverProps(part.ref, onHover, onClick), [part.ref, onHover, onClick]);
  const screen = useScreenTexture(pixels);
  return <ShapeTree tree={tree} state={state} hover={hover} {...(screen ? { screen } : {})} />;
}

let glowTex: CanvasTexture | null = null;
/** A soft round spot (white, fading out), tinted by each LED's colour. Made once, shared. */
export function glowTexture(): CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.6, "rgba(255,255,255,0.12)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new CanvasTexture(c);
  return glowTex;
}

let blankTex: DataTexture | null = null;
/** A switched-off display: one dark pixel, shared by every screen at rest. */
function blankScreen(): DataTexture {
  if (blankTex) return blankTex;
  blankTex = new DataTexture(new Uint8Array([6, 8, 14, 255]), 1, 1, RGBAFormat);
  blankTex.colorSpace = SRGBColorSpace;
  blankTex.needsUpdate = true;
  return blankTex;
}

/**
 * One texture per display for as long as it shows a live picture, updated in place on every new
 * picture (no new texture or material per frame); freed when the run stops.
 */
function useScreenTexture(pixels: Uint8Array | undefined): Texture | null {
  const invalidate = useThree((s) => s.invalidate);
  const live = !!pixels;
  const texture = useMemo(() => {
    if (!live) return null;
    const t = new DataTexture(new Uint8Array(SCREEN_W * SCREEN_H * 4), SCREEN_W, SCREEN_H, RGBAFormat);
    t.magFilter = NearestFilter;
    t.minFilter = NearestFilter;
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [live]);
  useEffect(() => () => texture?.dispose(), [texture]);
  useEffect(() => {
    if (!texture || !pixels) return;
    screenRgba(pixels, texture.image.data as unknown as Uint8Array);
    texture.needsUpdate = true;
    invalidate();
  }, [texture, pixels, invalidate]);
  return texture;
}

/** Turns shape data into meshes; groups marked `hover` get the `hover` handlers. */
export function ShapeTree({ tree, state, hover, screen }: { tree: ShapeNode; state: ItemState; hover?: ReturnType<typeof hoverProps>; screen?: Texture }) {
  const pulse = usePulse(state);
  // Parts not placed yet (ghosts) cast no shadow and take no pointer (the hole under one is clicked, 20.6c).
  const solid = state !== "ghost";
  const render = (n: ShapeNode, key: number): React.ReactNode => {
    switch (n.node) {
      case "rod":
        return <Rod key={key} from={n.from} to={n.to} opacity={n.opacity} />;
      case "lead":
        return <Lead key={key} points={n.points} radius={n.radius} bend={n.bend} opacity={n.opacity} color={n.color} />;
      case "light":
        return <pointLight key={key} color={n.color} intensity={n.intensity} distance={n.distance} />;
      case "glow": {
        const s = n.size * (0.65 + 0.35 * n.level);
        return (
          <sprite key={key} position={n.position ?? [0, 0, 0]} scale={[s, s, 1]} visible={n.level > 0} raycast={() => null}>
            <spriteMaterial map={glowTexture()} color={n.color} opacity={n.tint ? Math.min(0.85, 0.45 + 0.5 * n.level) : Math.min(1, 0.6 + 0.9 * n.level)} transparent depthWrite={false} blending={n.tint ? NormalBlending : AdditiveBlending} toneMapped={false} />
          </sprite>
        );
      }
      case "group":
        return (
          <group key={key} {...defined({ position: n.position, rotation: n.rotation })} {...(n.hover && hover ? hover : {})}>
            {n.children.map(render)}
          </group>
        );
      case "mesh":
        return (
          <mesh key={key} castShadow={solid && n.geometry.type !== "plane"} receiveShadow {...defined({ position: n.position, rotation: n.rotation })} {...(n.noRaycast || !solid ? { raycast: () => null } : {})}>
            <GeometryView g={n.geometry} />
            {/* A display: its live picture while a program runs, else dark (switched off). Both use a
                map with no tone mapping: the same shader, so a run starting compiles nothing. */}
            {n.screen ? <meshBasicMaterial map={screen ?? blankScreen()} toneMapped={false} transparent={n.material.transparent} opacity={n.material.opacity ?? 1} /> : <MaterialView m={n.material} pulse={n.pulse ? pulse : undefined} />}
          </mesh>
        );
    }
  };
  return <>{render(tree, 0)}</>;
}

function GeometryView({ g }: { g: Geometry }) {
  switch (g.type) {
    case "box":
      return <boxGeometry args={g.args} />;
    case "roundedBox":
      return <RoundedBox args={g.args} />;
    case "lathe":
      return <Lathe points={g.points} segments={g.args[0]} />;
    case "cylinder":
      if (g.detail) return <DetailedCylinder args={g.args} detail={g.detail} />;
      return g.arc ? <cylinderGeometry args={[...g.args, 1, false, g.arc[0], g.arc[1]]} /> : <cylinderGeometry args={g.args} />;
    case "sphere":
      return <sphereGeometry args={g.args} />;
    case "capsule":
      return <capsuleGeometry args={g.args} />;
    case "plane":
      return <planeGeometry args={g.args} />;
  }
}

function MaterialView({ m, pulse }: { m: Material; pulse?: React.Ref<MeshStandardMaterial> }) {
  const map = m.map ? labelTexture(m.map.text, m.map.bg, m.map.fg, m.map.width, m.map.height) : undefined;
  if (m.kind === "basic") return <meshBasicMaterial map={map} transparent={m.transparent} opacity={m.opacity} />;
  const { kind: _, map: __, ...props } = m;
  return <meshStandardMaterial ref={pulse} {...defined(props)} />;
}

function DetailedCylinder({ args: [a, b, h, sides], detail }: { args: [number, number, number, number]; detail: "flat" | "splines" }) {
  const geometry = useMemo(() => detailedCylinder(a, b, h, sides, detail), [a, b, h, sides, detail]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <primitive object={geometry} attach="geometry" />;
}

function RoundedBox({ args: [w, h, d, r] }: { args: [number, number, number, number] }) {
  const geometry = useMemo(() => new RoundedBoxGeometry(w, h, d, 3, r), [w, h, d, r]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <primitive object={geometry} attach="geometry" />;
}

/** A profile spun around the y axis. Built once per profile, not on every render. */
function Lathe({ points, segments }: { points: [number, number][]; segments: number }) {
  const key = points.flat().join(",");
  const geometry = useMemo(() => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), segments), [key, segments]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <primitive object={geometry} attach="geometry" />;
}

/** The path of a bent lead: straight runs joined by small rounded corners. */
export function leadPath(points: Vec3[], bend: number): Curve<Vector3> {
  const pts = points.map((p) => new Vector3(...p));
  const path = new CurvePath<Vector3>();
  let from = pts[0]!;
  for (let i = 1; i < pts.length; i++) {
    const corner = pts[i]!;
    const next = pts[i + 1];
    if (!next) {
      path.add(new LineCurve3(from, corner));
      break;
    }
    // The corner never takes more than half of either run.
    const r = Math.min(bend, from.distanceTo(corner) / 2, corner.distanceTo(next) / 2);
    const before = corner.clone().add(from.clone().sub(corner).setLength(r));
    const after = corner.clone().add(next.clone().sub(corner).setLength(r));
    path.add(new LineCurve3(from, before));
    path.add(new QuadraticBezierCurve3(before, corner, after));
    from = after;
  }
  return path;
}

/** A bent metal lead (a resistor's wire, a button's leg). */
function Lead({ points, radius, bend, opacity, color }: { points: Vec3[]; radius: number; bend: number; opacity: number; color?: string }) {
  const key = points.flat().join(",");
  const geometry = useMemo(() => new TubeGeometry(leadPath(points, bend), points.length * 10, radius, 8, false), [key, radius, bend]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow={opacity >= 1} raycast={() => null}>
      {color ? <meshStandardMaterial color={color} roughness={0.55} transparent={opacity < 1} opacity={opacity} /> : <meshStandardMaterial color="#b8bcc4" metalness={0.7} roughness={0.35} transparent={opacity < 1} opacity={opacity} />}
    </mesh>
  );
}
