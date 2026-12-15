import { useEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { CatmullRomCurve3, TubeGeometry, Vector3, type MeshStandardMaterial } from "three";
import type { Vec3 } from "./coords";
import { useKeepAnimating } from "./animate";
import { TUBE_R } from "./wires";

export type JumperState = "done" | "current" | "ghost" | "blocked" | "ok";

const COLOR_HEX: Record<string, string> = {
  black: "#1f2125", red: "#e0312f", yellow: "#f5c518", green: "#22a94f", blue: "#2563eb",
  orange: "#f2801c", white: "#eef0f3", purple: "#8b45d6",
};

export function wireHex(color: string): string {
  return COLOR_HEX[color] ?? color;
}

/** Where the wire leaves its plug, above the board (mm). */
export const PLUG_TOP = 7;

/**
 * A jumper wire arcing between two holes. Each end is a real jumper's plug: the metal pin in the
 * hole, the black moulded grip and the short sleeve where the wire comes out. `lift`: arc height
 * (wireLifts); the whole arc starts at the top of the plugs.
 */
/**
 * `onClick`: the wire itself can be clicked (the learning table explains it, 20.4e); otherwise clicks pass through to the holes.
 * `path` (M22, boards beside the breadboard): the routed wire's control points (wires.ts wirePath), drawn as the same smooth
 * curve wireReport measures; without it the wire is the arc above.
 */
export function Jumper({ from, to, color, state, lift: given, path, onClick }: { from: Vec3; to: Vec3; color: string; state: JumperState; lift?: number; path?: Vec3[]; onClick?: () => void }) {
  const geometry = useMemo(() => {
    if (path) return new TubeGeometry(new CatmullRomCurve3(path.map((p) => new Vector3(...p)), false, "centripetal"), 96, TUBE_R, 10, false);
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const dist = a.distanceTo(b);
    const lift = given ?? 5 + Math.min(18, dist * 0.18);
    // The same arc as before the plugs were modelled, moved up by the plug's height, so wires that
    // cross keep the clearances wireLifts gave them.
    const up = PLUG_TOP - 4;
    const curve = new CatmullRomCurve3([
      a.clone().setY(PLUG_TOP - 0.6),
      a.clone().setY(lift * 0.8 + up),
      a.clone().lerp(b, 0.5).setY(lift + up),
      b.clone().setY(lift * 0.8 + up),
      b.clone().setY(PLUG_TOP - 0.6),
    ]);
    return new TubeGeometry(curve, 56, 0.55, 10, false);
    // Keyed by coordinates, not array identity: the scene model is rebuilt on every state change.
  }, [from.join(","), to.join(","), given, path?.map((p) => p.join(",")).join(";")]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const material = useRef<MeshStandardMaterial>(null);
  // Drawing on demand (20.2b): while it pulses, it asks for frames.
  useKeepAnimating(state === "current" || state === "blocked");
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.emissiveIntensity = state === "current" || state === "blocked" ? 0.4 + 0.4 * Math.sin(clock.elapsedTime * 5) : state === "ok" ? 0.5 : 0;
  });

  const hex = state === "blocked" ? "#ef4444" : wireHex(color);
  const opacity = state === "ghost" ? 0.22 : 1;
  const emissive = state === "blocked" ? "#ef4444" : state === "ok" ? "#22c55e" : hex;
  const solid = opacity >= 1;
  const plastic = <meshStandardMaterial color="#25272b" roughness={0.5} transparent={!solid} opacity={opacity} />;

  return (
    <group>
      <mesh
        geometry={geometry}
        castShadow={solid}
        {...(onClick
          ? {
              onClick: (e: ThreeEvent<MouseEvent>) => {
                e.stopPropagation();
                onClick();
              },
            }
          : { raycast: () => null })}
      >
        <meshStandardMaterial ref={material} color={hex} emissive={emissive} roughness={0.45} transparent={!solid} opacity={opacity} />
      </mesh>
      {[from, to].map((p, i) => (
        // A plug stands where its end is: a breadboard hole (y 0) or a header socket's opening (the Uno).
        <group key={i} position={[p[0], p[1], p[2]]}>
          {/* grip */}
          <mesh position={[0, 3.2, 0]} raycast={() => null} castShadow={solid}>
            <cylinderGeometry args={[1.05, 0.95, 4.6, 14]} />
            {plastic}
          </mesh>
          {/* sleeve narrowing to the wire */}
          <mesh position={[0, 6.2, 0]} raycast={() => null} castShadow={solid}>
            <cylinderGeometry args={[0.62, 1.05, 1.4, 14]} />
            {plastic}
          </mesh>
          {/* metal pin going into the hole */}
          <mesh position={[0, 0.5, 0]} raycast={() => null}>
            <cylinderGeometry args={[0.3, 0.3, 1.2, 8]} />
            <meshStandardMaterial color="#c0c4ca" metalness={0.8} roughness={0.35} transparent={!solid} opacity={opacity} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
