// M20 20.1: one table with its board, in its area of the room (scene/room/layout.ts). The build
// table and the learning table are each one of these; the contents are drawn in the area's own
// coordinates (the builder's old ones), the group puts them in the room.
import type { ThreeEvent } from "@react-three/fiber";
import type { Resolved } from "@breadpilot/circuit-core";
import { Breadboard } from "./Breadboard";
import { BOARD } from "./coords";
import { Jumper } from "./Jumper";
import type { SceneModel } from "./model";
import { PartView } from "./Parts";
import { Pico } from "./Pico";
import { DESK, Desk } from "./Studio";
import { DeskLampLight, DeskLampModel, SoftShadow } from "./room/Furniture";
import type { LightRig } from "./room/palette";
import type { Target } from "./targets";
import { AREAS, FLOOR_Y, type AreaId } from "./room/layout";

/** What stands on a board: its shadows are drawn again only when this changes. */
export const boardKey = (m: SceneModel) => [m.pico, ...m.parts.map((p) => `${p.key ?? p.part.ref}:${p.state}`), ...m.wires.map((w) => w.id)].join("|");

export interface BenchAreaProps {
  area: AreaId;
  model: SceneModel;
  /** The area the camera is in: its lamp casts the shadows and only it answers the pointer. */
  active: boolean;
  /** False once the camera has left the area: nothing in it is drawn (20.1 point 8). */
  shown: boolean;
  /** The room's lighting for the theme (palette.ts). */
  rig: LightRig;
  onHoverTarget(t: Target | null, e?: ThreeEvent<PointerEvent>): void;
  onHoverPart(ref: string | null, e?: ThreeEvent<PointerEvent>): void;
  onTarget(t: Target): void;
  /** Clicks on a part or a wire (the learning table explains them, 20.4e). */
  onPart?(ref: string): void;
  onWire?(index: number): void;
}

const ignoreTarget = () => {};
/** The painted shadow under the breadboard. */
const SHADOW_POS: [number, number, number] = [(BOARD.minX + BOARD.maxX) / 2, -BOARD.height + 0.08, (BOARD.minZ + BOARD.maxZ) / 2];
/** The painted texture's dark core is the middle 62 % (roomTextures softBoxShadowTexture): sized so it covers the board. */
const SHADOW_SIZE: [number, number] = [(BOARD.maxX - BOARD.minX) * 1.45, (BOARD.maxZ - BOARD.minZ) * 1.3];
/** The learning table's desk lamp, back left. */
const LAMP_AT: [number, number, number] = [-DESK.width / 2 + 120, DESK.topY, DESK.centerZ - DESK.depth / 2 + 110];

export function BenchArea({ area, model, active, shown, rig, onHoverTarget, onHoverPart, onTarget, onPart, onWire }: BenchAreaProps) {
  const { offset, rotY } = AREAS[area];
  const hoverT = active ? onHoverTarget : ignoreTarget;
  const hoverP = active ? onHoverPart : ignoreTarget;
  const click = active ? onTarget : ignoreTarget;
  return (
    <group position={offset} rotation={[0, rotY, 0]}>
      {/* Lights stay visible whatever the area does (a hidden light changes the light count: shaders rebuilt). */}
      {area === "learn" && <DeskLampLight at={LAMP_AT} rig={rig} />}
      <group visible={shown}>
      <Desk floorY={FLOOR_Y} variant={area} rig={rig} />
      {/* The learning table's desk lamp: a warm practical light at the back left. */}
      {area === "learn" && <DeskLampModel at={LAMP_AT} rig={rig} />}

      {/* A soft dark patch where the board sits on the mat (20.2c): a painted shadow, like the
          furniture's. drei's ContactShadows drew it into off-screen buffers that it never freed:
          remade on every step change and re-render, it leaked 2 textures and a plane each time. */}
      <SoftShadow position={SHADOW_POS} size={SHADOW_SIZE} box opacity={0.55} />

      <Breadboard highlights={model.highlights} onHover={hoverT} onClick={click} />
      {model.pico !== "hidden" && <Pico showLabels={model.showLabels} highlights={model.highlights} ghost={model.pico === "ghost"} onHover={hoverT} onClick={click} />}
      {model.parts.map((p) => (
        <PartView key={p.key ?? p.part.ref} part={p.part} state={p.state} lit={p.lit ?? false} onHover={hoverP} {...(active && onPart ? { onClick: onPart } : {})} />
      ))}
      {model.wires.map((w) => (
        <Jumper key={w.id} from={w.from} to={w.to} color={w.color} state={w.state} lift={w.lift} {...(active && onWire && /^w\d+$/.test(w.id) ? { onClick: () => onWire(Number(w.id.slice(1))) } : {})} />
      ))}
      </group>
    </group>
  );
}
