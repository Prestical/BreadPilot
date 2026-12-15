// M22 U7: from an Uno sketch to a runnable .hex: the C++ checker first, then a lesson's own compiled program when the source is unchanged, otherwise the engine's compiler (POST /api/arduino/compile).
import { checkArduino, formatWire, getBoard, UNO_R3, type Build, type CodeIssue } from "@breadpilot/circuit-core";

/** A board programmed in Arduino C++ (the Uno), by the board file's pin naming. */
export const isArduinoBoard = (boardId: string) => getBoard(boardId)?.gpioNaming === "arduino";

/** A program a lesson ships compiled (npm run gen:hex). */
export interface Precompiled {
  hex: string;
  sourceSha256?: string;
}

export interface UnoProgram {
  hex?: string;
  /** What stops it, at its line when known (checker and compiler problems, in plain words). */
  problems: { line?: number; message: string }[];
  /** No compiler here (the website, or an app without one): the sketch itself is fine as far as the checker sees. */
  noCompiler?: boolean;
}

/** The compiler's problem kinds in plain words; a kind without its own words gives the compiler's text. */
const KINDS: Record<string, string> = {
  compileTimeout: "compiling took too long",
  extraClosingBrace: 'there is one "}" too many here',
  memoryTooBig: "the program's variables need more memory than the Uno has",
  missingClosingBrace: 'a "}" is missing: every "{" needs its "}"',
  missingLoop: "the sketch has no loop() function",
  missingParenthesis: 'a ")" is missing',
  missingSemicolon: 'a ";" is missing at the end of this line',
  missingSetup: "the sketch has no setup() function",
  missingValue: "a value is missing here",
  notDeclared: '"{name}" isn\'t known here: check its spelling and capitals, or declare it first',
  programTooBig: "the program is too big for the Uno's memory",
  redefined: '"{name}" is defined twice',
  sketchTooLong: "the sketch is too long",
  strayCharacter: "this line has a character C++ doesn't use here (often a typographic quote from a document)",
  tooFewArguments: "this call needs more values between its brackets",
  tooManyArguments: "this call has too many values between its brackets",
  undefinedFunction: "the function {name}() is called but never written",
  unknownType: '"{name}" isn\'t a type the Uno knows',
};
const plain = (p: { key: string; vars: Record<string, string>; message: string }) =>
  KINDS[p.key] ? KINDS[p.key]!.replace(/\{(\w+)\}/g, (w, n: string) => p.vars[n] ?? w) : `the compiler says: ${p.message}`;

/** The compile route's refusals by code; others show the route's own text (it already says what to do). */
const API: Record<string, string> = {
  BAD_REQUEST: "the sketch is too long (at most 100 KB)",
  NO_COMPILER: "this copy of BreadPilot has no Arduino compiler, so only the lessons' own programs can run",
};
const apiText = (code: string | undefined, message: string) => API[code ?? ""] ?? message[0]!.toLowerCase() + message.slice(1).replace(/\.$/, "");

/** A checker issue's words without its "Line N" (the line is shown before it). */
const bodyOf = (i: CodeIssue) => i.body ?? i.message.replace(/^Line \d+:? /, "");

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Only the checker's errors stop a run; its warnings stay in the code panel. */
export function unoCheck(source: string, build: Build): { issues: CodeIssue[]; errors: CodeIssue[] } {
  const issues = checkArduino(source, build, getBoard(build.boardId) ?? UNO_R3).issues;
  return { issues, errors: issues.filter((i) => i.severity === "error") };
}

export async function unoProgram(source: string, build: Build, precompiled?: Precompiled): Promise<UnoProgram> {
  const { errors } = unoCheck(source, build);
  // The line is shown before the problem, so the problem is its body (without its own "Line N").
  if (errors.length) return { problems: errors.map((e) => ({ ...(e.line ? { line: e.line } : {}), message: bodyOf(e) })) };
  if (precompiled?.sourceSha256 && precompiled.sourceSha256 === (await sha256(source))) return { hex: precompiled.hex, problems: [] };
  const noApp: UnoProgram = { noCompiler: true, problems: [{ message: "compiling a changed program needs the BreadPilot app on this computer; the website runs only the lessons' own programs" }] };
  let res: Response;
  try {
    res = await fetch("/api/arduino/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ boardId: build.boardId, code: source, parts: build.parts, connections: build.wires.map(formatWire).join("\n"), gpioModes: build.gpioModes }) });
  } catch {
    return noApp;
  }
  // No compile route at all: a page served without the app's engine (the website).
  if (res.status === 404 || res.status === 405) return noApp;
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; hex?: string; code?: string; message?: string; problems?: { key: string; vars: Record<string, string>; line?: number; message: string; severity: string }[] };
  if (!res.ok) return { ...(res.status === 503 ? { noCompiler: true } : {}), problems: [{ message: body.message ? apiText(body.code, body.message) : "the compiler isn't available right now" }] };
  if (body.ok && body.hex) return { hex: body.hex, problems: [] };
  return {
    problems: (body.problems ?? [])
      .filter((p) => p.severity === "error")
      .map((p) => ({ ...(p.line ? { line: p.line } : {}), message: plain(p) })),
  };
}

/** A first sketch for the wiring: each wired pin set up for its role, and an empty loop. */
export function arduinoStarter(build: Build): string {
  const board = getBoard(build.boardId) ?? UNO_R3;
  const word = (name: string) => (name.startsWith("A") ? name : String(board.pins.find((p) => p.name === name)?.gpio ?? name));
  const lines = Object.entries(build.gpioModes).flatMap(([name, mode]) =>
    mode === "out" || mode === "pwm" ? [`  pinMode(${word(name)}, OUTPUT);`] : mode === "in_pullup" ? [`  pinMode(${word(name)}, INPUT_PULLUP);`] : mode === "in" ? [`  pinMode(${word(name)}, INPUT);`] : [],
  );
  return ["void setup() {", ...(lines.length ? lines : ["  // Set up your pins here, e.g. pinMode(2, OUTPUT);"]), "}", "", "void loop() {", "  // What the Uno does again and again.", "}", ""].join("\n");
}
