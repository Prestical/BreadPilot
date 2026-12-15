// The board's pins that sit on a chip port bit (D0-D13, A0-A5 on the Uno), from the board file; SDA/SCL are the same wires as A4/A5 and left out.
import type { Board } from "@breadpilot/circuit-core";
import type { AvrPin } from "./uno.mjs";

export function avrPinsOf(board: Board): AvrPin[] {
  return board.pins.flatMap((p) => (p.port && p.gpio !== undefined && p.sameAs === undefined ? [{ name: p.name, gpio: p.gpio, port: p.port }] : []));
}
