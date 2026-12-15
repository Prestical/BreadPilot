// Pin allocator + layout engine.
// A plan only says *what* it wants ("an LED", "a button"). This code decides which GPIO to use, where
// each part goes on the breadboard, and where every jumper goes. The result always passes
// validateBuild() (see test/layout.test.ts).
//
// Layout: a board beside the breadboard (the Uno) leaves every row free, so parts start at row 4; a
// board straddling the channel covers its rows and parts go below it. Parts take the half next to the
// board first (columns f-j beside the Uno on the right) and, mirrored, the other half when it is full,
// each half its own stack (PLAN §21).
//
// Power (both modes are powered by the USB cable through the board):
// - "rails" (default): one wire from a GND pin to the − rail and (for knobs) one from the board's logic
//   supply (the Uno's 5V) to the + rail; every part then takes GND and the supply from the rails.
// - "direct": no rails; every GND/supply wire goes straight from a board pin to the part. A header
//   socket takes one jumper, so direct mode is limited by the board's GND sockets and its one supply.
//
// Wires at the board (PLAN §20): every pin choice is scored, not ranked. Pins in the board's own order
// come first; a pin that already carries a wire, the USB serial pins and the on-board LED's pin cost
// more. These are preferences, never bans: when only a costly pin is left, it's used.

import { getBoard, PICO_2_W } from "./board";
import { boardLastRow, boardPinHole, BREADBOARD, socketRow } from "./breadboard";
import { LANE_GAP, laneRuns, runsGap, type LaneWire, type PlanPoint } from "./lanes";
import { validateBuild } from "./validate";
import { packBoards, packByKind, type LayoutTemplate, type Pack, type TemplateHole, type TemplateProp } from "./packs";
import type { Board, BoardPin, Build, Column, Endpoint, GpioMode, Part, Wire } from "./types";

/** A part pack's plan kind, e.g. "led", "button", "pot", "oled" (see parts/<id>/pack.json). */
export type BlockKind = string;

export interface BlockRequest {
  kind: BlockKind;
  /** Optional GPIO the user asked for, e.g. "D7". */
  pin?: string;
  /** Values the template asks for (layout.json `props.*.request`), e.g. an LED's color. */
  props?: Record<string, string | number>;
  /**
   * A part kept from an earlier version of the project (M9): it stays exactly where it was, so the
   * user doesn't touch it. Needs `pin` (its old GPIO; a display's SDA). See stableRequests().
   */
  place?: BlockPlace;
}

/** Where a kept part sits: its half, rows, part names (main first, as PlacedBlock.refs) and signal wire colour. */
export interface BlockPlace {
  side: Side;
  rows: [number, number];
  refs: string[];
  color?: string;
  /** Beside the breadboard (the Uno): whether its ground / supply jumper is in a far rail. */
  far?: FarRails;
}

export interface PlacedBlock {
  kind: BlockKind;
  /** Main part ref (LED1, BTN1, POT1). */
  ref: string;
  /** All part refs in the block (e.g. LED1 + R1). */
  refs: string[];
  /** The block's GPIO; for a display, its SDA pin. */
  gpio: string;
  mode: GpioMode;
  /** Displays (I2C): the SCL pin and the bus number. */
  scl?: string;
  bus?: 0 | 1;
  rows: [number, number];
  /** The half of the breadboard it's on (a-e "L", f-j "R"). */
  side: Side;
}

export interface Layout {
  build: Build;
  blocks: PlacedBlock[];
}

export class LayoutError extends Error {}

export type PowerMode = "rails" | "direct";
export const POWER_MODES: readonly PowerMode[] = ["rails", "direct"];
/**
 * The power modes a board offers. A board beside the breadboard (the Uno) is wired with the rails only
 * (owner, 13/12/2026): its GND and 5V sockets are on the header across the board from its signal pins,
 * so direct wires from them would cross the signal wires.
 */
export const powerModes = (board: Board): readonly PowerMode[] => (board.placement.kind === "beside" ? ["rails"] : POWER_MODES);

export interface LayoutOptions {
  /** Where parts take GND and the supply from (default "rails"). */
  power?: PowerMode;
  /** M9: the old version's part names. New parts never reuse them (a removed LED1 isn't replaced by a different LED1). */
  reservedRefs?: string[];
}

/** Free breadboard holes next to each pin of a board straddling the channel (two per pin). */
export const WIRES_PER_STRADDLE_PIN = 2;
/** The same for the Pico (the name other modules use). */
export const WIRES_PER_PICO_PIN = WIRES_PER_STRADDLE_PIN;

export const WIRE_COLORS = { gnd: "black", power: "red", signals: ["yellow", "green", "blue", "orange", "white", "purple"] };

/** How many I2C buses the board has (each I2C part gets its own for now). */
const busCount = (board: Board) => new Set(i2cPairs(board).map((p) => p.bus)).size;

/** The first row a part may take: four rows below a straddling board, from row 4 next to a board beside the breadboard. */
const firstPartRow = (board: Board) => boardLastRow(board) + 4;
const BLOCK_GAP = 1;
/** A straddling board ends about half a row past its last pins: a body may not reach above this. */
const edgeRow = (board: Board) => boardLastRow(board) + 1;
/** Wires one board pin takes: two free holes beside a straddling board's pin, one in a header socket. */
export const wiresPerPin = (board: Board) => (board.placement.kind === "beside" ? board.placement.maxWiresPerSocket : WIRES_PER_STRADDLE_PIN);

/** Rows a template's 3D body reaches past its first and last row (an upright module's wide board). */
const reachOf = (t: LayoutTemplate): [number, number] => t.reach ?? [0, 0];

/** The pack and layout template for a plan kind. */
function templateOf(kind: BlockKind): { pack: Pack; t: LayoutTemplate; pinName: string; pin: LayoutTemplate["pins"][string] } {
  const pack = packByKind(kind);
  if (!pack?.layout) throw new LayoutError(`Unknown part kind "${kind}".`);
  const [pinName, pin] = Object.entries(pack.layout.pins)[0]!;
  return { pack, t: pack.layout, pinName, pin };
}

