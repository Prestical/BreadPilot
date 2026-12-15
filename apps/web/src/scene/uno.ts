// The Arduino Uno R3's geometry for the 3D scene, measured from the A000066 datasheet (outline and holes from its 1:1 drawing p. 11, sockets from the board drawing p. 6 and the full pinout, small parts by eye from p. 6, about ±1 mm).
import { UNO_R3, type BoardPin } from "@breadpilot/circuit-core";
import { BOARD, rowZ, type Vec3 } from "./coords";

/** Board size: along its long edge (USB end at 0) and across it (digital header edge at 0), mm. */
export const UNO_SIZE = { along: 68.6, across: 53.34, thickness: 1.6 };
/** The board's outline in board mm (along, across): the right end has the Uno's step and chamfered corners. */
export const UNO_OUTLINE: [number, number][] = [
  [0, 0],
  [66.0, 0],
  [66.0, 12.3],
  [68.6, 14.9],
  [68.6, 49.9],
  [66.0, 52.4],
  [66.0, 53.34],
  [0, 53.34],
];
/** Mounting holes (along, across), 3.2 mm. */
export const UNO_HOLES: [number, number][] = [
  [15.24, 2.54],
  [66.04, 17.78],
  [66.04, 45.72],
  [13.97, 50.8],
];

/** Where the board lies, from its board file: the side of the breadboard, the row its USB edge lines up with and which way along runs. */
const PLACE = UNO_R3.placement.kind === "beside" ? UNO_R3.placement : { side: "left" as const, alongRow0: 1, alongDir: 1 as const };
/** +1: across runs to +x (the board on the breadboard's right, digital header facing it); -1: to -x. */
const SX = PLACE.side === "right" ? 1 : -1;

const alongOf = (pin: BoardPin) => pin.along ?? 0;
const acrossOf = (pin: BoardPin) => (pin.header === "digital" ? 2.54 : UNO_SIZE.across - 2.54);

/** Heights (mm, scene y): the board rests on its solder joints on the mat, the female headers stand 8.5 mm above it. */
export const UNO_Y = { pcbBottom: -BOARD.height + 1.2, header: 8.5 };
export const UNO_TOP = UNO_Y.pcbBottom + UNO_SIZE.thickness;
export const UNO_SOCKET_Y = UNO_TOP + UNO_Y.header;

/** Where the board lies: 7 mm from the breadboard's edge on its side, digital header toward it, its rows from the board file. */
export const UNO_PLACE = { digitalEdgeX: SX > 0 ? BOARD.maxX + 7 : BOARD.minX - 7, usbEdgeZ: rowZ(PLACE.alongRow0), alongDir: PLACE.alongDir, acrossDir: SX };

/** Board mm (along, across) → scene position. */
export const unoPos = (along: number, across: number, y = UNO_TOP): Vec3 => [UNO_PLACE.digitalEdgeX + SX * across, y, UNO_PLACE.usbEdgeZ + PLACE.alongDir * along];

/** The scene position of a header socket's opening (where a jumper goes in), by physical pin number. */
export function unoSocketPos(phys: number, y = UNO_SOCKET_Y): Vec3 {
  const pin = UNO_R3.pins.find((p) => p.phys === phys);
  if (!pin) return unoPos(UNO_SIZE.along / 2, UNO_SIZE.across / 2, y);
  return unoPos(alongOf(pin), acrossOf(pin), y);
}

/** Header strips: their first and last socket (along) and which edge (across). */
export const UNO_HEADERS = [
  { from: 18.8, to: 41.66, across: 2.54 },
  { from: 45.72, to: 63.5, across: 2.54 },
  { from: 27.94, to: 45.72, across: UNO_SIZE.across - 2.54 },
  { from: 50.8, to: 63.5, across: UNO_SIZE.across - 2.54 },
];

/** A printed label in board mm: `at` = (along, across) of its middle, `size` = letter height. */
export interface UnoLabel {
  text: string;
  at: [number, number];
  size: number;
  /** Turned to run along the board (group names beside a header). */
  along?: boolean;
  bold?: boolean;
}

/**
 * The silkscreen: every socket's name beside it, the header names and the small marks (L, TX, RX, ON,
 * RESET). No maker's name, logo or "UNO" lettering: BreadPilot only says it works with the board
 * (a test checks this).
 */
