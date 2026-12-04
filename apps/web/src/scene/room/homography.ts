// M20 20.1 (user, 28/11/2026: the whiteboard's text was glitchy while the camera moved): the CSS
// transform that maps a w × h element exactly onto four points on screen, perspective included, so
// the text sits on the 3D whiteboard however the camera looks at it (pure, unit-tested).

export type Pt = [number, number];

/**
 * matrix3d() taking the element's corners (0,0), (w,0), (w,h), (0,h) to `quad` (same order: top-left,
 * top-right, bottom-right, bottom-left). Use with transform-origin 0 0. Null when the quad is
 * degenerate (e.g. seen edge-on).
 */
export function quadTransform(w: number, h: number, quad: [Pt, Pt, Pt, Pt]): string | null {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  // Unit square → quad (Heckbert's projective mapping).
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  let g = 0;
  let k = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-12) return null;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    k = (dx1 * dy3 - dx3 * dy1) / det;
  }
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + k * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + k * y3;
  const f = y0;
  // Squashed to a line or a point: nothing readable to show.
  if (Math.abs(a * e - b * d) < 1e-6) return null;
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, c, f, 0, 1];
  if (!m.every(Number.isFinite)) return null;
  return `matrix3d(${m.map((v) => +v.toPrecision(10)).join(",")})`;
}

/** Where quadTransform's matrix puts an element point (for tests). */
export function applyQuad(matrix: string, x: number, y: number): Pt {
  const m = matrix.slice(9, -1).split(",").map(Number);
  const X = m[0]! * x + m[4]! * y + m[12]!;
  const Y = m[1]! * x + m[5]! * y + m[13]!;
  const W = m[3]! * x + m[7]! * y + m[15]!;
  return [X / W, Y / W];
}

