// M22 U9d, U10d: what the Playground's code card and Build's code panel offer on the Arduino Uno R3. Run on the board compiles the sketch
// (the app's bundled compiler, POST /api/arduino/compile) and runs the program on the emulated Uno on the 3D
// table; Send to Uno uploads it to a real board over USB (Web Serial, desktop app); Download saves the sketch
// folder with its .hex for the Arduino IDE. Nothing is compiled, run or sent while the circuit or the code
// has a problem.
import { useRef, useState } from "react";
import type { Build } from "@breadpilot/circuit-core";
import type { AreaId } from "../scene/room/layout";
import { useRun } from "./runStore";
import { unoProgram, type Precompiled } from "./uno";
import { unoDownload } from "./unoDownload";
import { sendToUno, type SendStatus } from "./unoSend";
import { canReachBoard } from "./webSerial";
import { Icon } from "../ui/Icon";

export interface UnoProblem {
  line?: number;
  message: string;
}

/** Saves bytes as a file through the browser (the desktop app asks where). */
function save(fileName: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

interface Props {
  /** What the run bar and the downloaded sketch are called. */
  title: string;
  /** The table the circuit is on. */
  area: AreaId;
  code: string;
  build: Build;
  /** The program Build mode already compiled, used while the code is unchanged (its SHA-256). */
  precompiled?: Precompiled | undefined;
  /** Why nothing can run yet (an unsafe circuit, a code problem); null when it can. */
  blocked: string | null;
  /** Lessons show one thing at a time: only Run, or only Send and Download. Both when left out. */
  only?: "run" | "send";
  onStart(): void;
  onProblems(p: UnoProblem[]): void;
}

export function UnoActions({ title, area, code, build, precompiled, blocked, only, onStart, onProblems }: Props) {
  const run = useRun((s) => s.run);
  const start = useRun((s) => s.start);
  const stop = useRun((s) => s.stop);
  const [busy, setBusy] = useState<string | null>(null);
  const [send, setSend] = useState<SendStatus | null>(null);
  /** The last compiled program, so Run, Send and Download don't compile the same sketch twice. */
  const compiled = useRef<{ code: string; build: Build; hex: string } | null>(null);
  const mine = !!run && run.code === code && run.build === build && run.area === area;

  /** The sketch's .hex, compiled now if it changed; null (with the problems shown) when it can't be made. */
  const program = async (): Promise<string | null> => {
    if (compiled.current?.code === code && compiled.current.build === build) return compiled.current.hex;
    setBusy("Compiling…");
    try {
      const p = await unoProgram(code, build, precompiled);
      if (!p.hex) {
        onProblems(p.problems);
        return null;
      }
      onProblems([]);
      compiled.current = { code, build, hex: p.hex };
      return p.hex;
    } finally {
      setBusy(null);
    }
  };

  const serial = canReachBoard();
  return (
    <div className="uno-actions">
      {only !== "send" && <div className="run-line">
        {mine && run.running ? (
          <button type="button" className="btn small-btn" onClick={stop}>
            <Icon name="stop" size={14} /> Stop
          </button>
        ) : (
          <button
            type="button"
            className="btn small-btn primary"
            disabled={!!blocked || !!busy}
            onClick={async () => {
              const hex = await program();
              if (hex === null) return;
              onStart();
              void start({ title, code, build, files: {}, area, hex });
            }}
          >
            <Icon name="bolt" size={14} /> {mine ? "Run again" : "Run on the board"}
          </button>
        )}
        <span className="small muted">{busy ?? blocked ?? (mine && run.running ? "Running: watch the board, use its buttons and knobs." : "Compiles the sketch, then runs it on a simulated Uno on the 3D board.")}</span>
      </div>}

      {only !== "run" && <div className="run-line">
        <button
          type="button"
          className="btn small-btn"
          disabled={!!blocked || !!busy || send?.kind === "busy" || !serial}
          title={serial ? "Upload the sketch to an Arduino Uno R3 plugged in with USB" : "Sending to a board needs the BreadPilot desktop app"}
          onClick={async () => {
            // The program is made inside sendToUno, after the port is picked (a browser asks only right after a click).
            const pre = compiled.current?.code === code && compiled.current.build === build ? { hex: compiled.current.hex } : undefined;
            const end = await sendToUno({ code, build, precompiled: pre ? { hex: pre.hex, sourceSha256: await sha(code) } : precompiled }, setSend);
            if (end.kind === "refused" && end.problems?.length) onProblems(end.problems);
          }}
        >
          <Icon name="export" size={14} /> Send to Uno
        </button>
        <button
          type="button"
          className="btn small-btn"
          disabled={!!busy}
          title="Save the sketch folder for the Arduino IDE, with the compiled .hex when it compiles"
          onClick={async () => {
            const hex = blocked ? null : await program();
            const d = unoDownload(title, code, hex ?? undefined);
            save(d.fileName, d.bytes);
          }}
        >
          <Icon name="download" size={14} /> Download
        </button>
      </div>}
      {send && (
        <p className={`small${send.kind === "refused" ? " bad" : ""}`} role="status" aria-live="polite">
          {send.text}
          {send.kind === "busy" && send.percent !== undefined ? ` ${send.percent}%` : ""}
        </p>
      )}
      {!serial && only !== "run" && <p className="small muted">Send to Uno works in the BreadPilot desktop app (it needs the USB port). Download saves the sketch for the Arduino IDE.</p>}
    </div>
  );
}

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
