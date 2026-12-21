import { describe, expect, it } from "vitest";
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from "three";
import { PICO_2_W } from "@breadpilot/circuit-core";
import { hardware, picoHoles, picoSubstrate } from "../src/scene/BoardHardware";
import { PICO } from "../src/scene/coords";

function probe(geometries: BufferGeometry[]) {
  const m = new MeshBasicMaterial({ side: DoubleSide });
  const meshes = geometries.map((g) => new Mesh(g, m));
  return (x: number, z: number) =>
    new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0)).intersectObjects(meshes, false)[0]?.point.y;
}

describe("the Pico 2 W's hardware in local millimetres", () => {
  it("leaves the Pico mounting holes, antenna slots and 40 edge notches open", () => {
    const top = probe([picoSubstrate(), ...hardware()]);
    for (const [x, z] of picoHoles) expect(top(x, z)).toBeUndefined();
    for (const x of [-2, 2]) expect(top(x, 19)).toBeUndefined();
    for (const pin of PICO_2_W.pins) {
      const [x, , z] = PICO.pinPos(pin.phys);
      expect(top(Math.sign(x) * 10.38, z - PICO.centerZ)).toBeUndefined();
      expect(top(x, z - PICO.centerZ)).toBeCloseTo(0.66);
    }
  });
  it("batches the hardware in at most three finite meshes", () => {
    const groups = hardware();
    expect(groups.length).toBeLessThanOrEqual(3);
    for (const g of groups) {
      for (const attr of ["position", "color", "normal"]) expect(g.getAttribute(attr).array.every(Number.isFinite)).toBe(true);
    }
  });
});
