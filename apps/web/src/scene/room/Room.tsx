// M20 20.1.1: the room: floor, walls, ceiling, the window and the two working corners. Coded shapes
// in the parts' style (docs/3d-models.md), no model or image files. Colours from the art direction
// (palette.ts), the same in both themes; the theme changes the light (LightRig). Scenery: nothing
// here catches the pointer.
//
// Layout (user's sketch, 28/11/2026): the AI build workstation at one end; across the room the
// whiteboard on the far wall with the learning & playground table in front of it, the component
// drawers on its left and the blueprints & tools board on its right; the window on a side wall.
import { useMemo } from "react";
import { MeshStandardMaterial, type Texture } from "three";
import { BUILD, LEARN, ROOM_COLORS, type LightRig } from "./palette";
import { AREAS, LEARN_CORNER, ROOM, WHITEBOARD, WHITEBOARD_DEPTH } from "./layout";
import { CeilingPanel, DECAL, DrawerCabinet, Framed, M, mat, none, Part, RoomWindow, Rounded, SoftShadow, ToolBoard, WallShelf } from "./Furniture";
import { breadboardBlueprintTexture, colourCodePosterTexture, floorTexture, ledSchematicTexture, ohmPosterTexture, pegboardTexture, plasterTexture } from "./roomTextures";
import { DESK } from "../Studio";
import { useQualitySettings } from "../quality";

type V3 = [number, number, number];

/** Floor, ceiling, walls with skirting and a cornice, the window and the ceiling panels. */
export function Room({ rig }: { rig: LightRig }) {
  const { minX, maxX, minZ, maxZ, floorY, ceilingY } = ROOM;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const h = ceilingY - floorY;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const cy = (floorY + ceilingY) / 2;
  const t = 20;
  const sk = 100;
  const floor = useMemo(() => {
    const tex = floorTexture().clone();
    tex.needsUpdate = true;
    tex.repeat.set(w / 1000, d / 1000);
    return tex;
  }, [w, d]);
  const plaster = useMemo(() => {
    const tex = plasterTexture().clone();
    tex.needsUpdate = true;
    tex.repeat.set(6, 4);
    return tex;
  }, []);
  const trim = mat("skirting", () => new MeshStandardMaterial({ color: ROOM_COLORS.skirting, roughness: 0.6 }));
  // Walls get a little of their own colour on top of the light (rig.surfaceGlow): faces turned
  // away from the table lights would otherwise look grey.
  const wall = (size: V3, position: V3) => (
    <mesh position={position} raycast={none} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial map={plaster} roughness={0.95} emissive={LEARN.walls} emissiveIntensity={rig.surfaceGlow} />
    </mesh>
  );
  return (
    <group>
      <mesh position={[cx, floorY - t / 2, cz]} raycast={none} receiveShadow>
        <boxGeometry args={[w, t, d]} />
        <meshStandardMaterial map={floor} roughness={0.62} />
      </mesh>
      <mesh position={[cx, ceilingY + t / 2, cz]} raycast={none}>
        <boxGeometry args={[w, t, d]} />
        <meshStandardMaterial color={ROOM_COLORS.ceiling} roughness={0.95} emissive={ROOM_COLORS.ceiling} emissiveIntensity={rig.surfaceGlow * 1.5} />
      </mesh>
      {wall([w, h, t], [cx, cy, minZ - t / 2])}
      {wall([w, h, t], [cx, cy, maxZ + t / 2])}
      {wall([t, h, d], [minX - t / 2, cy, cz])}
      {wall([t, h, d], [maxX + t / 2, cy, cz])}
      {/* Skirting and a cornice along every wall. */}
      {[
        [[w, sk, 14], [cx, floorY + sk / 2, minZ + 7]],
        [[w, sk, 14], [cx, floorY + sk / 2, maxZ - 7]],
        [[14, sk, d], [minX + 7, floorY + sk / 2, cz]],
        [[14, sk, d], [maxX - 7, floorY + sk / 2, cz]],
        [[w, 50, 30], [cx, ceilingY - 25, minZ + 15]],
        [[w, 50, 30], [cx, ceilingY - 25, maxZ - 15]],
        [[30, 50, d], [minX + 15, ceilingY - 25, cz]],
        [[30, 50, d], [maxX - 15, ceilingY - 25, cz]],
      ].map(([size, pos], i) => (
        <Part key={i} size={size as V3} position={pos as V3} material={trim} />
      ))}
      {/* The window on the +x wall, between the two corners: the room's daylight. */}
      <group position={[maxX - 2, floorY + 1350, 1050]} rotation={[0, -Math.PI / 2, 0]}>
        <RoomWindow width={1300} height={1150} rig={rig} />
      </group>
      {/* A ceiling panel above each table: the key lights' visible source. */}
      <group position={[0, ceilingY, DESK.centerZ]}>
        <CeilingPanel size={[1000, 360]} rig={rig} />
      </group>
      <group position={[0, ceilingY, AREAS.learn.offset[2] - DESK.centerZ]}>
        <CeilingPanel size={[1000, 360]} rig={rig} />
      </group>
    </group>
  );
}

