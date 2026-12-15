// The compiler's problem kinds in plain words (M22), for the page's code panel and for the repairs Build mode
// asks the AI for. No Node code here: the page imports it as "@breadpilot/arduino/plain".
import type { CompileProblem } from "./errors";

/** A kind without its own words gives the compiler's text. */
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

export const plainProblem = (p: Pick<CompileProblem, "key" | "vars" | "message">): string =>
  KINDS[p.key] ? KINDS[p.key]!.replace(/\{(\w+)\}/g, (w, n: string) => p.vars[n] ?? w) : `the compiler says: ${p.message}`;