const article = (noun: string) => (/^[aeiou]/i.test(noun) ? "an" : "a");
const orList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}` : (xs[0] ?? ""));
const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

export function gpioPreference(board: Board = PICO_2_W): BoardPin[] {
  const gpios = board.pins.filter((p) => p.type === "gpio" && p.sameAs === undefined);
  // Straddling: the right side's pins nearest the parts first; beside the breadboard: in pin order (D2, D3 …), every socket being as easy to reach.
  const rank = (p: BoardPin) => (board.placement.kind === "straddle" ? (p.phys > 20 ? 0 : 1000) - boardPinHole(board, p.phys)!.row : p.gpio!);
  const sorted = [...gpios].sort((a, b) => rank(a) - rank(b));
  return [...sorted.filter((p) => p.adc === undefined), ...sorted.filter((p) => p.adc !== undefined)];
}

export interface PinChoice {
  /** The GPIO; for a display, its SDA pin. */
  gpio: string;
  scl?: string;
  bus?: 0 | 1;
}

/** I2C SDA/SCL pairs (SDA on GPn, SCL on GPn+1, same bus), in the order of gpioPreference. */
export function i2cPairs(board: Board = PICO_2_W): { sda: BoardPin; scl: BoardPin; bus: 0 | 1 }[] {
  return gpioPreference(board).flatMap((sda) => {
    const m = sda.functions?.map((f) => /^I2C(\d)_SDA$/.exec(f)).find(Boolean);
    if (!m) return [];
    const bus = Number(m[1]) as 0 | 1;
    const scl = board.pins.find((p) => p.type === "gpio" && p.gpio === sda.gpio! + 1 && p.functions?.includes(`I2C${bus}_SCL`));
    return scl ? [{ sda, scl, bus }] : [];
  });
}

/** Soft costs for a wire on a board pin (PLAN §20). Lower is better; nothing is forbidden here. */
export const PIN_COST = {
  /** Per row away from the parts (or per pin number beside the breadboard). */
  perRow: 1,
  /** A pin on the other side of a straddling board from its part: the wire crosses over the board. */
  crossing: 100,
  /** A wire in a neighbouring row (2.54 mm away): hard to plug in. */
  neighbour: 8,
  /** A second wire on the same pin: both of its free holes taken. */
  shared: 150,
  /** An ADC pin for a part that doesn't read analog values: keeps the 3 ADC pins for knobs. */
  adcForDigital: 1000,
  /** A pin shared with the USB serial link (the Uno's D0/D1): uploading and Serial need it free. */
  serial: 2000,
  /** The pin of the on-board LED (the Uno's D13): it lights along with the part. */
  onboardLed: 500,
} as const;

/** Soft costs for which half of the breadboard a part goes on (PLAN §21). */
export const SIDE_COST = {
  /** The first part on the left half: the left half needs its own GND feed (rails mode). */
  openLeft: 10,
  /** A part on the second half that needs the supply: a bridge wire from the first half's + rail. */
  powerOnLeft: 20,
  /** Per row already used on that half: lower parts get longer wires. */
  perStackRow: 0.25,
} as const;

/** Halves of the breadboard: a-e ("L") and f-j ("R"). */
export type Side = "L" | "R";
/** The half parts go to first: the right of a straddling board, or the half next to a board beside the breadboard. */
const homeSide = (board: Board): Side => (board.placement.kind === "straddle" ? "R" : board.placement.side === "right" ? "R" : "L");
const otherSide = (board: Board): Side => (homeSide(board) === "R" ? "L" : "R");
const sideOfPin = (board: Board, p: BoardPin): Side => {
  const pl = board.placement;
  return pl.kind === "straddle" ? (p.phys <= pl.pinsPerSide ? "L" : "R") : homeSide(board);
};

/** The wires at the board so far, for scoring the next pin. */
export class PinCrowd {
  private readonly wires = new Map<number, number>();
  constructor(private readonly board: Board) {}

  add(p: BoardPin): void {
    this.wires.set(p.phys, (this.wires.get(p.phys) ?? 0) + 1);
  }

  count(p: BoardPin): number {
    return this.wires.get(p.phys) ?? 0;
  }

  /**
   * What one more wire on `p` costs for a part on `side`; `together` = pins of the same part (an
   * I2C pair's other pin), whose row next to `p` doesn't count as crowding.
   */
  cost(p: BoardPin, together: BoardPin[] = [], side: Side = homeSide(this.board)): number {
    const pinSide = sideOfPin(this.board, p);
    const avoid = p.avoid ? PIN_COST[p.avoid] : 0;
    const hole = boardPinHole(this.board, p.phys);
    // Beside the breadboard every socket is as easy to reach: the pin order alone decides (D2 before D3).
    if (!hole) return (pinSide === side ? 0 : PIN_COST.crossing) + (p.gpio ?? 0) * PIN_COST.perRow + this.count(p) * PIN_COST.shared + avoid;
    const { row } = hole;
    let cost = (pinSide === side ? 0 : PIN_COST.crossing) + (boardLastRow(this.board) - row) * PIN_COST.perRow + this.count(p) * PIN_COST.shared + avoid;
    for (const q of this.board.pins) {
      if (q.phys === p.phys || sideOfPin(this.board, q) !== pinSide || together.some((t) => t.phys === q.phys)) continue;
      if (this.count(q) > 0 && Math.abs(boardPinHole(this.board, q.phys)!.row - row) === 1) cost += PIN_COST.neighbour;
    }
    return cost;
  }
}

/** The cheapest item (ties: the first in `items`, i.e. the old fixed order). */
function cheapest<T>(items: T[], cost: (x: T) => number): T | undefined {
  let best: T | undefined;
  let bestCost = Infinity;
  for (const x of items) {
    const c = cost(x);
    if (c < bestCost) [best, bestCost] = [x, c];
  }
  return best;
}

const MIRROR: Record<Column, Column> = { a: "j", b: "i", c: "h", d: "g", e: "f", f: "e", g: "d", h: "c", i: "b", j: "a" };

/**
 * Where a template can go. Parts at the middle gap (columns e/f) take their rows on both halves: a
 * button straddles the gap, a header module's board lies over the other half. A template with legs
 * on only one half there (the display) stays on the right; everything else can be mirrored.
 */
function geometry(t: LayoutTemplate): { spans: boolean; sides: Side[] } {
  const cols = t.parts.flatMap((p) => Object.values(p.legs).map(([, c]) => c));
  const atGap = cols.some((c) => c === "e" || c === "f");
  const both = cols.some((c) => c <= "e") && cols.some((c) => c >= "f");
  return { spans: atGap, sides: atGap && !both ? ["R"] : ["R", "L"] };
}

const needsPower = (t: LayoutTemplate) => t.wires.some((w) => "power" in w);

/** The GND pin that feeds a side's − rail: a straddling board's top GND of that side; beside the breadboard the GND socket among the signal sockets for the first side, another one for the second. */
function topGround(board: Board, side: Side): BoardPin {
  const grounds = board.pins.filter((p) => p.type === "ground" && !p.aliases?.length);
  if (board.placement.kind === "beside") {
    const signalHeader = board.pins.find((p) => p.type === "gpio" && p.gpio === 2)?.header;
    const sorted = [...grounds].sort((a, b) => Number(b.header === signalHeader) - Number(a.header === signalHeader));
    return sorted[side === homeSide(board) ? 0 : 1] ?? sorted[0]!;
  }
  return grounds.filter((p) => sideOfPin(board, p) === side).sort((a, b) => boardPinHole(board, a.phys)!.row - boardPinHole(board, b.phys)!.row)[0]!;
}
/** The supply that powers parts: the board's own logic level (the Pico's 3V3, the Uno's 5V; IOREF is a reference, not a supply). */
const powerOf = (board: Board) => board.pins.find((p) => p.type === "power" && p.role !== "ioRef" && p.voltage === board.electrical.logicVoltage)!;
/** The header facing the breadboard (where D2 is on the Uno): its wires reach the parts without passing over the board. */
const signalHeader = (board: Board) => board.pins.find((p) => p.type === "gpio" && p.gpio === 2)?.header;

// ---- Plan view of a board beside the breadboard (M22): where wires run seen from above, in the 3D scene's
// millimetres (coords.ts: x across the breadboard, 2.54 mm per column index, the middle at 5.5; z along it,
// row 32 at 0), with the scene's lanes (lanes.ts), to count crossings. apps/web/test/uno-wires.test.ts checks
// these positions against the scene's.
const PLAN_COL: Record<Column, number> = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 7, g: 8, h: 9, i: 10, j: 11 };
const PLAN_RAIL: Record<RailId, number> = { "RL-": -3.5, "RL+": -2.5, "RR+": 13.5, "RR-": 14.5 };
const planX = (index: number) => (index - 5.5) * BREADBOARD.pitchMm;
const planZ = (row: number) => (row - (BREADBOARD.rows + 1) / 2) * BREADBOARD.pitchMm;
/** The board's edge facing the breadboard: 7 mm past the breadboard's own edge (1.1 columns past the outer rail). */
const BESIDE_GAP_MM = 7;
/** Header sockets across the board from that edge (A000066 p.11): the signal header 2.54 mm in, the others 50.8 mm. */
const HEADER_ACROSS_MM = { near: 2.54, far: 50.8 };

/** A wire's two ends seen from above (scene mm), with which end is in a header socket. */
export function planEnds(board: Board, w: Wire): LaneWire & { id: string } {
  const pl = board.placement;
  const sx = pl.kind === "beside" && pl.side === "left" ? -1 : 1;
  const edge = sx * (planX(15.6) + BESIDE_GAP_MM);
  const near = signalHeader(board);
  const pt = (e: Endpoint, other: Endpoint): PlanPoint => {
    if (e.kind === "rail") return [planX(PLAN_RAIL[e.rail]), planZ(e.row ?? (other.kind === "hole" ? other.row : 1))];
    if (e.kind === "hole") return [planX(PLAN_COL[e.col ?? "j"]), planZ(e.row)];
    const pin = board.pins.find((p) => p.phys === e.phys)!;
    return [edge + sx * (pin.header === near ? HEADER_ACROSS_MM.near : HEADER_ACROSS_MM.far), planZ(socketRow(board, pin.phys) ?? 0)];
  };
  return { id: "", from: pt(w.from, w.to), to: pt(w.to, w.from), ...(w.from.kind === "pico" ? { socket: "from" as const } : w.to.kind === "pico" ? { socket: "to" as const } : {}) };
}

/**
 * Pairs of wires that cross seen from above, as the scene draws them (lanes included), and pairs that run
 * closer than a lane apart without crossing (the scene then has to stack them, and they can end up touching).
 */
export function planCrossings(board: Board, ws: Wire[]): { crossings: number; close: number } {
  const runs = [...laneRuns(ws.map((w, i) => ({ ...planEnds(board, w), id: String(i) }))).values()];
  let crossings = 0;
  let close = 0;
  for (let i = 0; i < runs.length; i++) {
    for (let k = i + 1; k < runs.length; k++) {
      const gap = runsGap(runs[i]!, runs[k]!);
      if (gap === 0) crossings++;
      else if (gap < LANE_GAP) close++;
    }
  }
  return { crossings, close };
}

/**
 * Rail feeds and bridges next to a board beside the breadboard: the home − rail from a GND socket, the
 * home + rail from the supply when a part needs it, and bridges to the far rails the parts' jumpers use.
 * Each goes at the socket and rail row that crosses the fewest other wires seen from above, then the
 * shortest; rail rows already used (and their neighbours, for the 3D gap) are left free.
 */
function besideFeeds(
  board: Board,
  partWires: Wire[],
  o: { home: Side; other: Side; leftOpen: boolean; farUsed: { "-": boolean; "+": boolean }; needsSupply: boolean; rail: (id: RailId, row: number) => Endpoint; atPin: (p: BoardPin) => Endpoint },
): Wire[] {
  const supply = powerOf(board);
  const grounds = board.pins.filter((p) => p.type === "ground" && !p.aliases?.length);
  type Want = { color: string; options: () => Wire[] };
  const rowsAll = Array.from({ length: BREADBOARD.rows }, (_, i) => i + 1);
  const wants: Want[] = [];
  const feed = (pins: BoardPin[], id: RailId, color: string): Want => ({ color, options: () => pins.flatMap((p) => rowsAll.map((row) => ({ from: o.atPin(p), to: o.rail(id, row), color }))) });
  const bridge = (sign: "-" | "+", color: string): Want => ({ color, options: () => rowsAll.map((row) => ({ from: o.rail(railOf(o.home, sign), row), to: o.rail(railOf(o.other, sign), row), color })) });
  wants.push(feed(grounds, railOf(o.home, "-"), WIRE_COLORS.gnd));
  if (o.needsSupply) wants.push(feed([supply], railOf(o.home, "+"), WIRE_COLORS.power));
  if (o.farUsed["-"]) wants.push(bridge("-", WIRE_COLORS.gnd));
  else if (o.leftOpen) wants.push(feed(grounds, railOf(o.other, "-"), WIRE_COLORS.gnd));
  const usesOtherPlus = partWires.some((w) => [w.from, w.to].some((e) => e.kind === "rail" && e.rail === railOf(o.other, "+")));
  if (o.farUsed["+"] || (o.needsSupply && usesOtherPlus)) wants.push(bridge("+", WIRE_COLORS.power));

  const railRows = (ws: Wire[]) => ws.flatMap((w) => [w.from, w.to].flatMap((e) => (e.kind === "rail" && e.row !== undefined ? [`${e.rail}:${e.row}`] : [])));
  const length = (w: Wire) => {
    const e = planEnds(board, w);
    return Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]);
  };
  const chosen: (Wire | null)[] = wants.map(() => null);
  // Two passes: each wire picked against the part wires and the others picked so far, then again against all.
  for (let pass = 0; pass < 2; pass++) {
    wants.forEach((want, k) => {
      const others = [...partWires, ...chosen.filter((w, j) => w && j !== k)] as Wire[];
      const taken = new Set(railRows(others));
      const near = (w: Wire) => [w.from, w.to].some((e) => e.kind === "rail" && e.row !== undefined && [-1, 0, 1].some((d) => taken.has(`${e.rail}:${e.row! + d}`)));
      let best: { w: Wire; score: { crossings: number; close: number }; len: number } | null = null;
      for (const w of want.options()) {
        if (near(w)) continue;
        const score = planCrossings(board, [...others, w]);
        const len = length(w);
        const better = !best || score.crossings < best.score.crossings || (score.crossings === best.score.crossings && (score.close < best.score.close || (score.close === best.score.close && len < best.len - 1e-9)));
        if (better) best = { w, score, len };
      }
      if (best) chosen[k] = best.w;
    });
  }
  return chosen.filter((w): w is Wire => w !== null);
}

/** The breadboard row a rail's feed wire plugs in at: beside the straddling board's pin, or straight across from the socket. */
const feedRow = (board: Board, p: BoardPin) => {
  const r = boardPinHole(board, p.phys)?.row ?? socketRow(board, p.phys);
  return r === null ? firstPartRow(board) : Math.max(1, Math.min(BREADBOARD.rows, Math.round(r)));
};

interface PartPlan {
  choice: PinChoice;
  side: Side;
  rows: [number, number];
}

interface Plan {
  parts: PartPlan[];
  /** Some part is on the left half. */
  leftOpen: boolean;
}

/**
 * Picks each part's half, rows and GPIO(s), in request order (requested pins are reserved first).
 * Independent of the power mode on purpose: switching rails ↔ direct keeps every GPIO and place, so
 * the code stays valid. The power wires (rails or board pins) are chosen afterwards.
 */
function plan(requests: BlockRequest[], board: Board): Plan {
  const needs = requests.map((r) => templateOf(r.kind));
  for (const { pack, t } of needs) {
    if (!packBoards(pack.meta).includes(board.id)) throw new LayoutError(`The ${t.name} isn't checked for the ${board.name} yet.`);
  }
  // Per-part limits from the packs (e.g. displays that share one I2C address: one per bus).
  for (const kind of new Set(requests.map((r) => r.kind))) {
    const { t } = templateOf(kind);
    const n = requests.filter((r) => r.kind === kind).length;
    if (t.max !== undefined && n > t.max) throw new LayoutError(t.maxMessage!.replace("{n}", String(n)));
  }

  const crowd = new PinCrowd(board);
  // The rails' feed wires, counted in both power modes so the GPIOs don't depend on the mode.
  crowd.add(topGround(board, homeSide(board)));
  if (needs.some((n) => needsPower(n.t))) crowd.add(powerOf(board));

  const used = new Set<string>();
  const busesUsed = new Set<number>();
  const adcPins = board.pins.filter((p) => p.type === "gpio" && p.adc !== undefined).map((p) => p.name);
  const byName = (name: string) => board.pins.find((p) => p.type === "gpio" && p.name === name)!;
  const take = (c: PinChoice) => {
    used.add(c.gpio);
    crowd.add(byName(c.gpio));
    if (c.scl) {
      used.add(c.scl);
      crowd.add(byName(c.scl));
    }
    if (c.bus !== undefined) busesUsed.add(c.bus);
  };

  // Requested pins first, so automatic picks never take them. (Pairs are added to this list below.)
  const explicit: (PinChoice | undefined)[] = requests.map((r, i) => {
    if (!r.pin) return undefined;
    const { t, pin: need } = needs[i]!;
    const pin = board.pins.find((p) => p.type === "gpio" && p.name === r.pin!.toUpperCase());
    if (!pin) throw new LayoutError(`${r.pin} isn't a usable GPIO on the ${board.name}.`);
    if (need.need === "i2c-pair") {
      const pair = i2cPairs(board).find((p) => p.sda.name === pin.name && !used.has(p.sda.name) && !used.has(p.scl.name) && !busesUsed.has(p.bus));
      if (!pair) throw new LayoutError(`${pin.name} can't be the ${t.name}'s SDA pin here. I2C SDA pins: ${i2cPairs(board).map((p) => p.sda.name).join(", ")}.`);
      const c = { gpio: pair.sda.name, scl: pair.scl.name, bus: pair.bus };
      take(c);
      return c;
    }
    if (need.need === "adc" && pin.adc === undefined) throw new LayoutError(`${pin.name} can't read analog values; ${article(t.name)} ${t.name} needs ${orList(adcPins)}.`);
    if (used.has(pin.name)) throw new LayoutError(`${pin.name} was requested for two parts.`);
    const c = { gpio: pin.name };
    take(c);
    return c;
  });

  // I2C pairs next (pins only; places follow in request order): a pair needs two matching pins, which
  // single parts taking every other pin would otherwise break up. Scored for the pair's first side.
  const pairCost = (p: { sda: BoardPin; scl: BoardPin }, side: Side) =>
    crowd.cost(p.sda, [p.scl], side) + crowd.cost(p.scl, [p.sda], side) + [p.sda, p.scl].filter((x) => x.adc !== undefined).length * PIN_COST.adcForDigital;
  requests.forEach((r, i) => {
    if (explicit[i] || needs[i]!.pin.need !== "i2c-pair") return;
    const side = geometry(needs[i]!.t).sides[0]!;
    const pair = cheapest(
      i2cPairs(board).filter((p) => !used.has(p.sda.name) && !used.has(p.scl.name) && !busesUsed.has(p.bus)),
      (p) => pairCost(p, side),
    );
    if (!pair) {
      const i2cParts = requests.filter((_, k) => needs[k]!.pin.need === "i2c-pair").length;
      throw new LayoutError(
        i2cParts > busCount(board)
          ? `${i2cParts} I2C parts can't be connected: each one needs its own I2C bus for now, and the ${board.name.replace(/^Raspberry Pi /, "")} has ${COUNT_WORDS[busCount(board)] ?? busCount(board)}.`
          : `No free I2C pin pair (SDA + SCL on the same bus) left for the ${needs[i]!.t.name}.`,
      );
    }
    const c = { gpio: pair.sda.name, scl: pair.scl.name, bus: pair.bus };
    take(c);
    explicit[i] = c;
  });

  const order = gpioPreference(board);
  /** The cheapest pin choice for request i if its part goes on `side`, with its cost. */
  const pickFor = (i: number, side: Side): { choice: PinChoice; cost: number } | null => {
    const need = needs[i]!.pin.need;
    const ex = explicit[i];
    if (ex) {
      const pins = [byName(ex.gpio), ...(ex.scl ? [byName(ex.scl)] : [])];
      return { choice: ex, cost: pins.filter((p) => sideOfPin(board, p) !== side).length * PIN_COST.crossing };
    }
    const digital = need !== "adc";
    const pinCost = (p: BoardPin) => crowd.cost(p, [], side) + (digital && p.adc !== undefined ? PIN_COST.adcForDigital : 0);
    const pin = cheapest(
      order.filter((p) => !used.has(p.name) && crowd.count(p) < wiresPerPin(board) && (digital || p.adc !== undefined)),
      pinCost,
    );
    return pin ? { choice: { gpio: pin.name }, cost: pinCost(pin) } : null;
  };

  const first = firstPartRow(board);
  const next: Record<Side, number> = { L: first, R: first };
  // The last row a placed part's body reaches on each half: the next body starts below it (user,
  // 18/11/2026: wide module boards went through each other).
  const edge: Record<Side, number> = { L: edgeRow(board), R: edgeRow(board) };
  const mark = (t: LayoutTemplate, spans: boolean, side: Side, rows: [number, number]) => {
    const after = rows[1] + 1 + BLOCK_GAP;
    const reached = rows[1] + reachOf(t)[1];
    for (const s of spans ? (["L", "R"] as Side[]) : [side]) {
      next[s] = Math.max(next[s], after);
      edge[s] = Math.max(edge[s], reached);
    }
  };
  // "Other" = the half parts go to second: it needs its own GND feed.
  const other = otherSide(board);
  let leftOpen = false;
  // Kept parts (M9) are fixed first: new parts go below them on their half; a removed part's rows
  // stay empty, so nothing that stays has to move.
  requests.forEach((r, i) => {
    if (!r.place) return;
    if (!explicit[i]) throw new LayoutError(`A kept ${needs[i]!.t.name} needs its old pin.`);
    const { side, rows } = r.place;
    if (rows[1] > BREADBOARD.rows || rows[0] < first) throw new LayoutError(`The kept ${needs[i]!.t.name} doesn't fit on the breadboard any more.`);
    mark(needs[i]!.t, geometry(needs[i]!.t).spans, side, rows);
    if (side === other && !leftOpen) {
      leftOpen = true;
      crowd.add(topGround(board, other));
    }
  });
  // Beside the breadboard (the Uno): every part's pin is picked first (in request order, as always), then
  // the parts go down the breadboard in the order of their sockets' rows, so the wires leave the header in
  // the same order as they reach the parts and none crosses another (a knob's A-socket sits on the far
  // header, level with the middle of the digital pins). A board straddling the centre keeps request order.
  const placing = requests.map((_, i) => i);
  if (board.placement.kind === "beside") {
    requests.forEach((r, i) => {
      if (r.place || explicit[i]) return;
      const pick = pickFor(i, homeSide(board));
      if (!pick) return; // the placement below says why
      take(pick.choice);
      explicit[i] = pick.choice;
    });
    // Parts wired from the header facing the breadboard first, then those from the far header (their wires
    // pass over the near header, so they go below), each group in its sockets' row order.
    const near = signalHeader(board);
    const keyOf = (i: number): [number, number] => {
      const pin = explicit[i] ? byName(explicit[i]!.gpio) : undefined;
      return pin ? [pin.header === near ? 0 : 1, socketRow(board, pin.phys) ?? 0] : [2, 0];
    };
    placing.sort((a, b) => keyOf(a)[0] - keyOf(b)[0] || keyOf(a)[1] - keyOf(b)[1] || a - b);
  }
  const parts: PartPlan[] = new Array(requests.length);
  for (const i of placing) parts[i] = placeOne(requests[i]!, i);
  function placeOne(r: BlockRequest, i: number): PartPlan {
    if (r.place) return { choice: explicit[i]!, side: r.place.side, rows: r.place.rows };
    const { t } = needs[i]!;
    const geo = geometry(t);
    let best: (PartPlan & { cost: number }) | null = null;
    let noPin = false;
    for (const side of geo.sides) {
      const above = reachOf(t)[0];
      const start = geo.spans ? Math.max(next.L, next.R, edge.L + above, edge.R + above) : Math.max(next[side], edge[side] + above);
      const end = start + t.height - 1;
      if (end > BREADBOARD.rows) continue;
      const pick = pickFor(i, side);
      if (!pick) {
        noPin = true;
        continue;
      }
      const cost =
        pick.cost +
        (side === other && !leftOpen ? SIDE_COST.openLeft : 0) +
        (side === other && needsPower(t) ? SIDE_COST.powerOnLeft : 0) +
        (start - first) * SIDE_COST.perStackRow;
      if (!best || cost < best.cost) best = { choice: pick.choice, side, rows: [start, end], cost };
    }
    if (!best) {
      if (!noPin) throw new LayoutError("Not enough room for all these parts on one breadboard.");
      const short = board.name.replace(/^Raspberry Pi /, "");
      const need = needs[i]!.pin.need;
      throw new LayoutError(need === "adc" ? `No ADC pins left: the ${short} has only ${COUNT_WORDS[adcPins.length] ?? adcPins.length} (${adcPins[0]}-${adcPins.at(-1)}).` : "No free GPIO pins left.");
    }
    if (!explicit[i]) take(best.choice); // requested pins and pairs were taken above
    if (best.side === other && !leftOpen) {
      leftOpen = true;
      crowd.add(topGround(board, other)); // the other half's rail feed wire (rails mode)
    }
    mark(t, geo.spans, best.side, best.rows);
    return { choice: best.choice, side: best.side, rows: best.rows };
  }
  return { parts, leftOpen };
}

