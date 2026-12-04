// 20.6d: the Playground's program. A card at the left of the learning table with main.py (it
// starts with each wired pin set up for its role), the code check as you type, and Run on the
// board, which waits until both the circuit and the code are safe. The program runs live on the
// table like a lesson's (20.6a/b); the card steps aside while it runs.
import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import { driversFor } from "@breadpilot/circuit-core";
import { RunButton } from "../run/RunBar";
import { insertIndent } from "../steps/codeEdits";
import { Icon } from "../ui/Icon";
import { circuitOf, codeCheck, runBlocked, starterCode } from "./playground";
import { usePlayground } from "./playgroundStore";

/** Selects line `n` (1-based) in the editor and scrolls to it. */
function selectLine(el: HTMLTextAreaElement, n: number) {
  const lines = el.value.split("\n");
  const start = lines.slice(0, n - 1).reduce((a, l) => a + l.length + 1, 0);
  el.focus();
  el.setSelectionRange(start, start + (lines[n - 1]?.length ?? 0));
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 18;
  el.scrollTop = Math.max(0, (n - 4) * lineHeight);
}

export function PlaygroundCode() {
  const build = usePlayground((s) => s.build);
  const code = usePlayground((s) => s.code);
  const setCode = usePlayground((s) => s.setCode);
  const setCodeOpen = usePlayground((s) => s.setCodeOpen);
  const lineToShow = usePlayground((s) => s.lineToShow);
  const editor = useRef<HTMLTextAreaElement>(null);

  // A first program from the wiring, the first time the card opens.
  useEffect(() => {
    if (!usePlayground.getState().code) setCode(starterCode(usePlayground.getState().build));
  }, [setCode]);
  useEffect(() => {
    if (lineToShow && editor.current) selectLine(editor.current, lineToShow.line);
  }, [lineToShow]);

  const deferred = useDeferredValue(code);
  const result = useMemo(() => codeCheck(deferred, build), [deferred, build]);
  const blocked = useMemo(() => runBlocked(build, deferred), [build, deferred]);
  const circuit = circuitOf(build);
  const files = useMemo(() => Object.fromEntries(driversFor(build.parts.map((p) => p.type)).map((d) => [d.file, d.source])), [build]);
  const errors = result.issues.filter((i) => i.severity === "error");
  const warnings = result.issues.filter((i) => i.severity === "warning");

  return (
    <section className="pg-code" aria-label="Playground code">
      <div className="pg-head">
        <h2 className="pg-title">main.py</h2>
        <button
          type="button"
          className="btn small-btn"
          title="Start again from the setup lines for the current wiring"
          onClick={() => {
            if (window.confirm("Replace your code with a fresh start for the current wiring?")) setCode(starterCode(build));
          }}
        >
          New start
        </button>
        <button type="button" className="icon-btn" aria-label="Close the code" onClick={() => setCodeOpen(false)}>
          <Icon name="x" />
        </button>
      </div>

      <textarea
        ref={editor}
        className="code-editor pg-editor"
        value={code}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="Edit main.py"
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          // Tab indents (4 spaces) instead of leaving the editor; Esc leaves it.
          if (e.key === "Escape") return e.currentTarget.blur();
          if (e.key !== "Tab" || e.shiftKey) return;
          e.preventDefault();
          const el = e.currentTarget;
          const next = insertIndent(el.value, el.selectionStart, el.selectionEnd);
          setCode(next.text);
          requestAnimationFrame(() => el.setSelectionRange(next.cursor, next.cursor));
        }}
      />

      <RunButton title="Playground" code={code} build={circuit} files={files} area="learn" blocked={blocked} onStart={() => setCodeOpen(false)} />

      <div className={`feedback ${errors.length ? "bad" : "good"}`} aria-live="polite">
        <p>
          <strong>{errors.length ? `${errors.length} problem${errors.length > 1 ? "s" : ""} in the code` : "✓ The code matches your wiring"}</strong>
        </p>
        {result.issues.length > 0 && (
          <ul className="small pg-code-issues">
            {[...errors, ...warnings].map((i, n) => (
              <li key={n} className={i.severity}>
                {i.severity === "warning" ? <span className="muted">Note: </span> : null}
                {i.line ? (
                  <button type="button" className="link-btn" onClick={() => editor.current && selectLine(editor.current, i.line!)}>
                    Line {i.line}
                  </button>
                ) : null}
                {/* Most messages already start with "Line N": the link takes its place. */}
                {i.line ? (i.message.startsWith(`Line ${i.line} `) ? ` ${i.message.slice(`Line ${i.line} `.length)}` : `: ${i.message}`) : i.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
