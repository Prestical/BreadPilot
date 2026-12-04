// 20.6a: a running program in the 3D room (src/scene/live.ts).
import { describe, expect, it } from "vitest";
import { emptyPreview } from "@breadpilot/sim/model";
import { level, liveFrom, SCREEN_H, SCREEN_W, screenRgba } from "../src/scene/live";

// One lit pixel at (x 0, y 0) and one at (x 5, y 9), as the display's MONO_VLSB buffer, base64.
function frame(): string {
  const buf = new Uint8Array(128 * 8);
  buf[0] = 1; // page 0, column 0, bit 0 = y 0
  buf[128 * 1 + 5] = 1 << 1; // page 1 (y 8-15), column 5, bit 1 = y 9
  return btoa(String.fromCharCode(...buf));
}

describe("LED brightness in 3D", () => {
  it("is the current over the full-on current, in steps of 1/8", () => {
    const s = { ...emptyPreview(), leds: { LED1: 3.9, LED2: 1.0, LED3: 0 } };
    const v = liveFrom(s, { LED1: 3.9, LED2: 3.9, LED3: 3.9 }, "learn");
    expect(v.leds).toEqual({ LED1: 1, LED2: level(1 / 3.9), LED3: 0 });
    expect(v.leds.LED2).toBe(0.25);
  });

  it("an unchanged view is the same object (no redraw); a change is a new one", () => {
    const s = { ...emptyPreview(), leds: { LED1: 3.9 }, frames: { OLED1: frame() } };
    const a = liveFrom(s, { LED1: 3.9 }, "learn");
    // Tiny jitter in a PWM average stays on the same step.
    const b = liveFrom({ ...s, leds: { LED1: 3.85 } }, { LED1: 3.9 }, "learn", a);
    expect(b).toBe(a);
    const c = liveFrom({ ...s, leds: { LED1: 0 } }, { LED1: 3.9 }, "learn", a);
    expect(c).not.toBe(a);
    // The screen's picture didn't change: its pixel array is kept, not decoded again.
    expect(c.screens.OLED1).toBe(a.screens.OLED1);
  });

  it("knows which table it runs on", () => {
    expect(liveFrom(emptyPreview(), {}, "build").area).toBe("build");
  });
});

describe("the screen in 3D", () => {
  it("decodes the display's picture into pixels", () => {
    const v = liveFrom({ ...emptyPreview(), frames: { OLED1: frame() } }, {}, "learn");
    const px = v.screens.OLED1!;
    expect(px.length).toBe(SCREEN_W * SCREEN_H);
    expect(px[0]).toBe(1);
    expect(px[9 * SCREEN_W + 5]).toBe(1);
    expect(px.reduce((n, x) => n + x, 0)).toBe(2);
  });

  it("turns the picture so its row 0 lies next to the module's pin header", () => {
    const px = new Uint8Array(SCREEN_W * SCREEN_H);
    px[0] = 1; // the picture's top-left pixel
    const rgba = screenRgba(px);
    const at = (row: number, col: number) => rgba[(row * SCREEN_W + col) * 4]!;
    expect(at(0, SCREEN_W - 1)).toBeGreaterThan(200);
    expect(at(SCREEN_H - 1, 0)).toBeLessThan(20);
    expect(at(0, 0)).toBeLessThan(20);
  });
});
