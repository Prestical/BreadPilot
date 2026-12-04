// 20.6a: a running program shown in the 3D room. Try it's live state (LED currents, display
// pictures) becomes what the table draws: each LED's brightness and each screen's pixels, for the
// area the program runs on. Pure, unit-tested.
import { framePixels, type PreviewState } from "@breadpilot/sim/model";
import type { AreaId } from "./room/layout";

export interface LiveView {
  /** The table the program runs on: the learning table (lessons) or the build table (Build). */
  area: AreaId;
  /** LED ref → brightness 0-1, in steps of 1/8 (few redraws for small flicker). */
  leds: Record<string, number>;
  /** Display ref → 128 × 64 pixels (1 = on). */
  screens: Record<string, Uint8Array>;
  /** The encoded pictures the pixels came from, so an unchanged picture isn't decoded again. */
  src: Record<string, string>;
}

/** Brightness steps: enough to see dimming, few enough that a PWM average's jitter doesn't redraw. */
export const LEVELS = 8;
export const level = (b: number) => Math.round(Math.max(0, Math.min(1, b)) * LEVELS) / LEVELS;

/**
 * The 3D view of a preview state. `prev` is the last view: unchanged screens keep their arrays and
 * an unchanged result is `prev` itself, so the scene redraws only when something it shows changed.
 */
export function liveFrom(state: PreviewState, ledFull: Record<string, number>, area: AreaId, prev: LiveView | null = null): LiveView {
  const leds: Record<string, number> = {};
  for (const [ref, ma] of Object.entries(state.leds)) {
    const full = ledFull[ref];
    leds[ref] = level(!ma ? 0 : full && full > 0 ? ma / full : 1);
  }
  const screens: Record<string, Uint8Array> = {};
  const same = prev && prev.area === area ? prev : null;
  for (const [ref, b64] of Object.entries(state.frames)) screens[ref] = same?.src[ref] === b64 ? same.screens[ref]! : framePixels(b64);
  const next: LiveView = { area, leds, screens, src: { ...state.frames } };
  if (prev && sameView(prev, next)) return prev;
  return next;
}

export function sameView(a: LiveView, b: LiveView): boolean {
  if (a.area !== b.area) return false;
  const ka = Object.keys(a.leds);
  if (ka.length !== Object.keys(b.leds).length || ka.some((k) => a.leds[k] !== b.leds[k])) return false;
  const sa = Object.keys(a.screens);
  return sa.length === Object.keys(b.screens).length && sa.every((k) => a.screens[k] === b.screens[k]);
}

/** The OLED's pixel colour (the usual 1.3" module glows white-blue). */
const PIXEL_ON = [214, 236, 255, 255] as const;
const PIXEL_OFF = [6, 8, 14, 255] as const;
export const SCREEN_W = 128;
export const SCREEN_H = 64;

/**
 * The picture's pixels as RGBA for the 3D screen. The module lies with its pin header along one
 * side (shapes.ts oled): the display's row 0 is next to the header, as on the real module, which
 * with the screen plane's turn means the texture holds the picture turned half round: texture row
 * r, column c = picture row r, column 127 - c (a DataTexture's first row is its bottom).
 */
export function screenRgba(pixels: ArrayLike<number>, out: Uint8Array = new Uint8Array(SCREEN_W * SCREEN_H * 4)): Uint8Array {
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      const c = pixels[y * SCREEN_W + x] ? PIXEL_ON : PIXEL_OFF;
      const i = (y * SCREEN_W + (SCREEN_W - 1 - x)) * 4;
      out[i] = c[0];
      out[i + 1] = c[1];
      out[i + 2] = c[2];
      out[i + 3] = c[3];
    }
  }
  return out;
}
