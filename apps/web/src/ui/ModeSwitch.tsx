// M20 20.1: Learn | Playground | Build. Switching turns the camera round to the other table
// (Workbench's camera rig); the Playground (20.6c) is at the learning table, looking at the board.
import { useApp, type Mode } from "../store";
import { Icon, type IconName } from "./Icon";

const MODES: { id: Mode; label: string; icon: IconName; hint: string; beta?: boolean }[] = [
  { id: "learn", label: "Learn", icon: "book", hint: "Lessons at the whiteboard and the learning table" },
  { id: "playground", label: "Playground", icon: "pointer", hint: "Build a circuit by hand at the learning table (beta)", beta: true },
  { id: "build", label: "Build", icon: "sparkle", hint: "Describe an idea and the AI plans, wires and codes it" },
];

export function ModeSwitch() {
  const mode = useApp((s) => s.mode);
  const setMode = useApp((s) => s.setMode);
  return (
    <div className="mode-switch" role="group" aria-label="Mode" data-tour="mode">
      {MODES.map((m) => (
        <button key={m.id} type="button" aria-pressed={mode === m.id} title={m.hint} onClick={() => setMode(m.id)}>
          <Icon name={m.icon} /> {m.label}
          {m.beta && <span className="beta-badge">Beta</span>}
        </button>
      ))}
    </div>
  );
}
