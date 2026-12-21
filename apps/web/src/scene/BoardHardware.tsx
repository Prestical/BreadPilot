// The Pico 2 W's static detail in local board millimetres, y=0 on the solder mask. (The Arduino Uno R3
// keeps its own model in UnoBoard.tsx.)
// Batch by finish so adding leads and passives doesn't add a draw call per pin.
import { useEffect, useMemo } from "react";
import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Path, Shape } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { PICO, PITCH } from "./coords";

const tin = "#d7dce1",
  gold = "#e4bb57",
  black = "#21232a",
  dark = "#090d13";
type Point = [number, number];
export const picoHoles: Point[] = [-1, 1].flatMap((x) => [-1, 1].map((z): Point => [x * 5.7, z * 23.5]));

export function bore(s: Shape, x: number, y: number, r: number) {
  const hole = new Path();
  hole.absarc(x, y, r, 0, Math.PI * 2, true);
  s.holes.push(hole);
}

export function picoSubstrate() {
  const w = PICO.width / 2,
    h = PICO.length / 2,
    s = new Shape();
  s.moveTo(-w + 0.7, -h);
  s.lineTo(w - 0.7, -h);
  s.quadraticCurveTo(w, -h, w, -h + 0.7);
  for (const side of [1, -1]) {
    for (let i = 0; i < 20; i++) {
      const z = (i - 9.5) * PITCH * side;
      s.lineTo(side * w, z - side * 0.42);
      s.absarc(side * w, z, 0.42, (-side * Math.PI) / 2, (side * Math.PI) / 2, true);
    }
    s.lineTo(side * w, side * (h - 0.7));
    s.quadraticCurveTo(side * w, side * h, side * (w - 0.7), side * h);
    if (side > 0) {
      s.lineTo(-w + 0.7, h);
      s.quadraticCurveTo(-w, h, -w, h - 0.7);
    }
  }
  // Approximate the two slots beside the antenna in the Pico 2 W mechanical drawing.
  for (const side of [-1, 1]) {
    const slot = new Path();
    slot.moveTo(side * 0.62, -18.6);
    for (const [x, z] of [
      [3.8, 18.6],
      [3.8, 20.6],
      [2.9, 20.6],
      [2.9, 19.54],
      [0.62, 19.54],
    ] as const)
      slot.lineTo(side * x, -z);
    slot.closePath();
    s.holes.push(slot);
  }
  for (const [x, z] of picoHoles) bore(s, x, -z, 1.05);
  return new ExtrudeGeometry(s, { depth: PICO.pcbThickness, bevelEnabled: false, curveSegments: 6 })
    .rotateX(-Math.PI / 2)
    .translate(0, -PICO.pcbThickness / 2, 0);
}

