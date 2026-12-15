// The Arduino IDE's sketch step (M22 U5): an .ino becomes C++ by adding `#include <Arduino.h>` and a prototype for each function, with `#line` marks so errors point at the learner's own lines.

/** The source with comments, strings, character literals and preprocessor lines blanked out (newlines kept), so braces and names can be scanned safely. */
export function blankOut(src: string): string {
  const out = src.split("");
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let lineStart = true;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      blank(i, Math.min(k + 1, src.length));
      i = k + 1;
    } else if (c === "#" && lineStart) {
      // A preprocessor line, with its backslash continuations.
      let k = i;
      while (k < src.length && !(src[k] === "\n" && src[k - 1] !== "\\")) k++;
      blank(i, k);
      i = k;
    } else {
      if (c === "\n") lineStart = true;
      else if (c !== " " && c !== "\t" && c !== "\r") lineStart = false;
      i++;
    }
    if (c !== "\n" && c !== " " && c !== "\t" && c !== "\r" && c !== "#") lineStart = false;
  }
  return out.join("");
}

/** A function defined at the top level of the sketch. */
export interface SketchFunction {
  name: string;
  /** The prototype to declare, e.g. `void blinkTwice(int ms);`. */
  prototype: string;
  /** The 1-based line where the definition starts. */
  line: number;
}

const NOT_FUNCTIONS = new Set(["if", "for", "while", "switch", "return", "sizeof", "catch"]);

const HEADER = /^\s*([\s\S]*?)\b([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(const\s*)?$/;
const isHeader = (m: RegExpExecArray | null): m is RegExpExecArray =>
  !!m && !!m[1]!.trim() && !NOT_FUNCTIONS.has(m[2]!) && !/[=:<>]|\btemplate\b|\b(class|struct|union|enum|namespace)\b/.test(m[1]!) && !m[3]!.includes("=");

/** Top-level function definitions in the order they appear, each with `declared` when a top-level prototype comes before it; methods, templates, and functions with default arguments are left out (they get no prototype). */
export function sketchFunctions(src: string): (SketchFunction & { declared: boolean })[] {
  const b = blankOut(src);
  const found: (SketchFunction & { declared: boolean })[] = [];
  const declared = new Set<string>();
  let depth = 0;
  let paren = 0;
  let start = 0; // where the current top-level declaration begins
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === "(") paren++;
    else if (c === ")") paren--;
    else if (c === ";" && depth === 0 && paren === 0) {
      const m = HEADER.exec(b.slice(start, i));
      if (isHeader(m)) declared.add(m[2]!);
      start = i + 1;
    }
    else if (c === "{") {
      if (depth === 0 && paren === 0) {
        const head = b.slice(start, i);
        const m = HEADER.exec(head);
        if (isHeader(m)) {
          const lead = head.length - head.trimStart().length;
          const line = src.slice(0, start + lead).split("\n").length;
          const text = src.slice(start + lead, i).replace(/\s+/g, " ").trim();
          found.push({ name: m[2]!, prototype: `${text};`, line, declared: declared.has(m[2]!) });
        }
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0 && paren === 0) start = i + 1;
    }
  }
  return found;
}

/** The C++ file compiled for a sketch: Arduino.h, the sketch's lines unchanged, and prototypes for its functions placed before the first definition (as arduino-cli does). */
export function sketchToCpp(src: string, file = "sketch.ino"): string {
  const fns = sketchFunctions(src);
  // A function already declared before its definition needs no second prototype.
  const fresh = fns.filter((f) => !f.declared);
  const lines = src.split("\n");
  const at = fns[0]?.line ?? lines.length + 1;
  const mark = (n: number) => `#line ${n} "${file}"`;
  const out = ["#include <Arduino.h>", mark(1), ...lines.slice(0, at - 1)];
  if (fresh.length) {
    for (const f of fresh) out.push(mark(f.line), f.prototype);
  }
  out.push(mark(at), ...lines.slice(at - 1));
  return out.join("\n") + "\n";
}