/**
 * GPIOs for the requested parts, exactly as layoutProject picks them (the same in both power
 * modes; `opts` is accepted for older callers).
 */
export function allocate(requests: BlockRequest[], board: Board = PICO_2_W, _opts: LayoutOptions = {}): PinChoice[] {
  return plan(requests, board).parts.map((p) => p.choice);
}

export function allocatePins(requests: BlockRequest[], board: Board = PICO_2_W, opts: LayoutOptions = {}): string[] {
  return allocate(requests, board, opts).map((c) => c.gpio);
}

const hole = (row: number, col: Column) => `${row}${col}`;
const at = (row: number, col: Column, label?: string): Endpoint => (label ? { kind: "hole", row, col, label } : { kind: "hole", row, col });
type RailId = "RR+" | "RR-" | "RL+" | "RL-";
const rail = (id: RailId, row: number, board: Board): Endpoint => ({ kind: "rail", rail: id, row, label: id.endsWith("-") ? "GND" : powerOf(board).name });
const railOf = (side: Side, polarity: "+" | "-"): RailId => `R${side}${polarity}` as RailId;

/** GND and supply pins for direct mode, scored like the GPIOs (for the part's side): every GND pin takes one wire before any takes a second (up to wiresPerPin); a GND with aliases (an analog ground) is left out, as in rails mode. */
function directSupply(board: Board, crowd: PinCrowd) {
  const grounds = board.pins.filter((p) => p.type === "ground" && !p.aliases?.length);
  const supply = powerOf(board);
  const free = (p: BoardPin) => crowd.count(p) < wiresPerPin(board);
  return {
    ground(side: Side): BoardPin {
      const p = cheapest(grounds.filter(free), (g) => crowd.cost(g, [], side));
      if (!p) throw new LayoutError(`Direct-to-${board.shortName} power has run out of GND pins for this many parts. Switch to breadboard rails.`);
      crowd.add(p);
      return p;
    },
    power(): BoardPin {
      if (!free(supply)) throw new LayoutError(`Direct-to-${board.shortName} power: the ${board.shortName} has one ${supply.voltage} V output (${board.placement.kind === "beside" ? `the ${supply.name} socket` : `${supply.name}, pin ${supply.phys}`}) with room for ${wiresPerPin(board)} wire${wiresPerPin(board) > 1 ? "s" : ""}, so at most ${wiresPerPin(board)} part${wiresPerPin(board) > 1 ? "s that need" : " that needs"} ${supply.voltage} V (knobs, displays). Switch to breadboard rails for more.`);
      crowd.add(supply);
      return supply;
    },
  };
}

