// 20.2c: named moments (arrival, shadow redraw, warm-up, board repaint) kept for the performance
// probe, so a slow frame in the report can say what happened just before it. A small ring buffer:
// cheap enough to leave on.
export interface PerfMark {
  name: string;
  t: number;
}

const marks: PerfMark[] = [];

export function perfMark(name: string): void {
  marks.push({ name, t: performance.now() });
  if (marks.length > 200) marks.shift();
}

/** Marks between two times (ms, performance.now()). */
export function marksBetween(from: number, to: number): string[] {
  return marks.filter((m) => m.t > from && m.t <= to).map((m) => m.name);
}
