// The Run button and the run bar (20.6a, user 03/12/2026: Try it's panel goes, the 3D room shows
// the run). The button starts a program on its table; the bar floats over the stage while it runs:
// Stop / Restart / Close, the end or error, printed lines, and the inputs that have no 3D handle
// (sensors: temperature, light, …). Buttons, switches and knobs are used on the 3D parts.
import { useEffect, useRef, useState } from "react";
import { areaOf, useApp } from "../store";
import { Icon } from "../ui/Icon";
import { endText, fromPosition, LOG_STEPS, moduleText, toPosition, valueText, type TryControl } from "../steps/tryControls";
import { flipped } from "../scene/PartInput";
import { isPhysical, useRun, type RunRequest } from "./runStore";
import { boardShort } from "../boards";
import type { AreaId } from "../scene/room/layout";

/** Starts this program on its 3D table (or shows that it is the one running). */
export function RunButton({ title, code, build, files, area, blocked, onStart }: RunRequest & { blocked: string | null; onStart?: () => void }) {
  const run = useRun((s) => s.run);
  const start = useRun((s) => s.start);
  const stop = useRun((s) => s.stop);
  const mine = !!run && run.code === code && run.build === build && run.area === area;
  return (
    <div className="run-line">
      {mine && run.running ? (
        <button type="button" className="btn small-btn" onClick={stop}>
          <Icon name="stop" size={14} /> Stop
        </button>
      ) : (
        <button
          type="button"
          className="btn small-btn primary"
          disabled={!!blocked}
          onClick={() => {
            onStart?.();
            void start({ title, code, build, files, area });
          }}
        >
          <Icon name="bolt" size={14} /> {mine ? "Run again" : "Run on the board"}
        </button>
      )}
      <span className="small muted">{blocked ?? (mine && run.running ? "Running: watch the board, use its buttons and knobs." : "Runs on a simulated copy of this circuit, on the 3D board.")}</span>
    </div>
  );
}

const AREA_NAME: Record<AreaId, string> = { learn: "learning table", build: "build table" };

