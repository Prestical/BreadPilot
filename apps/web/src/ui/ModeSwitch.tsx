// M20 20.1: Learn | Playground | Build. Switching turns the camera round to the other table
// (Workbench's camera rig); the Playground (20.6c) is at the learning table, looking at the board.
// M22 U10d (owner, 15/12/2026): the board choice is part of the Build button, shown only in Build; in the
// other modes the button just says Build. Entering Build asks for the board first (store enterBuild).
import { boardName } from "../boards";
import { useBoardChoice } from "../boardChoice";
import { shownBoard, useApp, type Mode } from "../store";
import { Icon, type IconName } from "./Icon";

const MODES: { id: Mode; label: string; icon: IconName; hint: string; beta?: boolean }[] = [
  { id: "learn", label: "Learn", icon: "book", hint: "Lessons at the whiteboard and the learning table" },
  { id: "playground", label: "Playground", icon: "pointer", hint: "Build a circuit by hand at the learning table (beta)", beta: true },
  { id: "build", label: "Build", icon: "sparkle", hint: "Describe an idea and the AI plans, wires and codes it" },
];

export function ModeSwitch() {
  const mode = useApp((s) => s.mode);
  const setMode = useApp((s) => s.setMode);
  const enterBuild = useApp((s) => s.enterBuild);
  const busy = useApp((s) => s.agent.busy);
  const picked = useBoardChoice((s) => s.board);
  const openPicker = useBoardChoice((s) => s.openPicker);
  const board = boardName(useApp((s) => shownBoard(s, picked)));
  return (
    <div className="mode-switch" role="group" aria-label="Mode" data-tour="mode">
      {MODES.map((m) => m.id === "build" ? (
        // One pill: "Build" and, in Build mode, the board it builds for.
        <span key={m.id} className={`mode-build${mode === "build" ? " on" : ""}`}>
          <button type="button" aria-pressed={mode === "build"} title={m.hint} onClick={() => (mode === "build" ? !busy && openPicker() : enterBuild())}>
            <Icon name={m.icon} /> {m.label}
          </button>
          {mode === "build" && (
            <button type="button" className="mode-board" disabled={busy} aria-haspopup="dialog" aria-label={`Board: ${board}. Change the board`} title={`Building for the ${board}. Click to change.`} onClick={openPicker}>
              <Icon name="chip" size={14} /> <span className="mode-board-name">{board}</span> <Icon name="chevron-down" size={13} />
            </button>
          )}
        </span>
      ) : (
        <button key={m.id} type="button" aria-pressed={mode === m.id} title={m.hint} onClick={() => setMode(m.id)}>
          <Icon name={m.icon} /> {m.label}
          {m.beta && <span className="beta-badge">Beta</span>}
        </button>
      ))}
    </div>
  );
}
