// M22 U9c (decision D10; owner 14/12/2026: "make a pop up for which microcontroller to choice"): the board
// the learner works with, picked in a pop-up with a 3D picture of each (ui/BoardDialog.tsx): the Raspberry Pi
// Pico 2 W (pre-selected) or the Arduino Uno R3. The pop-up comes first on entering Build (owner,
// 15/12/2026) and the first time the Playground opens, and opens from the microcontroller button left of the
// modes (ui/ModeSwitch.tsx), in every mode. The
// Playground builds on it (each board keeps its own circuit and code); Learn shows the courses for it.
// Build makes new projects for it (U10d); a project keeps the board it was made for. Kept on this computer.
import { create } from "zustand";
import { PICO_2_W, UNO_R3 } from "@breadpilot/circuit-core";
import { usePlayground } from "./playground/playgroundStore";
import { useRun } from "./run/runStore";

/** The boards a learner can pick, in the order they stand on the table. */
export const BOARD_CHOICES = [
  { id: PICO_2_W.id, name: "Raspberry Pi Pico 2 W", language: "MicroPython" },
  { id: UNO_R3.id, name: "Arduino Uno R3", language: "Arduino C++" },
] as const;

const KEY = "breadpilot.board";
/** Set once the learner has answered the pop-up, so it opens by itself only the first time. */
const ASKED_KEY = "breadpilot.boardAsked";

function readAsked(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === "1" || localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

function readBoard(): string {
  try {
    const id = localStorage.getItem(KEY);
    if (id && BOARD_CHOICES.some((b) => b.id === id)) return id;
  } catch {
    // No storage: the Pico.
  }
  return PICO_2_W.id;
}

interface BoardChoice {
  board: string;
  setBoard(id: string): void;
  /** The pop-up is open. */
  pickerOpen: boolean;
  /** The learner has answered the pop-up before (on this computer). */
  asked: boolean;
  openPicker(): void;
  /** Closes the pop-up; the board stays as it is (the Pico, the first time). */
  closePicker(): void;
}

const markAsked = () => {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // No storage: asked again next time.
  }
};

export const useBoardChoice = create<BoardChoice>((set, get) => ({
  board: readBoard(),
  pickerOpen: false,
  asked: readAsked(),
  openPicker: () => set({ pickerOpen: true }),
  closePicker: () => {
    markAsked();
    set({ pickerOpen: false, asked: true });
  },
  setBoard: (id) => {
    if (id === get().board || !BOARD_CHOICES.some((b) => b.id === id)) return;
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // No storage: picked for this session only.
    }
    // A program running on the learning table was made for the other board.
    if (useRun.getState().run?.area === "learn") useRun.getState().close();
    set({ board: id });
    usePlayground.getState().setBoard(id);
  },
}));

// The Playground opens on the board picked last time.
usePlayground.getState().setBoard(useBoardChoice.getState().board);
