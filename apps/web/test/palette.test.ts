// M20 20.1.1: the room's palette and lighting rig (scene/room/palette.ts).
import { describe, expect, it } from "vitest";
import { BUILD, kelvin, LEARN, lightRig } from "../src/scene/room/palette";

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe("room palette and lighting", () => {
  it("uses the art direction's colours", () => {
    expect(LEARN).toEqual({ walls: "#e8e5dd", wood: "#c5a47e", accent: "#648e7c", board: "#f4f4ee", metal: "#424a47" });
    expect(BUILD).toEqual({ graphite: "#252b36", metal: "#3d4655", violet: "#7864e8", cyan: "#52cbd4", mat: "#34745d" });
  });

  it("turns colour temperatures into the expected tints", () => {
    expect(kelvin(6600)).toMatch(/^#ff/);
    const warm = rgb(kelvin(3500));
    const cool = rgb(kelvin(9000));
    expect(warm[0]! - warm[2]!).toBeGreaterThan(60); // warm: red over blue
    expect(cool[2]! - cool[0]!).toBeGreaterThan(20); // cool: blue over red
    expect(kelvin(4500)).toBe(kelvin(4500));
  });

  it("lights the electronics with near-neutral light (true component colours)", () => {
    const [r, g, b] = rgb(lightRig().key.color);
    // A warm-neutral white: no channel far below the others.
    expect(Math.min(r!, g!, b!) / Math.max(r!, g!, b!)).toBeGreaterThan(0.7);
  });

  it("the key light is the strongest: shadows have one clear direction", () => {
    const rig = lightRig();
    expect(rig.key.intensity).toBeGreaterThan(rig.fill.intensity * 3);
    expect(rig.key.intensity).toBeGreaterThan(rig.hemisphere.intensity * 3);
  });
});