/** Standard E6 resistor values (×1-×100k), the ones every kit has. */
const E6 = [10, 15, 22, 33, 47, 68].flatMap((v) => [1, 10, 100, 1000, 10000].map((m) => v * m)).sort((a, b) => a - b);

/**
 * The LED's series resistor: the smallest E6 value that keeps (board voltage − the LED's forward voltage)
 * ÷ R at or under the board's `ledTargetMa`. Undefined on a board without that target (the Pico: its
 * template's `by` / `default` decide, as before).
 */
function ledResistor(t: LayoutTemplate, req: BlockRequest, board: Board): number | undefined {
  const target = board.electrical.ledTargetMa;
  if (target === undefined) return undefined;
  const led = t.parts.find((p) => p.type === "self");
  const colorProp = led?.props?.color;
  const color = String((colorProp?.request !== undefined ? req.props?.[colorProp.request] : undefined) ?? colorProp?.default ?? "");
  const table = templateOf(req.kind).pack.part.specs?.forwardVoltage as Record<string, number> | undefined;
  const vf = table?.[color];
  if (vf === undefined) return undefined;
  const minOhms = Math.max(0, board.electrical.logicVoltage - vf) / (target / 1000);
  return E6.find((r) => r >= minOhms - 1e-9) ?? E6.at(-1);
}

