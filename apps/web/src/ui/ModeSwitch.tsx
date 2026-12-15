// M20 20.1: Learn | Playground | Build. Switching turns the camera round to the other table
// (Workbench's camera rig); the Playground (20.6c) is at the learning table, looking at the board.
// M22 (owner, 15/12/2026): the microcontroller has its own button, left of the modes, for all of them: it
// opens the pop-up (ui/BoardDialog.tsx), and the pick changes Learn, the Playground and new projects in Build.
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
  // In Build an open project keeps the board it was made for; elsewhere it is the pick.
  const board = boardName(useApp((s) => (s.mode === "build" ? shownBoard(s, picked) : picked)));
  return (
    <div className="mode-bar">
      <button type="button" className="board-btn" data-tour="board" disabled={busy} aria-haspopup="dialog" aria-label={`Microcontroller: ${board}. Change it`} title="Change the microcontroller" onClick={openPicker}>
        <Icon name="chip" /> {board} <Icon name="chevron-down" size={13} />
      </button>
      <div className="mode-switch" role="group" aria-label="Mode" data-tour="mode">
        {MODES.map((m) => (
          <button key={m.id} type="button" aria-pressed={mode === m.id} title={m.hint} onClick={() => (m.id === mode ? undefined : m.id === "build" ? enterBuild() : setMode(m.id))}>
            <Icon name={m.icon} /> {m.label}
            {m.beta && <span className="beta-badge">Beta</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
