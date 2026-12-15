import { blankOut } from "./sketch";

// Compiler and linker messages turned into problems at the sketch's own lines; each gets a key (for a plain-words message) and the compiler's text is kept.

export interface CompileProblem {
  severity: "error" | "warning";
  /** A stable name for the kind of problem; "other" when the compiler's text isn't one we know. */
  key: string;
  /** Values for the plain-words message (a name, a function). */
  vars: Record<string, string>;
  /** 1-based line and column in the sketch, when the problem is in the sketch. */
  line?: number;
  column?: number;
  /** The compiler's own message. */
  message: string;
}

const KINDS: [RegExp, string][] = [
  [/^expected ';' before/, "missingSemicolon"],
  [/^'(?<name>[^']+)' was not declared in this scope/, "notDeclared"],
  [/^expected '\}' at end of input/, "missingClosingBrace"],
  [/^expected declaration before '\}' token/, "extraClosingBrace"],
  [/^expected unqualified-id before/, "unexpectedSymbol"],
  [/^'(?<name>[^']+)' does not name a type/, "unknownType"],
  [/^too few arguments to function/, "tooFewArguments"],
  [/^too many arguments to function/, "tooManyArguments"],
  [/^redefinition of '(?<name>[^']+)'/, "redefined"],
  [/^expected '\)' before/, "missingParenthesis"],
  [/^expected primary-expression before/, "missingValue"],
  [/^invalid conversion from/, "wrongType"],
  [/^stray '(?<name>[^']+)' in program/, "strayCharacter"],
];

function kind(message: string): { key: string; vars: Record<string, string> } {
  for (const [re, key] of KINDS) {
    const m = re.exec(message);
    if (m) return { key, vars: { ...(m.groups ?? {}) } };
  }
  return { key: "other", vars: {} };
}

/** Reads avr-gcc/avr-ld output; only errors and warnings in the sketch file, plus linker problems, are kept (notes and the core's own lines aren't the learner's). */
export function parseCompilerOutput(text: string, file = "sketch.ino"): CompileProblem[] {
  const out: CompileProblem[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = /^(.*?):(\d+):(\d+): (fatal error|error|warning): (.*)$/.exec(line);
    if (m) {
      const severity = m[4] === "warning" ? "warning" : "error";
      const inSketch = m[1]!.endsWith(file);
      if (!inSketch && severity === "warning") continue;
      out.push({ severity, ...kind(m[5]!), ...(inSketch ? { line: Number(m[2]), column: Number(m[3]) } : {}), message: m[5]! });
      continue;
    }
    const undef = /undefined reference to `([^'(]+)/.exec(line);
    if (undef) {
      const name = undef[1]!.trim();
      const key = name === "setup" ? "missingSetup" : name === "loop" ? "missingLoop" : "undefinedFunction";
      if (!out.some((p) => p.key === key && p.vars.name === name)) out.push({ severity: "error", key, vars: { name }, message: `undefined reference to '${name}'` });
      continue;
    }
    if (/region `text' overflowed|section `\.text' will not fit/.test(line)) out.push({ severity: "error", key: "programTooBig", vars: {}, message: line });
    else if (/region `data' overflowed/.test(line)) out.push({ severity: "error", key: "memoryTooBig", vars: {}, message: line });
  }
  return out;
}

/** GCC 7 reports a missing `;` at the next token; when that token starts its line, the problem moves to the end of the code line before it, where the learner must type the `;`. */
export function placeProblems(problems: CompileProblem[], source: string): CompileProblem[] {
  const lines = blankOut(source).split("\n");
  return problems.map((p) => {
    if (p.key !== "missingSemicolon" || !p.line || !p.column) return p;
    const here = lines[p.line - 1] ?? "";
    if (here.slice(0, p.column - 1).trim()) return p;
    for (let n = p.line - 1; n >= 1; n--) {
      const text = lines[n - 1]!.trimEnd();
      if (text.trim()) return { ...p, line: n, column: text.length + 1, vars: { ...p.vars, reportedLine: String(p.line) } };
    }
    return p;
  });
}
