import picoJson from "../../../data/boards/pico-2-w.json";
import unoJson from "../../../data/boards/arduino-uno-r3.json";
import { PICO_PLACEMENT } from "./breadboard";
import type { Board, BoardPin } from "./types";

/** The name a GPIO must have under the board's naming: GP7 on the Pico; D7, or A0 (= GPIO 14) on the Uno. */
export function gpioName(board: Pick<Board, "gpioNaming">, gpio: number): string {
  if (board.gpioNaming === "arduino") return gpio >= 14 ? `A${gpio - 14}` : `D${gpio}`;
  return `GP${gpio}`;
}

/** True for a board whose programs are Arduino C++ and whose pins are named Dn / An. */
export const isArduinoBoard = (board: Pick<Board, "gpioNaming">) => board.gpioNaming === "arduino";

/** Checks the invariants the safety logic relies on. Throws on bad data. */
export function parseBoard(json: unknown): Board {
  const b = json as Board;
  const fail = (msg: string): never => {
    throw new Error(`Invalid board data (${b?.id ?? "?"}): ${msg}`);
  };
  if (!b || !Array.isArray(b.pins)) fail("missing pins");
  const naming = b.gpioNaming ?? "pico";
  if (naming !== "pico" && naming !== "arduino") fail(`unknown gpioNaming ${String(b.gpioNaming)}`);
  const seen = new Set<number>();
  for (const p of b.pins) {
    if (!Number.isInteger(p.phys) || p.phys < 1) fail(`bad physical pin ${p.phys}`);
    if (seen.has(p.phys)) fail(`duplicate physical pin ${p.phys}`);
    seen.add(p.phys);
    if (!p.src?.length) fail(`pin ${p.phys} has no documentation source`);
    if (p.type === "gpio" && p.sameAs === undefined && (p.gpio === undefined || p.name !== gpioName({ gpioNaming: naming }, p.gpio))) fail(`pin ${p.phys} gpio/name mismatch`);
    if (p.sameAs !== undefined && b.pins.find((q) => q.phys === p.sameAs)?.type !== "gpio") fail(`pin ${p.phys} is the same as a pin that isn't a GPIO`);
    // A supply input (the Uno's VIN) may have a range instead of one voltage.
    if (p.type === "power" && typeof p.voltage !== "number" && !(naming === "arduino" && p.voltageRange)) fail(`power pin ${p.phys} has no voltage`);
  }
  for (let i = 1; i <= b.pins.length; i++) if (!seen.has(i)) fail(`physical pin ${i} missing`);
  const pl = b.placement;
  if (pl) {
    if (pl.kind !== "beside") throw new Error(`Invalid board data (${b.id}): placement must be beside (or left out for a board across the centre the Pico's way)`);
    const sockets = pl.headers.flatMap((h) => h.sockets);
    if (sockets.length !== b.pins.length || new Set(sockets).size !== sockets.length || sockets.some((n) => !seen.has(n))) fail("every pin must be in exactly one header");
    if (pl.side !== "left" && pl.side !== "right") fail("placement.side must be left or right");
    if (b.pins.some((p) => typeof p.along !== "number")) fail("every socket needs its position along the board");
    for (const h of pl.headers) if (b.pins.some((p) => h.sockets.includes(p.phys) && p.header !== h.id)) fail(`header ${h.id}: a socket says another header`);
    if (!b.steps || !b.shortName) fail("a board beside the breadboard needs its step texts and short name");
  }
  if (naming === "arduino" && !b.placement) fail("an Arduino-named board needs its placement beside the breadboard");
  return {
    ...b,
    gpioNaming: naming,
    codeLanguage: naming === "arduino" ? "arduino-cpp" : "micropython",
    // What texts call a board in a sentence; the Pico's own messages say "Pico".
    shortName: b.shortName ?? "Pico",
    placement: b.placement ?? PICO_PLACEMENT,
    internalGpio: b.internalGpio ?? [],
  };
}

export const PICO_2_W: Board = parseBoard(picoJson);
export const UNO_R3: Board = parseBoard(unoJson);

/** Every board the engine knows, the default first. */
export const BOARD_LIST: readonly Board[] = [PICO_2_W, UNO_R3];
/** The board a project, lesson or Playground starts on until the learner picks another. */
export const DEFAULT_BOARD = PICO_2_W;

const BOARDS: Record<string, Board> = {};
for (const b of BOARD_LIST) for (const id of [b.id, ...b.variants]) BOARDS[id] = b;

export function getBoard(id: string): Board | undefined {
  return BOARDS[id];
}

export function pinByPhys(board: Board, phys: number): BoardPin | undefined {
  return board.pins.find((p) => p.phys === phys);
}

export function pinByGpio(board: Board, gpioName: string): BoardPin | undefined {
  return board.pins.find((p) => p.type === "gpio" && p.name === gpioName);
}

const normalize = (s: string) => s.toUpperCase().replace(/\s+/g, "").replace(/^GPIO(\d+)$/, "GP$1");

/** Names a pin may be called in the DSL: its name, aliases, and GPIOn for GPn. */
export function pinNames(pin: BoardPin): string[] {
  return [pin.name, ...(pin.aliases ?? [])].map(normalize);
}

export function labelMatchesPin(pin: BoardPin, label: string): boolean {
  return pinNames(pin).includes(normalize(label));
}

/** True if a DSL label looks like a Pico pin name (as opposed to a component reference). */
export function isPinLikeLabel(board: Board, label: string): boolean {
  const n = normalize(label);
  if ((board.gpioNaming === "arduino" ? /^[DA]\d{1,2}$/ : /^GP\d{1,2}$/).test(n)) return true;
  return board.pins.some((p) => pinNames(p).includes(n));
}

export function isInternalGpio(board: Board, label: string): boolean {
  const n = normalize(label);
  return board.internalGpio.some((g) => g.name === n);
}

/** Display name used in DSL output, e.g. "GND", "3V3", "GP15". */
export function pinDisplayName(pin: BoardPin): string {
  return pin.name;
}
