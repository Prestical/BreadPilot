import { useMemo } from "react";
import { AdditiveBlending, CanvasTexture, ExtrudeGeometry, Shape, SRGBColorSpace } from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { UNO_R3 } from "@breadpilot/circuit-core";
import { PITCH } from "./coords";
import { glowTexture } from "./Parts";
import type { Target } from "./targets";
import { UNO_HEADERS, UNO_HOLES, UNO_OUTLINE, UNO_PARTS, UNO_SIZE, UNO_SOCKET_Y, UNO_TOP, UNO_Y, unoLabels, unoPos, unoSocketPos } from "./uno";

/** Silkscreen labels draw after everything else on the board. */
const LABEL_RENDER_ORDER = 10;

/** The Uno R3's teal board and its white print. */
const PCB_TEAL = "#0e7f87";
const PRINT = "#f2f5f4";
const BLACK = "#1d1f23";
const GOLD = "#d8ae3c";
/** Silkscreen resolution: pixels per mm. */
const PX = 14;

export interface UnoBoardProps {
  highlights: string[];
  ghost?: boolean;
  onHover(target: Target | null, e?: ThreeEvent<PointerEvent>): void;
  onClick(target: Target): void;
  /** The "L" LED on D13 while a program runs: 0 off, 1 on. */
  led?: number;
}

/** A plain box or cylinder on the board, sharing its ghost opacity (scenery: never catches the pointer). */
function Bit({ at, box, cyl, color, metal = false, opacity, rough = 0.5 }: { at: [number, number, number]; box?: [number, number, number]; cyl?: [number, number, number, number]; color: string; metal?: boolean; opacity: number; rough?: number }) {
  return (
    <mesh position={at} raycast={() => null} castShadow={opacity >= 1 && (box ? box[1] : cyl![2]) > 0.3} receiveShadow>
      {box ? <boxGeometry args={box} /> : <cylinderGeometry args={cyl} />}
      <meshStandardMaterial color={color} metalness={metal ? 0.85 : 0} roughness={metal ? 0.3 : rough} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  );
}

/** A board-mm box: centre (along, across), size along × across × height, standing on the board's top. */
const boardBox = (at: readonly [number, number], size: readonly [number, number, number], lift = 0): { at: [number, number, number]; box: [number, number, number] } => {
  const p = unoPos(at[0], at[1], UNO_TOP + lift + size[2] / 2);
  return { at: p, box: [size[1], size[2], size[0]] };
};

/** The board's rectangle in the scene (it lies square to the breadboard whichever way it is turned). */
function sceneRect() {
  const corners = [unoPos(0, 0), unoPos(UNO_SIZE.along, UNO_SIZE.across)];
  return { minX: Math.min(corners[0]![0], corners[1]![0]), minZ: Math.min(corners[0]![2], corners[1]![2]), w: UNO_SIZE.across, h: UNO_SIZE.along };
}

