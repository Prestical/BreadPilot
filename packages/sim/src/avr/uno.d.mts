// Types for uno.mjs (plain JavaScript so a worker thread or a browser Web Worker can run it).
import type { CPU } from "avr8js";
import type { PinState } from "../solver.mjs";

export const UNO_HZ: number;
export function loadHex(hex: string): Uint16Array;

/** A board pin on a port bit, from the board file. */
export interface AvrPin {
  name: string;
  gpio: number;
  port: string;
}
export interface AvrPinOn extends AvrPin {
  letter: "B" | "C" | "D";
  bit: number;
}
export interface UnoHandlers {
  change?: (pin: AvrPinOn, state: PinState, us: number) => void;
  /** A PIN register read; `bits` are the pins the program tests, or null when the code doesn't show them. */
  read?: (letter: string, us: number, bits: number | null) => void;
  adc?: (channel: number, us: number) => number;
  serial?: (byte: number, us: number) => void;
}
export interface Uno {
  cpu: CPU;
  now(): number;
  states(): Map<string, PinState>;
  setInput(name: string, high: boolean | number): void;
  pinsOn(letter: string): AvrPinOn[];
  pin(letter: string, bit: number): AvrPinOn | undefined;
  runUntil(us: number): void;
}
export function createUno(hex: string, pins: AvrPin[], on?: UnoHandlers): Uno;
