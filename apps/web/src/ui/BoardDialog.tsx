// M22 U9c (owner, 14/12/2026: "make a pop up for which microcontroller to choice"): which board to build and
// code with. A card per board with its 3D picture, its name and its language; the picked one is marked.
// Picking one switches the Playground to that board (each board keeps its own circuit and code).
import { lazy, Suspense, useEffect, useRef } from "react";
import { BOARD_CHOICES, useBoardChoice } from "../boardChoice";
import { shownBoard, useApp } from "../store";
import { Icon } from "./Icon";

const BoardPreview = lazy(() => import("../scene/BoardPreview"));

/** One line on each board, from its board file's facts (voltages, language). */
const ABOUT: Record<string, string> = {
  "pico-2-w": "A 3.3 V board with Wi-Fi that sits in the breadboard.",
  "arduino-uno-r3": "A 5 V board that lies beside the breadboard. BreadPilot compiles your sketch for it.",
};

export function BoardDialog() {
  const open = useBoardChoice((s) => s.pickerOpen);
  const choice = useBoardChoice((s) => s.board);
  const chooseBoard = useApp((s) => s.chooseBoard);
  // In Build the picked card is the board on the table: an open project's own, else the choice.
  const building = useApp((s) => s.mode === "build");
  const board = useApp((s) => (s.mode === "build" ? shownBoard(s, choice) : choice));
  const openWork = useApp((s) => s.mode === "build" && (s.source.kind === "demo" || (!!s.agent.project && s.agent.project.id === s.source.id)));
  const close = useBoardChoice((s) => s.closePicker);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} className="settings board-dialog" aria-labelledby="board-title" onClose={close}>
      <header className="settings-head">
        <h2 id="board-title">Which microcontroller?</h2>
        <button type="button" className="icon-btn" aria-label="Close without changing the board" onClick={close}>
          <Icon name="x" />
        </button>
      </header>
      <div className="settings-body">
        <p className="muted small">{openWork
          ? "What's open on the table stays with its board. Picking the other board starts a new project; your projects stay in the list."
          : building
            ? "Pick the board your project is for. You can change it any time with the microcontroller button at the top."
            : "Learn, the Playground and Build all use the board you pick. Each board keeps its own circuit and code in the Playground."}</p>
        {/* The 3D pictures are only made while the pop-up is open. */}
        {open && (
          <ul className="board-grid">
            {BOARD_CHOICES.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="part-card board-card"
                  aria-pressed={board === c.id}
                  onClick={() => {
                    chooseBoard(c.id);
                    close();
                  }}
                >
                  <div className="part-3d">
                    <Suspense fallback={<span className="muted small">Loading…</span>}>
                      <BoardPreview boardId={c.id} label={c.name} />
                    </Suspense>
                  </div>
                  <h3>
                    {c.name}
                    {board === c.id && (
                      <span className="board-picked">
                        <Icon name="check" size={13} /> Picked
                      </span>
                    )}
                  </h3>
                  <p>
                    <strong>{c.language}.</strong> {ABOUT[c.id]}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
