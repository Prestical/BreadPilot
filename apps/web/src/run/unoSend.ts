// M22 U7: Send to the Uno R3: refuses an unsafe circuit (the plan's rule: no real upload while the validator finds an error), finds the board (first, while the click still counts), makes the program like Run, uploads it and reads it back; each step reports a status for the button.
import { validateBuild, type Build } from "@breadpilot/circuit-core";
import { UploadError, uploadToUno, type SerialLink, type UploadProgress } from "@breadpilot/upload";
import { findBoard, WebSerialLink, type FoundBoard } from "./webSerial";
import { unoProgram, type Precompiled, type UnoProgram } from "./uno";

export type SendStatus =
  | { kind: "busy"; text: string; percent?: number }
  | { kind: "done"; text: string }
  | { kind: "refused"; text: string; problems?: { line?: number; message: string }[] };

export interface SendDeps {
  findBoard: () => Promise<FoundBoard>;
  program: (code: string, build: Build, precompiled?: Precompiled) => Promise<UnoProgram>;
  linkOf: (port: Extract<FoundBoard, { ok: true }>["port"]) => SerialLink;
  upload: typeof uploadToUno;
}

const REAL: SendDeps = { findBoard, program: unoProgram, linkOf: (port) => new WebSerialLink(port), upload: uploadToUno };

/** An upload stage in words. */
const STAGES: Record<UploadProgress["stage"], string> = { reset: "Restarting the board…", sync: "Waking the board's loader…", write: "Writing…", verify: "Checking…", done: "Done" };
const stageText = (s: UploadProgress["stage"]) => STAGES[s];

/** Sends a program to the Uno; `onStatus` hears every step, and the last status it gets is the result. */
export async function sendToUno(req: { code: string; build: Build; precompiled?: Precompiled | undefined }, onStatus: (s: SendStatus) => void, deps: SendDeps = REAL): Promise<SendStatus> {
  const end = (s: SendStatus) => (onStatus(s), s);
  const unsafe = validateBuild(req.build).issues.filter((i) => i.severity === "error");
  if (unsafe.length) return end({ kind: "refused", text: "The circuit isn't safe yet, so it isn't sent to a real board. Fix the problems in the circuit first.", problems: unsafe.map((i) => ({ message: i.message })) });

  // The port first: a browser asks for it only right after a click, and compiling can take a while.
  onStatus({ kind: "busy", text: "Looking for the board…" });
  const found = await deps.findBoard();
  if (!found.ok) return end({ kind: "refused", text: found.message });

  onStatus({ kind: "busy", text: `Found ${found.name}. Making the program…` });
  const p = await deps.program(req.code, req.build, req.precompiled);
  if (!p.hex) return end({ kind: "refused", text: p.noCompiler ? "This changed program needs the BreadPilot app's compiler before it can be sent." : "Fix the program first:", problems: p.noCompiler ? [] : p.problems });

  try {
    await deps.upload(deps.linkOf(found.port), p.hex, {
      onProgress: (g) => onStatus({ kind: "busy", text: stageText(g.stage), percent: g.total ? Math.round((100 * g.done) / g.total) : 0 }),
    });
  } catch (e) {
    return end({ kind: "refused", text: e instanceof UploadError ? e.message : `Sending stopped: ${e instanceof Error ? e.message : String(e)}` });
  }
  return end({ kind: "done", text: `Sent to ${found.name}. It runs your program now.` });
}
