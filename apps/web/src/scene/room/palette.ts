// M20 20.1.1: the room's colours and its lighting rig, as data (pure, unit-tested).
//
// Colours come from the art direction (user, 28/11/2026): Learn calm and approachable, Build modern
// and technical. The room looks the same in both app themes, colours and lights (user, 28/11/2026:
// the light theme's room for both); the theme changes only the UI. Electronics are lit with
// near-neutral light,
// so resistor bands and wire colours stay true; coloured light is only decoration on the build
// workstation's edges (emissive strips, no coloured light sources).

export const LEARN = {
  walls: "#e8e5dd",
  wood: "#c5a47e",
  accent: "#648e7c",
  board: "#f4f4ee",
  metal: "#424a47",
};

export const BUILD = {
  graphite: "#252b36",
  metal: "#3d4655",
  violet: "#7864e8",
  cyan: "#52cbd4",
  mat: "#34745d",
};

/** Supporting colours (floor, ceiling, trims) chosen to sit with both palettes. */
export const ROOM_COLORS = {
  floor: "#8f7458",
  ceiling: "#f1efe9",
  skirting: "#d2ccc0",
  frame: "#b9bec4",
  windowFrame: "#e9e7e1",
  shelf: "#b8966f",
  pegboard: "#d8c3a0",
  cabinet: "#5d6b66",
  drawer: "#dfe3e1",
  handle: "#2f3634",
  label: "#fbfaf5",
};

/** Kelvin to an sRGB hex (Tanner Helland's fit, good to a few % in 1000-12000 K). */
export function kelvin(k: number): string {
  const t = k / 100;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, "0")).join("")}`;
}

export interface LightRig {
  /** Sky / ground light that fills shadows without flattening the room. */
  hemisphere: { sky: string; ground: string; intensity: number };
  /** What shiny metal reflects. */
  environment: number;
  /** Each table's key light (the ceiling panel above it): the one that casts the table's shadows. */
  key: { color: string; intensity: number };
  /** Each table's fill, from the other side, weaker, no shadows. */
  fill: { color: string; intensity: number };
  /** Daylight through the window (day) or the dim evening sky (dark): lights the walls. */
  window: { color: string; intensity: number; glass: string; glow: number };
  /** The learning table's desk lamp (a warm practical light) and its bulb's glow. */
  lamp: { color: string; intensity: number; glow: number };
  /** Ceiling panels' glow (on in the evening, softly lit by day). */
  ceilingGlow: number;
  /** Walls and the whiteboard: a little of their own colour so faces turned from the lights aren't grey. */
  surfaceGlow: number;
  /** The build workstation's LED strips. */
  accentGlow: number;
}

/** The room's lighting: a bright daytime workshop, the same in the light and the dark app theme. */
export function lightRig(): LightRig {
  return {
    hemisphere: { sky: kelvin(6500), ground: "#8a7f72", intensity: 0.85 },
    environment: 0.5,
    key: { color: kelvin(4600), intensity: 2.6 },
    fill: { color: kelvin(6200), intensity: 0.5 },
    window: { color: kelvin(6000), intensity: 1.3, glass: "#dfeefb", glow: 1.1 },
    lamp: { color: kelvin(3900), intensity: 0.35, glow: 0.6 },
    ceilingGlow: 0.35,
    surfaceGlow: 0.42,
    accentGlow: 1.2,
  };
}