/**
 * The whiteboard on the far wall: a rounded aluminium frame on two brackets, the white surface
 * (the lesson painted on it, boardTexture.ts), a tray with markers and an eraser, and a soft shadow
 * on the wall behind it.
 */
export function Whiteboard({ texture, rig }: { texture?: Texture | null; rig: LightRig }) {
  const [x, y, z] = WHITEBOARD.center;
  const f = WHITEBOARD.frame;
  const fw = WHITEBOARD.width + f * 2;
  const fh = WHITEBOARD.height + f * 2;
  const front = z + WHITEBOARD_DEPTH / 2;
  // The board's white needs a little more lift than the walls to read as white.
  const glow = rig.surfaceGlow * 1.7;
  const q = useQualitySettings();
  const markers: [string, number][] = [
    ["#1f2a37", -120],
    ["#2f62c9", -70],
    ["#c8372d", -20],
    [LEARN.accent, 30],
  ];
  return (
    <group position={AREAS.board.offset} rotation={[0, AREAS.board.rotY, 0]}>
      <SoftShadow position={[x, y - 18, z - WHITEBOARD_DEPTH / 2 + 0.5]} size={[fw + 160, fh + 160]} rotation={[0, 0, 0]} box opacity={0.35} />
      <Rounded size={[fw, fh, WHITEBOARD_DEPTH]} position={[x, y, z]} radius={9} material={M.aluminium()} shadows={false} />
      <mesh position={[x, y, front + 0.5]} raycast={none}>
        <planeGeometry args={[WHITEBOARD.width, WHITEBOARD.height]} />
        {texture ? (
          <meshStandardMaterial key="painted" color="#ffffff" map={texture} roughness={0.45} metalness={0} emissive="#ffffff" emissiveMap={texture} emissiveIntensity={glow} {...DECAL} />
        ) : (
          <meshStandardMaterial key="plain" color={LEARN.board} roughness={0.45} emissive={LEARN.board} emissiveIntensity={glow} {...DECAL} />
        )}
      </mesh>
      {/* Brackets holding the board to the wall. */}
      {[-1, 1].map((s) => (
        <Part key={s} size={[60, 30, WHITEBOARD_DEPTH + 10]} position={[x + s * (fw / 2 - 140), y + fh / 2 + 6, z - 4]} material={M.learnMetal()} />
      ))}
      {/* Tray with markers and an eraser. */}
      <group position={[x, y - fh / 2 - 8, z + 34]}>
        <Rounded size={[fw * 0.55, 16, 70]} position={[0, 0, 0]} radius={4} material={M.aluminium()} shadows={false} />
        {/* Markers and eraser: small props, left out on Low quality (20.2d). */}
        {q.smallProps && markers.map(([c, mx]) => (
          <group key={mx} position={[mx, 17, 8]} rotation={[0, 0, Math.PI / 2]}>
            <mesh raycast={none} material={mat("marker-body", () => new MeshStandardMaterial({ color: "#eef0ef", roughness: 0.4 }))}>
              <cylinderGeometry args={[8, 8, 110, 14]} />
            </mesh>
            <mesh position={[0, 62, 0]} raycast={none} material={mat(`marker-${c}`, () => new MeshStandardMaterial({ color: c, roughness: 0.45 }))}>
              <cylinderGeometry args={[8.5, 8.5, 26, 14]} />
            </mesh>
          </group>
        ))}
        {q.smallProps && <group position={[150, 22, 6]}>
          <Rounded size={[120, 26, 50]} position={[0, 0, 0]} radius={5} material={M.darkPlastic()} shadows={false} />
          <Part size={[118, 8, 48]} position={[0, -15, 0]} material={mat("felt", () => new MeshStandardMaterial({ color: "#d9d2c3", roughness: 1 }))} />
        </group>}
      </group>
    </group>
  );
}

