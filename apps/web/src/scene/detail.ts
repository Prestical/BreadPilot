import { CylinderGeometry } from "three";

/** Local +Z is the LED cathode. Alternate shaft vertices form real splines. */
export function detailedCylinder(top: number, bottom: number, height: number, sides: number, detail: "flat" | "splines") {
  const geometry = new CylinderGeometry(top, bottom, height, sides);
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    if (detail === "flat") {
      p.setZ(i, Math.min(z, 2.5));
    } else {
      const index = Math.round(Math.atan2(x, z) * sides / (2 * Math.PI));
      if (index % 2) p.setXYZ(i, x * 0.89, p.getY(i), z * 0.89);
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}
