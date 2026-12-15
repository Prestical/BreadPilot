// M22 U10b: an Arduino sketch in Build mode, from the AI's text to a program that runs: the compiler's
// problems as repair issues (plain words, with the compiler's own text for the model), what a sketch
// may not contain, and the pins LEDs get on a board where only some pins can dim.
import { createHash } from "node:crypto";
import { plainProblem, type CompileResult } from "@breadpilot/arduino";
import { layoutProject, type BlockRequest, type Board, type Build, type CodeIssue, type Layout, type LayoutOptions } from "@breadpilot/circuit-core";
import { isArduinoBoard } from "./packText";
import type { BehaviourSummary } from "./project";

/** What the pipeline needs to make an Uno project (apps/api/src/arduino.ts and agent/behaviour.ts; scripted in tests). */
export interface ArduinoTools {
  /** Why sketches can't be compiled on this computer, in words for the user; null when they can. */
  blocked(): Promise<string | null>;
  compile(code: string): Promise<CompileResult>;
  /** Runs the compiled program on the build's circuit (the emulated ATmega328P); without it only the checks and the compiler decide. */
  behaviour?(hex: string, code: string, build: Build, claims: { when: string; then: string }[]): Promise<Omit<BehaviourSummary, "ok">>;
}

/** A compiled program and the sketch it was made from, so it's only used while the code is unchanged. */
export interface SketchProgram {
  hex: string;
  sourceSha256: string;
}

export const programOf = (code: string, hex: string): SketchProgram => ({ hex, sourceSha256: createHash("sha256").update(code).digest("hex") });

/** The code of an issue found by the compiler (the checker's own are A001-A017). */
export const COMPILE_ISSUE = "COMPILE";

/** Preprocessor lines a sketch may have; every other one (#include, #import, #pragma, …) is refused. */
const DIRECTIVE_OK = /^\s*(define|undef|if|ifdef|ifndef|elif|else|endif)\b/;

/**
 * What an AI-written sketch may not contain, checked before the compiler sees it: #include (only the
 * Arduino core is bundled, and an include could pull any file of this computer into the compiler's
 * messages) and inline assembly (it can name files too, and the pin checks can't read it). Read from
 * the raw text, comments included: a false alarm costs one repair, a missed one could leak a file. A
 * line joined to the next with "\\" and "##" are refused because they can hide either.
 */
export function forbiddenInSketch(code: string): CodeIssue[] {
  return code.split(/\r?\n/).flatMap((l, i): CodeIssue[] => {
    const line = i + 1;
    const found = (what: string) => [{ code: COMPILE_ISSUE, severity: "error" as const, line, message: `Line ${line} ${what}`, body: what }];
    // A directive, also after the end of a comment and in its other spellings.
    const directive = /^(?:.*\*\/)?\s*(?:#|%:|\?\?=)(.*)$/.exec(l);
    if (directive && !DIRECTIVE_OK.test(directive[1]!) && !/^\s*include\s*<Arduino\.h>\s*$/.test(directive[1]!)) {
      return found("uses #include or another compiler command, but BreadPilot's sketches have only the Arduino core (pinMode, digitalWrite, analogRead, Serial …), no libraries. Remove the line and write the program without it.");
    }
    if (/\b(asm|__asm__|__asm|_Pragma)\b|##|%:%:|\\\s*$/.test(l)) return found("uses assembly, \"##\" or a line continued with \"\\\", which the safety checks can't read. Use plain Arduino functions, one instruction per line.");
    return [];
  });
}

/** The compiler's errors as issues for the repair loop and the code panel. */
export function compileIssues(result: CompileResult): CodeIssue[] {
  return result.problems
    .filter((p) => p.severity === "error")
    .slice(0, 5) // one mistake often gives a long tail of follow-up errors
    .map((p) => {
      const plain = plainProblem(p);
      const own = plain.startsWith("the compiler says:") ? "" : ` (compiler: ${p.message.slice(0, 300)})`;
      const text = `${plain.slice(0, 400)}${own}`;
      return { code: COMPILE_ISSUE, severity: "error" as const, message: p.line ? `Line ${p.line}: ${text}` : `${text[0]!.toUpperCase()}${text.slice(1)}`, ...(p.line ? { line: p.line } : {}), body: text };
    });
}

/**
 * LEDs on an Arduino board go on pins that can dim them (PWM, "~" on the board: from the board file),
 * as far as there are free ones: the plan can't know which LED the code will fade, and on a pin without
 * PWM analogWrite() only switches. A pin the user asked for, and parts kept from an earlier version, stay.
 */
export function dimmableLeds(requests: BlockRequest[], board: Board): BlockRequest[] {
  if (!isArduinoBoard(board)) return requests;
  const taken = new Set(requests.flatMap((r) => (r.pin ? [r.pin.toUpperCase()] : [])));
  const free = board.pins.filter((p) => p.type === "gpio" && p.functions?.includes("PWM") && !taken.has(p.name)).map((p) => p.name).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return requests.map((r) => (r.kind === "led" && !r.pin && free.length ? { ...r, pin: free.shift()! } : r));
}

/**
 * Build mode's layout. On an Arduino board the LEDs get pins that can dim them, but only for projects the
 * layout engine also fits with its own pins: the biggest mixes fit with ours alone by drawing a wire
 * through a part (D19), so they are refused as too big (LayoutError), as before.
 */
export function layoutForBuild(requests: BlockRequest[], board: Board, opts: LayoutOptions): Layout {
  const dimmable = dimmableLeds(requests, board);
  const own = layoutProject(requests, board, opts);
  return dimmable.every((r, i) => r === requests[i]) ? own : layoutProject(dimmable, board, opts);
}