/** The learning corner around the whiteboard: drawers, the tools board, posters and a shelf. */
export function LearnCorner() {
  const { cabinet, pegboard } = LEARN_CORNER;
  const wallZ = -650;
  const floorY = ROOM.floorY;
  const ohm = ohmPosterTexture();
  const peg = pegboardTexture();
  return (
    <group position={AREAS.board.offset} rotation={[0, AREAS.board.rotY, 0]}>
      <group position={[cabinet.x, 0, wallZ + 12 + cabinet.depth / 2]}>
        <DrawerCabinet width={cabinet.width} depth={cabinet.depth} height={cabinet.height} floorY={floorY} />
      </group>
      <Framed tex={ohm} texKey="ohm" size={[340, 467]} position={[cabinet.x, floorY + cabinet.height + 380, wallZ]} />
      <group position={[pegboard.x, DESK.topY + pegboard.y, wallZ]}>
        <ToolBoard width={pegboard.width} height={pegboard.height} board={peg} />
      </group>
      <Framed tex={breadboardBlueprintTexture()} texKey="bb-blueprint" size={[560, 407]} position={[pegboard.x, DESK.topY + pegboard.y + pegboard.height / 2 + 330, wallZ]} frame="#1f2730" />
    </group>
  );
}

/** Side-wall pieces near the learning corner: the colour code poster, a blueprint, a shelf. */
export function SideWalls() {
  const { minX, floorY } = ROOM;
  return (
    <group>
      {/* The -x wall, facing into the room (+x), near the learning table. */}
      <group position={[minX, 0, 2250]} rotation={[0, Math.PI / 2, 0]}>
        <Framed tex={colourCodePosterTexture()} texKey="colours" size={[380, 522]} position={[-360, floorY + 1500, 0]} />
        <Framed tex={ledSchematicTexture()} texKey="led-blueprint" size={[560, 407]} position={[260, floorY + 1520, 0]} frame="#1f2730" />
        <group position={[0, floorY + 1050, 0]}>
          <WallShelf width={1100} />
        </group>
      </group>
    </group>
  );
}

/**
 * The build corner's wall: a graphite panel with a cyan light line and a blueprint, behind the AI
 * workstation (decoration only; it never lights the circuit).
 */
export function BuildCorner({ rig }: { rig: LightRig }) {
  const { minZ } = ROOM;
  const y = DESK.topY + 760;
  return (
    <group position={[0, 0, minZ]}>
      <Rounded size={[1700, 560, 30]} position={[0, y, 15]} radius={8} material={M.graphite()} shadows={false} />
      <mesh position={[0, y - 286, 32]} raycast={none}>
        <boxGeometry args={[1600, 5, 5]} />
        <meshStandardMaterial color={BUILD.cyan} emissive={BUILD.cyan} emissiveIntensity={rig.accentGlow} toneMapped={false} />
      </mesh>
      <Framed tex={ledSchematicTexture()} texKey="led-blueprint" size={[480, 349]} position={[-420, y + 10, 30]} frame="#11151c" />
      <Framed tex={breadboardBlueprintTexture()} texKey="bb-blueprint" size={[480, 349]} position={[420, y + 10, 30]} frame="#11151c" />
    </group>
  );
}