/** The whole silkscreen drawn once on one canvas, laid over the board in scene coordinates (one texture, one draw call); text reads from the table's front. */
function silkscreen(): CanvasTexture {
  const r = sceneRect();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(r.w * PX);
  canvas.height = Math.round(r.h * PX);
  const ctx = canvas.getContext("2d")!;
  const at = (along: number, across: number): [number, number] => {
    const [x, , z] = unoPos(along, across);
    return [(x - r.minX) * PX, (z - r.minZ) * PX];
  };
  ctx.fillStyle = PRINT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const l of unoLabels()) {
    ctx.save();
    ctx.translate(...at(l.at[0], l.at[1]));
    if (l.along) ctx.rotate(-Math.PI / 2);
    ctx.font = `${l.bold ? "700" : "600"} ${Math.round(l.size * PX)}px system-ui, sans-serif`;
    ctx.fillText(l.text, 0, 0);
    ctx.restore();
  }
  // White frames around the header rows, as printed on the board.
  ctx.strokeStyle = PRINT;
  ctx.lineWidth = 0.18 * PX;
  for (const hd of UNO_HEADERS) {
    const [x0, z0] = at(hd.from - 1.6, hd.across - 1.6);
    const [x1, z1] = at(hd.to + 1.6, hd.across + 1.6);
    ctx.strokeRect(Math.min(x0, x1), Math.min(z0, z1), Math.abs(x1 - x0), Math.abs(z1 - z0));
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The board's outline, extruded to its thickness (lying flat in the scene). */
function pcbGeometry(): ExtrudeGeometry {
  const s = new Shape();
  UNO_OUTLINE.forEach(([along, across], i) => {
    const [x, , z] = unoPos(along, across);
    if (i === 0) s.moveTo(x, -z);
    else s.lineTo(x, -z);
  });
  const g = new ExtrudeGeometry(s, { depth: UNO_SIZE.thickness, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, UNO_Y.pcbBottom, 0);
  return g;
}

/**
 * The Arduino Uno R3 lying beside the breadboard: the teal board with its outline and mounting holes, the female headers whose
 * sockets take the jumpers (hover and click answer like any board pin), USB-B, the barrel jack, the ATmega328P in its socket, the
 * crystal, capacitors, regulator, reset button, ICSP pins, the L/TX/RX/ON LEDs and the printed pin names.
 */
export function UnoBoard({ highlights, ghost = false, onHover, onClick, led = 0 }: UnoBoardProps) {
  const opacity = ghost ? 0.3 : 1;
  const geometry = useMemo(pcbGeometry, []);
  const print = useMemo(silkscreen, []);
  const chipText = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#8f959c";
    ctx.font = "600 52px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ATMEGA328P", 256, 48);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, []);
  const sockets = useMemo(() => UNO_R3.pins.map((p) => ({ pin: p, pos: unoSocketPos(p.phys) })), []);
  const lit = new Set(highlights);
  const centre = unoPos(UNO_SIZE.along / 2, UNO_SIZE.across / 2);
  const p = UNO_PARTS;

  return (
    <group>
      {/* The board: its one pulsing body is the PCB. */}
      <mesh geometry={geometry} castShadow={!ghost} receiveShadow onPointerMove={(e) => (e.stopPropagation(), onHover(null))}>
        <meshStandardMaterial color={PCB_TEAL} roughness={0.55} transparent={ghost} opacity={opacity} />
      </mesh>
      <mesh position={[centre[0], UNO_TOP + 0.03, centre[2]]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={LABEL_RENDER_ORDER}>
        <planeGeometry args={[UNO_SIZE.across, UNO_SIZE.along]} />
        <meshBasicMaterial map={print} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
      </mesh>
      {UNO_HOLES.map(([a, c], i) => (
        <group key={i}>
          <Bit opacity={opacity} at={unoPos(a, c, UNO_TOP + 0.03)} cyl={[2.4, 2.4, 0.06, 28]} color={GOLD} metal />
          <Bit opacity={opacity} at={unoPos(a, c, UNO_TOP + 0.05)} cyl={[1.6, 1.6, 0.06, 24]} color="#0b0d12" />
        </group>
      ))}

      {/* Female headers: black strips 8.5 mm tall, each socket a dark square opening. */}
      {UNO_HEADERS.map((hd, i) => {
        const [x, , z] = unoPos((hd.from + hd.to) / 2, hd.across);
        return <Bit key={i} opacity={opacity} at={[x, UNO_TOP + UNO_Y.header / 2, z]} box={[PITCH, UNO_Y.header, hd.to - hd.from + PITCH]} color={BLACK} />;
      })}
      {sockets.map(({ pin, pos }) => {
        const key = `pin:${pin.phys}`;
        const on = lit.has(key);
        return (
          <mesh
            key={pin.phys}
            position={[pos[0], pos[1] + 0.03, pos[2]]}
            onPointerMove={(e) => (e.stopPropagation(), onHover({ kind: "pin", phys: pin.phys }, e))}
            onPointerOut={() => onHover(null)}
            onClick={(e) => (e.stopPropagation(), onClick({ kind: "pin", phys: pin.phys }))}
          >
            <boxGeometry args={[1.1, 0.06, 1.1]} />
            <meshStandardMaterial color={on ? "#ffd84a" : "#0b0d12"} emissive={on ? "#ffd84a" : "#000000"} emissiveIntensity={on ? 0.8 : 0} transparent={ghost} opacity={opacity} />
          </mesh>
        );
      })}

      {/* USB-B and the barrel jack over the USB edge. */}
      <Bit opacity={opacity} {...boardBox(p.usb.at, p.usb.size)} color="#c9ccd1" metal />
      <Bit opacity={opacity} {...boardBox(p.jack.at, p.jack.size)} color="#17181b" rough={0.45} />
      {/* The ATmega328P in its 28-pin socket, with its name. */}
      <Bit opacity={opacity} {...boardBox(p.mcuSocket.at, p.mcuSocket.size)} color="#2a2c30" />
      <Bit opacity={opacity} {...boardBox(p.mcu.at, p.mcu.size, p.mcuSocket.size[2])} color="#1c1e21" />
      <mesh position={unoPos(p.mcu.at[0]!, p.mcu.at[1]!, UNO_TOP + p.mcuSocket.size[2] + p.mcu.size[2] + 0.03)} rotation={[-Math.PI / 2, 0, Math.PI / 2]} raycast={() => null}>
        <planeGeometry args={[22, 4.1]} />
        <meshBasicMaterial map={chipText} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <Bit opacity={opacity} {...boardBox(p.usbChip.at, p.usbChip.size)} color="#1c1e21" />
      <Bit opacity={opacity} {...boardBox(p.opAmp.at, p.opAmp.size)} color="#1c1e21" />
      <Bit opacity={opacity} {...boardBox(p.regulator.at, p.regulator.size)} color="#1c1e21" />
      {/* The 16 MHz crystal: a flat metal can. */}
      <Bit opacity={opacity} {...boardBox(p.crystal.at, p.crystal.size)} color="#cfd2d7" metal />
      {p.caps.map((at, i) => (
        <group key={i}>
          <Bit opacity={opacity} at={unoPos(at[0], at[1], UNO_TOP + 2.75)} cyl={[3.15, 3.15, 5.5, 24]} color="#c9ccd1" metal />
          <Bit opacity={opacity} at={unoPos(at[0], at[1], UNO_TOP + 5.52)} cyl={[2.4, 2.4, 0.06, 24]} color="#1d1f23" />
        </group>
      ))}
      {/* The reset button: silver body, round red cap. */}
      <Bit opacity={opacity} {...boardBox(p.reset.at, [p.reset.size[0], p.reset.size[1], 2])} color="#c9ccd1" metal />
      <Bit opacity={opacity} at={unoPos(p.reset.at[0]!, p.reset.at[1]!, UNO_TOP + 2.75)} cyl={[1.7, 1.7, 1.5, 20]} color="#c8322b" rough={0.4} />
      {/* The two 2 × 3 ICSP pin blocks. */}
      {p.icsp.map((b, i) => (
        <group key={i}>
          <Bit opacity={opacity} {...boardBox(b.at, [b.rows * PITCH, b.cols * PITCH, 2.5])} color={BLACK} />
          {Array.from({ length: b.cols * b.rows }, (_, k) => {
            const a = b.at[0]! + ((k % b.rows) - (b.rows - 1) / 2) * PITCH;
            const c = b.at[1]! + (Math.floor(k / b.rows) - (b.cols - 1) / 2) * PITCH;
            return <Bit key={k} opacity={opacity} at={unoPos(a, c, UNO_TOP + 5.5)} box={[0.64, 6, 0.64]} color={GOLD} metal />;
          })}
        </group>
      ))}
      {/* L, TX, RX and ON: small LEDs; L lights with D13 while a program runs. */}
      {p.leds.map((l) => {
        const on = l.name === "L" ? led : 0;
        return (
          <group key={l.name}>
            <mesh position={unoPos(l.at[0]!, l.at[1]!, UNO_TOP + 0.3)} raycast={() => null}>
              <boxGeometry args={[0.9, 0.6, 1.5]} />
              <meshStandardMaterial color={l.color} emissive={l.color} emissiveIntensity={0.25 + 1.2 * on} roughness={0.3} transparent={ghost} opacity={opacity} />
            </mesh>
            {l.name === "L" && (
              <sprite position={unoPos(l.at[0]!, l.at[1]!, UNO_TOP + 1.2)} scale={[8, 8, 1]} visible={on > 0} raycast={() => null} renderOrder={LABEL_RENDER_ORDER + 2}>
                <spriteMaterial map={glowTexture()} color={l.color} opacity={Math.min(1, 0.35 + 0.75 * on)} transparent depthWrite={false} depthTest={false} blending={AdditiveBlending} toneMapped={false} />
              </sprite>
            )}
          </group>
        );
      })}
    </group>
  );
}
