// 20.6a: using a running circuit in 3D (src/scene/PartInput.tsx helpers, src/run/runStore.ts).
import { describe, expect, it } from "vitest";
import { layoutProject, PICO_2_W } from "@breadpilot/circuit-core";
import { electricalModel, inputSlots } from "@breadpilot/sim/model";
import { flipped, KNOB_DRAG_PX, knobAfterDrag } from "../src/scene/PartInput";
import { isPhysical } from "../src/run/runStore";
import { controlsFor } from "../src/steps/tryControls";
import { viewFor, viewOf } from "../src/scene/room/layout";

const controlsOf = (req: Parameters<typeof layoutProject>[0]) => {
  const { build } = layoutProject(req, PICO_2_W);
  const model = electricalModel(build);
  return controlsFor(inputSlots(model), build, model);
};

describe("which inputs are used on the 3D parts", () => {
  it("buttons, slide switches, tilt switches and knobs on the part; sensors in the run bar", () => {
    const cs = controlsOf([{ kind: "button" }, { kind: "pot" }, { kind: "dht11" }, { kind: "slide-switch" }, { kind: "tilt" }]);
    const by = (ref: string) => cs.filter((c) => c.ref === ref);
    expect(by("BTN1").every(isPhysical)).toBe(true);
    expect(by("POT1").every(isPhysical)).toBe(true);
    expect(cs.filter((c) => c.ref.startsWith("SW") || c.ref.startsWith("TILT")).every(isPhysical)).toBe(true);
    expect(by("DHT1").length).toBeGreaterThan(0);
    expect(by("DHT1").some(isPhysical)).toBe(false);
  });
});

describe("turning a knob and flipping a switch in 3D", () => {
  const knob = { min: 0, max: 1 };
  it("dragging up turns a knob up, down turns it down, within its range", () => {
    expect(knobAfterDrag(knob, 0.5, -KNOB_DRAG_PX / 2)).toBeCloseTo(1);
    expect(knobAfterDrag(knob, 0.5, KNOB_DRAG_PX / 4)).toBeCloseTo(0.25);
    expect(knobAfterDrag(knob, 0.9, -KNOB_DRAG_PX)).toBe(1);
    expect(knobAfterDrag(knob, 0.1, KNOB_DRAG_PX)).toBe(0);
  });

  it("a click flips a switch between its two positions", () => {
    const sw = { value: 0, options: [{ label: "Side 1", value: 0 }, { label: "Side 2", value: 1 }] as [{ label: string; value: number }, { label: string; value: number }] };
    expect(flipped(sw, 0)).toBe(1);
    expect(flipped(sw, 1)).toBe(0);
  });
});

describe("the camera while a program runs", () => {
  it("looks down on the table it runs on, almost straight from above", () => {
    expect(viewFor("learn", "board", true)).toBe("learn-top");
    expect(viewFor("build", "table", true)).toBe("build-top");
    expect(viewFor("learn", "board")).toBe("learn-board");
    for (const id of ["learn-top", "build-top"] as const) {
      const v = viewOf(id);
      const [dx, dy, dz] = [v.pos[0] - v.target[0], v.pos[1] - v.target[1], v.pos[2] - v.target[2]];
      const tilt = Math.atan2(Math.hypot(dx, dz), dy);
      expect(tilt).toBeLessThan(0.25); // under ~14° from straight down
      expect(dy).toBeGreaterThan(200); // high enough for the whole board
    }
  });
});