export function unoLabels(): UnoLabel[] {
  const out: UnoLabel[] = [];
  for (const p of UNO_R3.pins) {
    const digital = p.header === "digital";
    const name = digital && p.gpio !== undefined && p.sameAs === undefined ? `${p.functions?.includes("PWM") ? "~" : ""}${p.gpio}` : p.name;
    const text = name === "0" ? "RX←0" : name === "1" ? "TX→1" : name;
    out.push({ text, at: [alongOf(p), digital ? 6.2 : UNO_SIZE.across - 6.2], size: 1.5 });
  }
  out.push(
    { text: "DIGITAL (PWM~)", at: [41.5, 9.8], size: 1.9, along: true, bold: true },
    { text: "POWER", at: [36.8, UNO_SIZE.across - 9.8], size: 1.9, along: true, bold: true },
    { text: "ANALOG IN", at: [57.2, UNO_SIZE.across - 9.8], size: 1.9, along: true, bold: true },
    { text: "L", at: [27.2, 9.6], size: 1.3 },
    { text: "TX", at: [27.2, 12.2], size: 1.3 },
    { text: "RX", at: [27.2, 14.8], size: 1.3 },
    { text: "ON", at: [58.8, 20.4], size: 1.3 },
    { text: "RESET", at: [6, 7.4], size: 1.2 },
  );
  return out;
}

/** The parts on the board's top (board mm: along, across, then size along × across × height). */
export const UNO_PARTS = {
  usb: { at: [1.5, 14.0], size: [16.4, 12.0, 10.9] },
  jack: { at: [5.4, 46.0], size: [14.2, 9.0, 11.0] },
  mcuSocket: { at: [46.0, 36.4], size: [36.0, 10.1, 3.0] },
  mcu: { at: [46.0, 36.4], size: [35.0, 7.4, 3.6] },
  usbChip: { at: [19.2, 18.8], size: [5.0, 5.0, 0.9] },
  crystal: { at: [18.2, 26.5], size: [11.0, 4.6, 3.5] },
  caps: [
    [18.3, 46.4],
    [24.2, 46.4],
  ],
  regulator: { at: [7.7, 35.0], size: [6.5, 3.6, 1.6] },
  opAmp: { at: [17.6, 32.0], size: [3.0, 3.0, 1.0] },
  reset: { at: [6.0, 3.3], size: [6.0, 6.0, 3.5] },
  icsp: [
    { at: [17.5, 10.6], cols: 2, rows: 3 },
    { at: [64.9, 25.0], cols: 2, rows: 3 },
  ],
  leds: [
    { at: [27.2, 10.9], color: "#ffcf3a", name: "L" },
    { at: [27.2, 13.5], color: "#ffcf3a", name: "TX" },
    { at: [27.2, 16.1], color: "#ffcf3a", name: "RX" },
    { at: [60.2, 20.4], color: "#3ddc5a", name: "ON" },
  ],
} as const;

/** The Uno's tall pieces as boxes in the scene (header strips, USB, jack, the chip in its socket, crystal, capacitors, reset, ICSP pins), for wires that pass over the board. */
export function unoObstacles(): { min: Vec3; max: Vec3 }[] {
  const box = (at: readonly number[], size: readonly number[], lift = 0) => {
    const a = unoPos(at[0]! - size[0]! / 2, at[1]! - size[1]! / 2, UNO_TOP + lift);
    const b = unoPos(at[0]! + size[0]! / 2, at[1]! + size[1]! / 2, UNO_TOP + lift + size[2]!);
    return { min: [Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2])] as Vec3, max: [Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])] as Vec3 };
  };
  const p = UNO_PARTS;
  return [
    ...UNO_HEADERS.map((h) => box([(h.from + h.to) / 2, h.across], [h.to - h.from + 2.54, 2.54, UNO_Y.header])),
    box(p.usb.at, p.usb.size),
    box(p.jack.at, p.jack.size),
    box(p.mcu.at, [p.mcu.size[0], p.mcu.size[1], p.mcu.size[2] + p.mcuSocket.size[2]]),
    box(p.crystal.at, p.crystal.size),
    ...p.caps.map((c) => box(c, [6.3, 6.3, 5.5])),
    box(p.reset.at, p.reset.size),
    ...p.icsp.map((b) => box(b.at, [b.rows * 2.54, b.cols * 2.54, 8.5])),
  ];
}
