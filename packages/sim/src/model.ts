// The circuit model and the preview's pure helpers, without the MicroPython runner (no WebAssembly):
// for pages that need numbers from the circuit (lesson text values such as {current:LED1}) and for the
// app's run state (what the 3D room shows while a program runs). The runner itself is ./browser.
export { electricalModel, type ElectricalModel } from "./circuit";
export { applyEvents, emptyPreview, framePixels, inputSlots, ledFullMa, MAX_PRINTS, type InputSlot, type PreviewState } from "./preview";
export { endOf } from "./trace";
export type { SimError, SimEvent } from "./trace";
