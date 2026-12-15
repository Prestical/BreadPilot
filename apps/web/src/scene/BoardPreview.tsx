// M22 U9c: one microcontroller board on its own, in 3D, for the board pop-up (ui/BoardDialog.tsx): the same
// models as the learning table, seen from above at an angle. A still picture (the whole card is the button
// that picks the board, so a drag must not turn it); drawn once (frameloop "demand").
import { Canvas } from "@react-three/fiber";
import { ContactShadows } from "@react-three/drei";
import { UNO_R3 } from "@breadpilot/circuit-core";
import { colX, PICO, type Vec3 } from "./coords";
import { Pico } from "./Pico";
import { StudioLights } from "./Studio";
import { UnoBoard } from "./UnoBoard";
import { unoPos, UNO_SIZE } from "./uno";
import { useDark } from "../ui/theme";

/**
 * Each board's middle in its own drawing (the Pico straddles the breadboard, the Uno lies beside it), how far
 * to stand back, and where its shadow lies (under the Pico's pins, under the Uno's board).
 */
const FRAMES: Record<string, { mid: Vec3; size: number; floor: number }> = {
  "pico-2-w": { mid: [(colX("c") + colX("h")) / 2, PICO.pcbY, PICO.centerZ], size: 62, floor: -3.5 },
  [UNO_R3.id]: (() => {
    const [x, y, z] = unoPos(UNO_SIZE.along / 2, UNO_SIZE.across / 2);
    return { mid: [x, y, z] as Vec3, size: 86, floor: -UNO_SIZE.thickness - 0.2 };
  })(),
};
const noop = () => {};

export default function BoardPreview({ boardId, label }: { boardId: string; label: string }) {
  const dark = useDark();
  const { mid, size, floor } = FRAMES[boardId] ?? FRAMES["pico-2-w"]!;
  // The board, moved so its middle is at the origin.
  const at: Vec3 = [-mid[0], -mid[1], -mid[2]];
  return (
    <Canvas frameloop="demand" dpr={[1, 2]} camera={{ fov: 35, position: [size * 0.35, size * 1.1, size * 0.85] }} onCreated={({ camera }) => camera.lookAt(0, 0, 0)} aria-label={`3D view of the ${label}`} role="img">
      <StudioLights dark={dark} />
      <ContactShadows frames={1} position={[0, floor, 0]} scale={size * 1.3} resolution={512} blur={1.8} far={20} opacity={0.4} />
      <group position={at}>{boardId === UNO_R3.id ? <UnoBoard highlights={[]} onHover={noop} onClick={noop} /> : <Pico highlights={[]} onHover={noop} onClick={noop} />}</group>
    </Canvas>
  );
}
