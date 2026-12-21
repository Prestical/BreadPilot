import { expect, it } from "vitest";
import { detailedCylinder } from "../src/scene/detail";

it("clips only the cathode side of the flange, leaving room for the 5 mm lens", () => {
  const rim = detailedCylinder(2.95, 2.95, 1, 48, "flat");
  rim.computeBoundingBox();
  expect(rim.boundingBox!.max.z).toBeCloseTo(2.5);
  expect(rim.boundingBox!.min.z).toBeCloseTo(-2.95);
  expect(rim.boundingBox!.max.x).toBeCloseTo(2.95);
  rim.dispose();
});

it("alternates the 18 spline teeth with grooves on both ends of the shaft", () => {
  const shaft = detailedCylinder(1.8, 1.8, 6.5, 36, "splines");
  const p = shaft.getAttribute("position");
  for (const start of [0, 37]) {
    for (let i = 0; i <= 36; i++) {
      expect(Math.hypot(p.getX(start + i), p.getZ(start + i))).toBeCloseTo(i % 2 ? 1.602 : 1.8);
    }
  }
  shaft.dispose();
});