export function RunBar({ onShowLine }: { onShowLine?: (line: number) => void }) {
  const run = useRun((s) => s.run);
  const stop = useRun((s) => s.stop);
  const restart = useRun((s) => s.restart);
  const close = useRun((s) => s.close);
  const setValue = useRun((s) => s.setValue);
  const muted = useRun((s) => s.muted);
  const toggleMute = useRun((s) => s.toggleMute);
  const mode = useApp((s) => s.mode);
  const [showPrints, setShowPrints] = useState(true);
  if (!run || run.area !== areaOf(mode)) return null;
  const sensors = run.controls.map((c, i) => [c, i] as const).filter(([c]) => !isPhysical(c));
  const physical = run.controls.map((c, i) => [c, i] as const).filter(([c]) => isPhysical(c));
  const buzzers = Object.entries(run.buzzers);
  const { state, end } = run;
  const board = boardShort(run.build.boardId);
  return (
    <section className="run-bar" aria-label="Running program">
      <div className="run-head">
        <span className={`run-dot${run.running ? " on" : ""}`} aria-hidden="true" />
        <strong className="run-title">{run.title}</strong>
        <span className="small muted" aria-live="polite">
          {run.running ? `running on the ${AREA_NAME[run.area]}` : "stopped"}
        </span>
        <span className="run-actions">
          {run.running ? (
            <button type="button" className="btn small-btn" onClick={stop}>
              <Icon name="stop" size={14} /> Stop
            </button>
          ) : null}
          {buzzers.length > 0 && (
            <button type="button" className="icon-btn" aria-pressed={muted} aria-label={muted ? "Turn the buzzer sound on" : "Mute the buzzer"} title={muted ? "Sound off" : "Sound on"} onClick={toggleMute}>
              <Icon name={muted ? "sound-off" : "sound"} />
            </button>
          )}
          <button type="button" className="btn small-btn" onClick={restart}>
            <Icon name="reset" size={14} /> {run.running ? "Restart" : "Run again"}
          </button>
          <button type="button" className="icon-btn" aria-label="Close and stop the program" onClick={close}>
            <Icon name="x" />
          </button>
        </span>
      </div>

      {physical.length > 0 && run.running && (
        <div className="run-hint" role="group" aria-label="The parts on the board">
          <span className="small muted">
            <Icon name="pointer" size={13} /> On the board: press buttons, click switches, drag knobs up or down. Or here:
          </span>
          {physical.map(([c, i]) => (
            <BoardControl key={`${c.ref}-${c.label}`} c={c} value={run.values[i] ?? c.value} onChange={(v) => setValue(i, v)} />
          ))}
        </div>
      )}

      {buzzers.length > 0 && run.running && (
        <p className="small muted run-sound" aria-live="polite">
          {buzzers.map(([ref, b]) => `${ref}: ${moduleText(b.kind, run.state.modules[ref])}`).join(" · ")}
          {muted ? " (muted)" : ""}
        </p>
      )}

      {sensors.length > 0 && (
        <div className="try-controls" role="group" aria-label="What the sensors sense">
          {sensors.map(([c, i]) => (
            <Control key={`${c.ref}-${c.label}`} c={c} value={run.values[i] ?? c.value} onChange={(v) => setValue(i, v)} />
          ))}
        </div>
      )}

      {end && (
        <p className={`small${end.ended === "error" ? " try-error" : ""}`} role="status">
          {endText(end, board)}{" "}
          {end.error?.line && onShowLine ? (
            <button type="button" className="link-btn" onClick={() => onShowLine(end.error!.line!)}>
              Show line {end.error.line}
            </button>
          ) : null}
        </p>
      )}
      {state.behindMs > 0 && run.running && <p className="small muted">Running slower than real time on this computer ({(state.behindMs / 1000).toFixed(1)} s behind), so timings differ from the {board}.</p>}
      {state.notes.length > 0 && (
        <ul className="small muted run-notes">
          {state.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {state.prints.length > 0 && (
        <>
          <button type="button" className="link-btn" aria-expanded={showPrints} onClick={() => setShowPrints(!showPrints)}>
            {showPrints ? "Hide" : "Show"} printed lines ({state.prints.length})
          </button>
          {showPrints && <Printed lines={state.prints} />}
        </>
      )}
    </section>
  );
}

function Printed({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);
  return (
    <pre ref={ref} className="code try-output" tabIndex={0} aria-label="Printed output">
      {lines.join("\n")}
    </pre>
  );
}

/**
 * A button, switch or knob of the 3D board, from the keyboard (20.6b): the same input as using the
 * part itself. A button is held while Space or Enter is held (or the pointer is down on it).
 */
function BoardControl({ c, value, onChange }: { c: TryControl; value: number; onChange: (v: number) => void }) {
  const held = useRef(false);
  const hold = (on: boolean) => {
    if (held.current === on) return;
    held.current = on;
    onChange(on ? 1 : 0);
  };
  // A button let go of anywhere (the pointer leaves it while held) is released.
  useEffect(() => {
    if (c.kind !== "hold") return;
    const up = () => hold(false);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  });
  if (c.kind === "hold")
    return (
      <button
        type="button"
        className="btn small-btn board-control"
        aria-pressed={value === 1}
        title={c.part}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            hold(true);
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") hold(false);
        }}
        onBlur={() => hold(false)}
        onPointerDown={() => hold(true)}
      >
        Hold {c.ref}
      </button>
    );
  if (c.kind === "slider")
    return (
      <label className="board-control board-knob" title={c.part}>
        <span className="small">{c.ref}</span>
        <input type="range" min={c.min} max={c.max} step={c.step} value={value} aria-label={`${c.ref} knob`} aria-valuetext={valueText(c, value)} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="small muted try-value">{valueText(c, value)}</span>
      </label>
    );
  const now = c.options?.find((o) => o.value === value)?.label ?? String(value);
  return (
    <button type="button" className="btn small-btn board-control" title={`${c.part}: click to switch`} aria-label={`${c.ref}: ${now}. Click to switch`} onClick={() => onChange(flipped(c, value))}>
      {c.ref}: {now}
    </button>
  );
}

/** A sensor's input (a slider or two choices), for what has no handle on the 3D part. */
function Control({ c, value, onChange }: { c: TryControl; value: number; onChange: (v: number) => void }) {
  const name = `${c.ref} ${c.label}`;
  if ((c.kind === "toggle" || c.kind === "side") && c.options) {
    return (
      <div className="try-control">
        <span className="small" title={c.part}>
          {c.ref}
        </span>
        <span className="view-switch" role="group" aria-label={name}>
          {c.options.map((o) => (
            <button key={o.label} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
              {o.label}
            </button>
          ))}
        </span>
      </div>
    );
  }
  const pos = toPosition(c, value);
  return (
    <label className="try-control try-slider">
      <span className="small" title={c.part}>
        {c.ref} {c.label.toLowerCase()}
        {c.testRange ? <span className="muted"> (test range)</span> : null}
      </span>
      <input
        type="range"
        min={c.log ? 0 : c.min}
        max={c.log ? LOG_STEPS : c.max}
        step={c.log ? 1 : c.step}
        value={pos}
        aria-label={name}
        aria-valuetext={valueText(c, value)}
        onChange={(e) => onChange(fromPosition(c, Number(e.target.value)))}
      />
      <span className="small muted try-value">{valueText(c, value)}</span>
    </label>
  );
}