/**
 * A prop picked by another requested value (layout.json `by`), e.g. the LED resistor's ohms by the
 * LED's color; a value not asked for takes the default of the prop that asks for it.
 */
function byValue(prop: TemplateProp, t: LayoutTemplate, req: BlockRequest, board: Board): string | number | undefined {
  const computed = prop.computed === "ledResistor" ? ledResistor(t, req, board) : undefined;
  if (computed !== undefined) return computed;
  for (const [request, table] of Object.entries(prop.by ?? {})) {
    const asking = t.parts.flatMap((p) => Object.values(p.props ?? {})).find((x) => x.request === request);
    const value = req.props?.[request] ?? asking?.default;
    if (value !== undefined && table[String(value)] !== undefined) return table[String(value)];
  }
  return undefined;
}

/** Which of the parts' ground and supply jumpers go to the rails on the far side of the breadboard. */
type FarRails = Record<"-" | "+", boolean>;
/** In order of preference: the rails next to the board, then one pair across, then both. */
const FAR_RAILS: FarRails[] = [
  { "-": false, "+": false },
  { "-": false, "+": true },
  { "-": true, "+": false },
  { "-": true, "+": true },
];

/**
 * Parts, pins and wires for the requests. Beside the breadboard (the Uno) the parts take GND and the supply
 * from the rails next to the board: short wires, no bridge (owner, 15/12/2026: wires to the other side
 * "make no sense"). Only when those wires would cross others do they go to the far rails, as far as that
 * gives fewer crossings (D4); a part kept from an earlier version keeps its rails.
 */
