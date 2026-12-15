import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { driversFor, type CodeIssue } from "@breadpilot/circuit-core";
import { EXAMPLE_PREFIX } from "../demos";
import { handoffUrl } from "../projects/api";
import type { ApiProject, BehaviourSummary } from "../projects/types";
import { checkDraft, editKey, insertIndent, loadEdit, saveEdit } from "./codeEdits";
import { PlanView } from "../ui/StageOverlay";
import { PicoBuild } from "./PicoBuild";
import { RunButton } from "../run/RunBar";
import { UnoActions, type UnoProblem } from "../run/UnoActions";
import { isSketchBoard } from "../boards";
import { useRun } from "../run/runStore";
import { useApp } from "../store";
import { setReportState, untestedParts } from "../ui/report";

// M8 8.C3c: the live preview loads with the Code tab, MicroPython on its first Run.

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/x-python" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false; // clipboard blocked: the user can still select the text
  }
}

function IssueList({ issues }: { issues: CodeIssue[] }) {
  return (
    <ul className="small">
      {issues.map((i, n) => (
        <li key={n}>
          {/* The Arduino checker's messages name their line themselves; its `body` is the text without it. */}
          {i.line ? `Line ${i.line}: ` : ""}
          {i.line && i.body ? i.body : i.message}
        </li>
      ))}
    </ul>
  );
}

type View = "preview" | "edit";