export function hardware() {
  const bins: BufferGeometry[][] = [[], [], []];
  function put(g: BufferGeometry, color: string, x: number, y: number, z: number, finish = color === tin || color === gold ? 1 : 0) {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.translate(x, y, z);
    const c = new Color(color),
      count = geo.getAttribute("position").count;
    const rgb = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(rgb, i * 3);
    geo.setAttribute("color", new BufferAttribute(rgb, 3));
    bins[finish]!.push(geo);
  }
  function box(x: number, z: number, y: number, w: number, d: number, h: number, c: string, r = 0) {
    put(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new BoxGeometry(w, h, d), c, x, y, z);
  }
  function disc(x: number, z: number, y: number, r: number, h: number, c: string) {
    put(new CylinderGeometry(r, r, h, 28), c, x, y, z);
  }
  function eyelet(x: number, z: number, r: number, outer: number, depth: number) {
    const s = new Shape();
    s.absarc(0, 0, outer, 0, Math.PI * 2, false);
    bore(s, 0, 0, r);
    put(new ExtrudeGeometry(s, { depth: depth + 0.06, bevelEnabled: false }).rotateX(-Math.PI / 2), gold, x, -depth - 0.03, z);
  }
  function smd(x: number, z: number, c: string) {
    box(x, z, 0.32, 1.35, 0.88, 0.56, c);
    for (const side of [-1, 1]) box(x + side * 0.78, z, 0.31, 0.36, 0.91, 0.62, tin);
  }
  // Hollow connector with a chamfered mouth, internal tongue and contact fingers.
  function usb(x: number, z: number, w: number, h: number, d: number) {
    const t = 0.19,
      cut = 0.6;
    const s = new Shape();
    function profile(path: Path, inset: number) {
      const a = w / 2 - inset,
        b = h / 2 - inset;
      path.moveTo(-a, -b);
      path.lineTo(a, -b);
      path.lineTo(a, b - cut);
      path.lineTo(a - cut, b);
      path.lineTo(-a + cut, b);
      path.lineTo(-a, b - cut);
      path.closePath();
    }
    profile(s, 0);
    const voidPath = new Path();
    profile(voidPath, t);
    s.holes.push(voidPath);
    put(new ExtrudeGeometry(s, { depth: d, bevelEnabled: false }), tin, x, h / 2, z - d / 2);
    box(x, z + d * 0.28, h * 0.43, w - 2 * t, d * 0.4, h * 0.83, dark);
    box(x, z - d * 0.13, h * 0.45, w * 0.56, d * 0.62, h * 0.31, black, 0.1);
    for (const side of [-1, 1]) box(x + side * w * 0.18, z - d * 0.03, h + 0.015, w * 0.12, d * 0.18, 0.04, black);
    for (let n = -2; n <= 2; n++) {
      box(x + n * 0.65, z - 0.8, 1.6, 0.3, 3.25, 0.09, gold);
      box(x + n * 0.65, z + 3.13, 0.14, 0.32, 0.8, 0.25, tin);
    }
  }
  {
    for (const [x, z] of picoHoles) eyelet(x, z, 1.05, 1.7, PICO.pcbThickness);
    usb(0, -23.3, 7.55, 2.6, 5.6);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 20; i++) {
        const z = (i - 9.5) * PITCH;
        // Half-plated edge and solder meniscus.
        put(new CylinderGeometry(0.412, 0.412, 1.03, 12, 1, true, 0, Math.PI).scale(-side, 1, 1), gold, side * 10.5, -0.5, z, 2);
        box(side * 9.65, z, 0.023, 0.87, 1.28, 0.046, gold);
        put(new CylinderGeometry(0.35, 0.75, 0.34, 12), tin, side * 8.89, 0.24, z);
        box(side * 8.89, z, 0.46, 0.5, 0.5, 0.4, tin);
      }
      for (let n = 0; n < 15; n++) {
        const v = (n - 7) * 0.4;
        box(side * 3.6, v - 3.1, 0.1, 0.36, 0.22, 0.18, tin);
        box(v, side * 3.6 - 3.1, 0.1, 0.22, 0.36, 0.18, tin);
      }
      for (const dz of [-1.35, 1.35]) box(-3.6 + side * 1.94, -11.5 + dz, 0.25, 0.62, 0.8, 0.5, tin);
      for (let j = 0; j < 4; j++) smd(side * 5.65, -4.5 + j * 1.3, j === 2 ? black : "#bb915f");
      for (let j = 0; j < 4; j++) box(side * 5.46, 8 + j * 2.2, 0.48, 0.32, 1.2, 0.92, tin);
    }
    disc(-2.83, -5.9, 0.91, 0.23, 0.04, "#74777d");
    box(0, 3.55, 2.2, 4.7, 1.94, 0.08, "#69655d");
    for (let j = -1; j <= 1; j++) box(j, 3.55, 2.36, 0.3, 1.34, 0.26, gold);
    box(0, 11.55, 0.76, 11, 10, 1.52, tin, 0.36);
    box(0, 11.55, 1.51, 9.9, 8.9, 0.18, "#c5cacf", 0.08);
    for (const x of [-4.25, 4.25]) for (const z of [7.75, 15.35]) disc(x, z, 1.61, 0.23, 0.045, "#737980");
    box(-5.2, 4.12, 0.54, 2.5, 3.3, 0.86, tin, 0.25);
    box(-3.6, -11.5, 1.17, 3.6, 4.2, 0.18, tin, 0.08);
    for (const x of [-1.2, 1.2]) for (const z of [-1.55, 1.55]) disc(x - 3.6, z - 11.5, 1.27, 0.21, 0.12, black);
    for (let j = 0; j < 4; j++) smd(-4.3 + j * 2.7, -17.6, j === 1 ? black : "#c59b6f");
    for (const x of [-2.54, 0, 2.54]) disc(x, 3.55, -1.02, 0.78, 0.07, gold);
    for (const x of [-2.2, 2.2]) for (const z of [-22, -19]) disc(x, z, -1.02, 0.66, 0.07, gold);
    for (const x of [-6.35, 6.35]) for (let j = 0; j < 5; j++) box(x, 7.3 + j * 2, 0.21, 0.68, 1.19, 0.4, j % 2 ? black : tin);
    box(0, -14.3, 0.48, 2.15, 3.1, 0.95, black, 0.13);
  }
  return bins.filter((bin) => bin.length).map((bin) => mergeGeometries(bin));
}

export function BoardHardware({ opacity }: { opacity: number }) {
  const meshes = useMemo(() => hardware(), []);
  useEffect(() => () => meshes.forEach((g) => g.dispose()), [meshes]);
  return (
    <group position={[0, PICO.pcbY + PICO.pcbThickness / 2, PICO.centerZ]}>
      {meshes.map((g, i) => (
        <mesh key={i} geometry={g} raycast={() => null} castShadow={opacity === 1} receiveShadow>
          <meshStandardMaterial
            vertexColors
            metalness={i ? 0.75 : 0}
            roughness={i ? 0.32 : 0.56}
            transparent={opacity < 1}
            opacity={opacity}
            side={i === 2 ? 2 : 0}
          />
        </mesh>
      ))}
    </group>
  );
}