export function layoutProject(requests: BlockRequest[], board: Board = PICO_2_W, opts: LayoutOptions = {}): Layout {
  if (board.placement.kind !== "beside" || requests.length === 0) return layoutWith(requests, board, opts, { "-": true, "+": true });
  let best: { layout: Layout; crossings: number } | null = null;
  for (const far of FAR_RAILS) {
    const layout = layoutWith(requests, board, opts, far);
    const { crossings } = planCrossings(board, layout.build.wires);
    if (!best || crossings < best.crossings) best = { layout, crossings };
    if (best.crossings === 0) break;
  }
  return best!.layout;
}

function layoutWith(requests: BlockRequest[], board: Board, opts: LayoutOptions, farRails: FarRails): Layout {
  // No parts (e.g. a program that only blinks the board's own LED): just the board, no wires.
  if (requests.length === 0) return { build: { boardId: board.id, parts: [], wires: [], gpioModes: {} }, blocks: [] };
  const { parts: plans, leftOpen } = plan(requests, board);
  const parts: Part[] = [];
  const wires: Wire[] = [];
  const blocks: PlacedBlock[] = [];
  const gpioModes: Build["gpioModes"] = {};
  const counters: Record<string, number> = {};
  // Kept parts keep their names (LED2 stays LED2); new parts are numbered after the highest kept one.
  const keptRefs = new Set([...requests.flatMap((r) => r.place?.refs ?? []), ...(opts.reservedRefs ?? [])]);
  for (const ref of keptRefs) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(ref);
    if (m) counters[m[1]!] = Math.max(counters[m[1]!] ?? 0, Number(m[2]));
  }
  const nextRef = (prefix: string) => {
    let ref: string;
    do ref = `${prefix}${(counters[prefix] = (counters[prefix] ?? 0) + 1)}`;
    while (keptRefs.has(ref));
    return ref;
  };
  // Signal wire colours: kept parts keep theirs; a new part takes the first colour not in use. During a
  // change, colours a part file fixes (a display's SDA/SCL) count as in use too; a new project keeps
  // today's colour order.
  const usedColors = new Set(requests.flatMap((r) => (r.place?.color ? [r.place.color] : [])));
  if (requests.some((r) => r.place)) for (const r of requests) for (const w of templateOf(r.kind).t.wires) if ("pin" in w && w.color) usedColors.add(w.color);
  const signalColor = (req: BlockRequest): string => {
    if (req.place?.color) return req.place.color;
    const free = WIRE_COLORS.signals.find((c) => !usedColors.has(c));
    const c = free ?? WIRE_COLORS.signals[blocks.length % WIRE_COLORS.signals.length]!;
    usedColors.add(c);
    return c;
  };
  // Takes a BoardPin, not a name: several pins share a name (three are called GND on the Uno).
  const atPin = (p: BoardPin): Endpoint => ({ kind: "pico", phys: p.phys, label: p.name });
  const gpioPin = (name: string) => board.pins.find((x) => x.type === "gpio" && x.name === name)!;

  let direct: ReturnType<typeof directSupply> | null = null;
  if (opts.power === "direct" && !powerModes(board).includes("direct")) throw new LayoutError(`The ${board.name} is wired with the breadboard rails only: its GND and 5V sockets are across the board from its signal pins, so direct wires would cross them.`);
  if (opts.power === "direct") {
    // GND/supply wires go where the signal wires aren't.
    const crowd = new PinCrowd(board);
    for (const { choice } of plans) for (const name of [choice.gpio, choice.scl]) if (name) crowd.add(gpioPin(name));
    direct = directSupply(board, crowd);
  }
  // Wires from a part's hole to GND / the supply: to its half's rail (`far`: the rail on the far side of the breadboard), or straight to a board pin in direct mode.
  const toGround = (from: Endpoint, row: number, side: Side, far: boolean): Wire =>
    direct ? { from: atPin(direct.ground(side)), to: from, color: WIRE_COLORS.gnd } : { from, to: rail(railOf(far ? otherSide(board) : side, "-"), row, board), color: WIRE_COLORS.gnd };
  const toPower = (from: Endpoint, row: number, side: Side, far: boolean): Wire =>
    direct ? { from: atPin(direct.power()), to: from, color: WIRE_COLORS.power } : { from, to: rail(railOf(far ? otherSide(board) : side, "+"), row, board), color: WIRE_COLORS.power };
  // The jumpers that end on the far-side rails: those rails are fed by a bridge below the last part (see below).
  const farUsed = { "-": false, "+": false };
  const partWires: Wire[] = [];

  requests.forEach((req, i) => {
    const { t, pinName, pin } = templateOf(req.kind);
    const { choice, side, rows } = plans[i]!;
    const [r, end] = rows;
    // The template is drawn for the right half; on the left half every column is mirrored.
    const col = (c: Column) => (side === "L" ? MIRROR[c] : c);
    const color = signalColor(req);

    // Parts, each with the next free designator for its prefix (LED1, R1, ...); a kept part's own names.
    const refOf = new Map<string, string>();
    if (req.place) {
      // place.refs = [main, then the other parts in template order], as PlacedBlock.refs.
      const order = [t.main, ...t.parts.filter((p) => p.ref !== t.main).map((p) => p.ref)];
      order.forEach((tref, k) => {
        if (req.place!.refs[k]) refOf.set(tref, req.place!.refs[k]!);
      });
    }
    for (const tp of t.parts) {
      const ref = refOf.get(tp.ref) ?? nextRef(tp.ref);
      refOf.set(tp.ref, ref);
      const legs = board.placement.kind === "beside" && tp.besideLegs ? tp.besideLegs : tp.legs;
      const part: Part = { ref, type: tp.type === "self" ? templateOf(req.kind).pack.part.id : tp.type, legs: Object.fromEntries(Object.entries(legs).map(([leg, [dr, c]]) => [leg, hole(r + dr, col(c))])) };
      if (tp.props) part.props = Object.fromEntries(Object.entries(tp.props).map(([k, v]) => [k, (v.request !== undefined ? req.props?.[v.request] : undefined) ?? byValue(v, t, req, board) ?? v.default]));
      parts.push(part);
    }
    // A wire with a `far` column, on the half next to a board beside the breadboard, can start there and end on the far rail (layoutProject decides).
    const end_ = ([dr, c, label]: TemplateHole, sign: "-" | "+" | null, farCol?: Column) => {
      const [ref, leg] = label.split(".");
      const wanted = sign !== null && (req.place?.far ?? farRails)[sign];
      const far = !direct && wanted && farCol !== undefined && board.placement.kind === "beside" && side === homeSide(board);
      return { endpoint: at(r + dr, col(far ? farCol : c), `${refOf.get(ref!)}.${leg}`), row: r + dr, far };
    };
    const pinGpio = (name: string) => (name === `${pinName}.scl` ? choice.scl! : choice.gpio);
    for (const w of t.wires) {
      if ("ground" in w) {
        const e = end_(w.ground, "-", w.far);
        if (e.far) farUsed["-"] = true;
        partWires.push(toGround(e.endpoint, e.row, side, e.far));
      } else if ("power" in w) {
        const e = end_(w.power, "+", w.far);
        if (e.far) farUsed["+"] = true;
        partWires.push(toPower(e.endpoint, e.row, side, e.far));
      } else partWires.push({ from: atPin(gpioPin(pinGpio(w.pin))), to: end_(w.to, null).endpoint, color: w.color ?? color });
    }

    const refs = [refOf.get(t.main)!, ...t.parts.filter((p) => p.ref !== t.main).map((p) => refOf.get(p.ref)!)];
    if (pin.need === "i2c-pair") {
      const bus = choice.bus!;
      gpioModes[choice.gpio] = `i2c${bus}_sda`;
      gpioModes[choice.scl!] = `i2c${bus}_scl`;
      blocks.push({ kind: req.kind, ref: refs[0]!, refs, gpio: choice.gpio, mode: `i2c${bus}_sda`, scl: choice.scl!, bus, rows: [r, end], side });
    } else {
      gpioModes[choice.gpio] = pin.mode!;
      blocks.push({ kind: req.kind, ref: refs[0]!, refs, gpio: choice.gpio, mode: pin.mode!, rows: [r, end], side });
    }
  });

  // Beside the breadboard (the Uno): the rail feeds and bridges go where they cross the fewest wires (a score,
  // never a ban), counted on the wires as the scene draws them (planEnds + lanes.ts).
  if (!direct && board.placement.kind === "beside") wires.push(...besideFeeds(board, partWires, { home: homeSide(board), other: otherSide(board), leftOpen, farUsed, needsSupply: requests.some((r) => needsPower(templateOf(r.kind).t)), rail: (id, row) => rail(id, row, board), atPin }));
  // Rails: the first half's rails are fed from a GND pin and, when a part takes the supply, the supply pin; the other half's − rail from another GND pin, its + rail by a bridge from the first half's.
  else if (!direct) {
    const home = homeSide(board);
    const other = otherSide(board);
    const usesRail = (id: RailId) => partWires.some((w) => [w.from, w.to].some((e) => e.kind === "rail" && e.rail === id));
    const gndHome = topGround(board, home);
    const supply = powerOf(board);
    // With far-rail jumpers, GND comes in before the first part: from the GND socket nearest that end into the near rail, with the bridge across right beside it, so no pin wire passes over either.
    // The first row any part's body reaches (a module's board can overhang its legs).
    const firstRow = Math.min(BREADBOARD.rows, ...plans.map((p, i) => p.rows[0] - (templateOf(requests[i]!.kind).t.reach?.[0] ?? 0)));
    const beforeParts = farUsed["-"] && firstRow >= 4;
    const grounds = board.pins.filter((p) => p.type === "ground" && !p.aliases?.length);
    const gndFeed = beforeParts ? [...grounds].sort((a, b) => feedRow(board, a) - feedRow(board, b))[0]! : gndHome;
    const gndRow = beforeParts ? 1 : feedRow(board, gndHome);
    const bridgeRow = (offset: number) => (beforeParts ? 2 + offset : BREADBOARD.rows - offset);
    wires.push({ from: atPin(gndFeed), to: rail(railOf(home, "-"), gndRow, board), color: WIRE_COLORS.gnd });
    const needsSupply = requests.some((r) => needsPower(templateOf(r.kind).t));
    const supplyRow = feedRow(board, supply);
    if (needsSupply) wires.push({ from: atPin(supply), to: rail(railOf(home, "+"), supplyRow, board), color: WIRE_COLORS.power });
    if (farUsed["-"]) wires.push({ from: rail(railOf(home, "-"), bridgeRow(0), board), to: rail(railOf(other, "-"), bridgeRow(0), board), color: WIRE_COLORS.gnd });
    else if (leftOpen) {
      const gndOther = topGround(board, other);
      wires.push({ from: atPin(gndOther), to: rail(railOf(other, "-"), feedRow(board, gndOther), board), color: WIRE_COLORS.gnd });
    }
    if (farUsed["+"]) wires.push({ from: rail(railOf(home, "+"), bridgeRow(farUsed["-"] ? 2 : 0), board), to: rail(railOf(other, "+"), bridgeRow(farUsed["-"] ? 2 : 0), board), color: WIRE_COLORS.power });
    else if (needsSupply && usesRail(railOf(other, "+"))) wires.push({ from: rail(railOf(home, "+"), BREADBOARD.rows, board), to: rail(railOf(other, "+"), BREADBOARD.rows, board), color: WIRE_COLORS.power });
  }
  wires.push(...partWires);
  const build: Build = { boardId: board.id, parts, wires, gpioModes };
  // Beside the breadboard (the Uno): parts that together draw more than the chip allows (all outputs on) are
  // refused here, so the engine never hands out a circuit the validator rejects (E016 port groups, E019 per pin).
  if (board.placement.kind === "beside") {
    const overload = validateBuild(build).issues.find((i) => i.code === "E016" || i.code === "E019");
    if (overload) throw new LayoutError(`These parts together can draw more current than the ${board.name} allows: ${overload.message}`);
  }
  return { build, blocks };
}