export function CodePanel({ p }: { p: ApiProject }) {
  const b = p.build!;
  const drivers = useMemo(() => driversFor(b.build.parts.map((x) => x.type)), [b.build]);
  // Parts not tried on a real Pico yet: after Build for Pico, the report card asks how it went.
  const untested = useMemo(() => untestedParts(b.build), [b.build]);
  const driverFiles = useMemo(() => Object.fromEntries(drivers.map((d) => [d.file, d.source])), [drivers]);
  // A line the preview stopped on (Try it → Show line): highlighted in the code until it changes.
  const [shownLine, setShownLine] = useState<number | null>(null);
  const codeRef = useRef<HTMLPreElement>(null);
  const generated = b.code ?? "";
  const [view, setView] = useState<View>("preview");
  // Edits belong to this version of the project (M9: a change starts a fresh draft).
  const ek = editKey(p);
  const [draft, setDraft] = useState(() => loadEdit(ek, generated) ?? generated);
  const [copied, setCopied] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const edited = draft !== generated;
  // M22 U10d: an Arduino board's program is a sketch: compiled, then run, sent over USB or downloaded.
  const sketch = isSketchBoard(p.board);
  const file = sketch ? "sketch.ino" : "main.py";
  const [compileProblems, setCompileProblems] = useState<UnoProblem[]>([]);
  useEffect(() => setCompileProblems([]), [draft, b.build]);

  // Another project (or a regenerated one) → show its own code and edits.
  useEffect(() => {
    setDraft(loadEdit(ek, generated) ?? generated);
    setView("preview");
  }, [ek, generated]);

  useEffect(() => saveEdit(ek, generated, draft), [ek, generated, draft]);
  useEffect(() => setShownLine(null), [draft]);
  // The run bar's "Show line N" (an error in the running program): opens here at that line.
  const setCodeOpen = useApp((s) => s.setCodeOpen);
  const lineToShow = useRun((s) => s.lineToShow);
  useEffect(() => {
    if (!lineToShow) return;
    setView("preview");
    setShownLine(lineToShow.line);
  }, [lineToShow]);
  useEffect(() => {
    if (shownLine && view === "preview") codeRef.current?.querySelector(".ln-error")?.scrollIntoView({ block: "center" });
  }, [shownLine, view]);

  // The code is always re-checked in the browser with the CURRENT checker (edited or not): a result
  // stored when the project was generated can be out of date once the checks get stricter, and the
  // Build for Pico button must follow today's rules. Typing stays smooth (deferred copy).
  const deferred = useDeferredValue(draft);
  const check = useMemo(() => checkDraft(deferred, b.build), [deferred, b.build]);
  const stale = !edited && !!b.codeCheck?.ok && !check.ok;
  const errors = check?.issues.filter((i) => i.severity === "error") ?? [];
  const warnings = check?.issues.filter((i) => i.severity === "warning") ?? [];

  const copy = async () => {
    if (!(await copyText(draft))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const reset = () => {
    if (window.confirm("Throw away your changes and go back to the generated code?")) setDraft(generated);
  };

  const plan = p.plans.at(-1);
  const blocked = errors.length || !check?.ok ? (edited ? "Fix the problems in your edits first." : "Fix the code in Edit first: it didn't pass the wiring check.") : null;

  return (
    <div className="code-panel">
      {/* Left: the program itself, as wide as possible. */}
      <div className="code-main">
        <div className="code-head">
          <span className="eyebrow">
            {file} {edited && <span className="edited-badge">edited</span>}
          </span>
          <span className="code-actions">
            <span className="view-switch" role="group" aria-label="Code view">
              <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>
                Preview
              </button>
              <button
                type="button"
                aria-pressed={view === "edit"}
                onClick={() => {
                  setView("edit");
                  setTimeout(() => editorRef.current?.focus(), 0);
                }}
              >
                Edit
              </button>
            </span>
            <button type="button" className="btn small-btn" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy"}
            </button>
            {/* A sketch's Download (beside Send to Uno) saves the folder the Arduino IDE needs. */}
            {!sketch && (
              <button type="button" className="btn small-btn" onClick={() => download("main.py", draft)}>
                Download
              </button>
            )}
            {edited && (
              <button type="button" className="btn small-btn" onClick={reset}>
                Reset
              </button>
            )}
          </span>
        </div>

        {view === "preview" ? (
          <pre ref={codeRef} className="code numbered" tabIndex={0} aria-label={sketch ? "Arduino sketch (preview)" : "MicroPython code (preview)"}>
            <code>
              {draft.replace(/\n$/, "").split("\n").map((line, i) => (
                <span key={i} className={i + 1 === shownLine ? "ln ln-error" : "ln"}>
                  {line || " "}
                </span>
              ))}
            </code>
          </pre>
        ) : (
          <textarea
            ref={editorRef}
            className="code-editor"
            value={draft}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label={`Edit ${file}`}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Tab indents (4 spaces, like the generated code) instead of leaving the editor.
              if (e.key !== "Tab" || e.shiftKey) return;
              e.preventDefault();
              const el = e.currentTarget;
              const next = insertIndent(el.value, el.selectionStart, el.selectionEnd, sketch ? 2 : 4);
              setDraft(next.text);
              requestAnimationFrame(() => el.setSelectionRange(next.cursor, next.cursor));
            }}
          />
        )}
      </div>

      {/* Right: is it safe to run, put it on the Pico, what it does. */}
      <div className="code-aside">
        {/* 20.6a: the program runs on the 3D build table; the panel slides away so the board shows. */}
        {sketch ? (
          <UnoActions title={p.title} area="build" code={draft} build={b.build} precompiled={b.program} blocked={blocked} onStart={() => setCodeOpen(false)} onProblems={setCompileProblems} />
        ) : (
          <RunButton title={p.title} code={draft} build={b.build} files={driverFiles} area="build" blocked={blocked} onStart={() => setCodeOpen(false)} />
        )}
        {compileProblems.length > 0 && (
          <div className="feedback bad" role="status">
            <p>
              <strong>{compileProblems.length === 1 ? "One thing to fix first:" : `${compileProblems.length} things to fix first:`}</strong>
            </p>
            <IssueList issues={compileProblems.map((x) => ({ code: "COMPILE", severity: "error", ...x }))} />
          </div>
        )}

        {!edited && check?.ok && (
          <div className="feedback good">
            <p>
              <strong>✓ Matches your wiring</strong>
              {b.codeAttempts > 1 ? ` (fixed after ${b.codeAttempts} tries)` : ""}
            </p>
          </div>
        )}
        {!edited && !check?.ok && (
          <div className="feedback bad">
            <p>
              <strong>{stale ? "Fails today's stricter checks." : `Didn't pass the wiring check after ${b.codeAttempts} tries.`}</strong> Fix it in Edit, or download the handoff bundle.
            </p>
            <IssueList issues={errors} />
          </div>
        )}
        {edited && (
          <div className={`feedback ${errors.length ? "bad" : "good"}`} aria-live="polite">
            <p>
              <strong>{errors.length ? `Your edits have ${errors.length} problem${errors.length > 1 ? "s" : ""}:` : "✓ Your edits still match the wiring"}</strong>
            </p>
            {errors.length > 0 && <IssueList issues={errors} />}
          </div>
        )}

        {!edited && b.behaviour && <BehaviourBlock behaviour={b.behaviour} />}

        {!sketch && <PicoBuild title={p.title} code={draft} drivers={drivers} blocked={blocked} onBuilt={untested.length ? () => setReportState(p.id, "built") : undefined} />}

        {b.codeExplanation && (
          <section>
            <p className="eyebrow">How it works</p>
            <p className="small">{b.codeExplanation}</p>
          </section>
        )}

        {warnings.length > 0 && (
          <details className="small">
            <summary>Checker notes ({warnings.length})</summary>
            <ul>
              {warnings.map((i, n) => (
                <li key={n}>
                  {i.line ? `Line ${i.line}: ` : ""}
                  {i.line && i.body ? i.body : i.message}
                </li>
              ))}
            </ul>
          </details>
        )}

        {plan && (
          <details className="small plan-details">
            <summary>Plan</summary>
            <PlanView plan={plan} board={p.board} />
          </details>
        )}

        {sketch ? (
          <details className="small">
            <summary>Use the Arduino IDE instead</summary>
            <ol className="howto">
              <li>Click Download and unzip the file: it holds a folder with the sketch.</li>
              <li>Open the .ino file in the Arduino IDE.</li>
              <li>Pick the board “Arduino Uno” and its port, then click Upload.</li>
            </ol>
          </details>
        ) : (
        <details className="small">
          <summary>Copy the files by hand (Thonny)</summary>
          <ol className="howto">
            <li>In Thonny, pick the MicroPython (Raspberry Pi Pico) interpreter.</li>
            {drivers.map((d) => (
              <li key={d.file}>
                Save{" "}
                <button type="button" className="link-btn" onClick={() => download(d.file, d.source)}>
                  {d.file}
                </button>{" "}
                (click to download) on the Pico too: the display needs it.
              </li>
            ))}
            <li>
              Save the code on the Pico as <code>main.py</code>.
            </li>
          </ol>
        </details>
        )}

        {b.citations.length > 0 && (
          <details className="small">
            <summary>Sources ({b.citations.length})</summary>
            <ul className="muted">
              {b.citations.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </details>
        )}

        {/* An example has no project in the engine, so no handoff bundle. */}
        {!p.id.startsWith(EXAMPLE_PREFIX) && (
          <a className="btn small-btn" href={handoffUrl(p.id)} download>
            Download handoff bundle (.md)
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * M18 18.7f: the run in the behaviour simulator. The code ran on a simulated Pico with the circuit's
 * parts while each button was pressed, each knob turned and each sensor changed. Shown for the
 * generated code only: edits aren't simulated in the browser.
 */
function BehaviourBlock({ behaviour: s }: { behaviour: BehaviourSummary }) {
  const errors = s.findings.filter((f) => f.severity === "error");
  const warnings = s.findings.filter((f) => f.severity === "warning");
  const line = (f: BehaviourSummary["findings"][number]) => `${f.line ? `Line ${f.line}: ` : ""}${f.message}`;
  if (s.ended === "not run") return <p className="small">{s.notes[0] ?? "The code wasn't run in the simulator."}</p>;
  return (
    <div className={`feedback ${errors.length ? "bad" : "good"}`}>
      <p>
        <strong>{errors.some((f) => f.code === "S001") ? "Crashes in the simulator" : errors.length ? "Doesn't do what it says in the simulator" : warnings.length ? `Ran in the simulator, with ${warnings.length} thing${warnings.length > 1 ? "s" : ""} to check` : "✓ Ran in the simulator with no problems"}</strong>
        {` (${s.seconds} s of pressing, turning and sensing).`}
      </p>
      {s.findings.length > 0 && (
        <ul className="small">
          {[...errors, ...warnings].map((f, n) => (
            <li key={n}>{line(f)}</li>
          ))}
        </ul>
      )}
      {s.claims && s.claims.length > 0 && (
        <>
          <p className="small">What the code says it does:</p>
          <ul className="small claims">
            {s.claims.map((c, n) => (
              <li key={n}>
                {c.held === true ? "✓" : c.held === false ? "✗" : "–"} When {c.when}: {c.then}
                {c.held === null ? " (not checked)" : c.held === false ? " (didn't happen)" : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      {s.notes.length > 0 && (
        <details className="small">
          <summary>Simulator notes ({s.notes.length})</summary>
          <ul>
            {s.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