/**
 * M9 (project changes): marks which parts of a new plan are parts of the old layout, so they stay
 * exactly where they were (pins, holes, names, wire colour). A request matches an old block of the
 * same kind: first one on the pin the request names, then one with the same settings (an LED's
 * colour), then the others of that kind in their old order.
 * A request that names a different pin than every old block of its kind is placed fresh (the user
 * asked to move it). Old blocks nobody matches are the removed parts.
 */
export function stableRequests(old: Layout, requests: BlockRequest[]): BlockRequest[] {
  const taken = new Set<number>();
  // A block's settings as the layout made them: its parts' props, e.g. { color: "red" }.
  const propsOf = (b: PlacedBlock) => JSON.stringify(Object.fromEntries(old.build.parts.filter((x) => b.refs.includes(x.ref)).flatMap((x) => Object.entries(x.props ?? {})).sort()));
  const sameProps = (req: BlockRequest, b: PlacedBlock) => !req.props || JSON.stringify(Object.entries(req.props).sort()) === JSON.stringify(Object.entries(JSON.parse(propsOf(b)) as Record<string, unknown>).filter(([k]) => k in req.props!).sort());
  const colorOf = (b: PlacedBlock): string | undefined =>
    old.build.wires.find((w) => w.from.kind === "pico" && w.from.label === b.gpio && w.to.kind === "hole" && b.refs.some((r) => w.to.kind === "hole" && w.to.label?.startsWith(`${r}.`)))?.color;
  // Beside the breadboard (the Uno): the rails the part's jumpers are in, so a change doesn't move them.
  const board = getBoard(old.build.boardId);
  const farOf = (b: PlacedBlock): { far?: FarRails } => {
    if (board?.placement.kind !== "beside") return {};
    const rails = old.build.wires.flatMap((w) => {
      const [h, r] = w.from.kind === "hole" ? [w.from, w.to] : [w.to, w.from];
      return h.kind === "hole" && r.kind === "rail" && b.refs.some((ref) => h.label?.startsWith(`${ref}.`)) ? [r.rail] : [];
    });
    const other = otherSide(board);
    return { far: { "-": rails.includes(railOf(other, "-")), "+": rails.includes(railOf(other, "+")) } };
  };
  const keep = (req: BlockRequest, i: number): BlockRequest => {
    taken.add(i);
    const b = old.blocks[i]!;
    const color = colorOf(b);
    return { ...req, pin: b.gpio, place: { side: b.side, rows: b.rows, refs: b.refs, ...(color ? { color } : {}), ...farOf(b) } };
  };
  const out: (BlockRequest | null)[] = requests.map(() => null);
  // Pass 1: same kind on the pin the request names.
  requests.forEach((req, k) => {
    if (!req.pin) return;
    const i = old.blocks.findIndex((b, j) => !taken.has(j) && b.kind === req.kind && b.gpio === req.pin!.toUpperCase());
    if (i >= 0) out[k] = keep(req, i);
  });
  // Pass 2: requests without a pin, on a block of their kind with the same settings.
  requests.forEach((req, k) => {
    if (out[k] || req.pin || !req.props) return;
    const i = old.blocks.findIndex((b, j) => !taken.has(j) && b.kind === req.kind && sameProps(req, b));
    if (i >= 0) out[k] = keep(req, i);
  });
  // Pass 3: requests without a pin take the remaining old blocks of their kind, in old order.
  requests.forEach((req, k) => {
    if (out[k] || req.pin) return;
    const i = old.blocks.findIndex((b, j) => !taken.has(j) && b.kind === req.kind);
    if (i >= 0) out[k] = keep(req, i);
  });
  return requests.map((req, k) => out[k] ?? req);
}
