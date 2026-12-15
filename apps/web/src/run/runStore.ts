// One program run for the whole app (20.6a, user 03/12/2026: "the same 3D environment feedback" for
// lessons and for Build, AI-made or hand-built). A Run button anywhere starts it; the 3D table it
// runs on shows it live (LEDs glow, screens show their picture, buttons and knobs in 3D drive it);
// the run bar (RunBar.tsx) has Stop / Restart, errors, printed lines and the sensors that have no
// 3D handle. Only one program runs at a time: starting another stops the first.
import { create } from "zustand";
import { getBoard, type Build } from "@breadpilot/circuit-core";
import { applyEvents, electricalModel, emptyPreview, inputSlots, ledFullMa, type PreviewState, type SimError } from "@breadpilot/sim/model";
import { liveFrom, type LiveView } from "../scene/live";
import type { AreaId } from "../scene/room/layout";
import { controlsFor, controlWrites, type TryControl } from "../steps/tryControls";
import { BuzzerOut, buzzersOf, tonesOf, type Buzzer } from "./sound";

/** An LED on the Arduino Uno R3 looks fully bright from this current (mA): a white LED at 5 V through 330 Ω. */
const UNO_FULL_MA = 6;
/**
 * The current at which each LED is drawn fully bright: what its own circuit gives when its pin is on. On the Uno
 * never less than UNO_FULL_MA, so an LED with a big resistor looks dim (the Ohm's law lesson compares 330 Ω and 1 kΩ).
 */
export const fullCurrents = (own: Record<string, number>, boardId: string): Record<string, number> =>
  getBoard(boardId)?.codeLanguage === "arduino-cpp" ? Object.fromEntries(Object.entries(own).map(([ref, ma]) => [ref, Math.max(ma, UNO_FULL_MA)])) : own;

export type RunEnd = { ended: string; error?: SimError };

export interface RunRequest {
  /** What the run bar calls it ("Blink", the project's title). */
  title: string;
  code: string;
  build: Build;
  /** The parts' drivers (sh1106.py …) as files on the simulated Pico. */
  files: Record<string, string>;
  /** The table the circuit is on. */
  area: AreaId;
  /** An Arduino Uno R3 program, compiled (M22): runs on the emulated Uno instead of MicroPython. */
  hex?: string;
}

export interface Run extends RunRequest {
  /** Changes on every start, so a page knows whether "its" program is the one running. */
  id: number;
  running: boolean;
  end: RunEnd | null;
  state: PreviewState;
  controls: TryControl[];
  values: number[];
  ledFull: Record<string, number>;
  /** The circuit's buzzers, heard while it runs (20.6b). */
  buzzers: Record<string, Buzzer>;
  /** What the 3D table shows (LED levels, screen pixels); a new object only when that changed. */
  live: LiveView | null;
}

interface RunStore {
  run: Run | null;
  /** A 3D knob is being turned: the camera mustn't move with the drag. */
  grabbing: boolean;
  /** The buzzers are silenced (kept on this computer). */
  muted: boolean;
  toggleMute(): void;
  /** The run bar's "Show line N" for Build's code panel (`n` makes a repeat click count). */
  lineToShow: { line: number; n: number } | null;
  showLine(line: number): void;
  start(req: RunRequest): Promise<void>;
  stop(): void;
  restart(): void;
  /** Stops and closes the bar; the 3D circuit goes back to rest. */
  close(): void;
  /** Sets control i (a button 1 = pressed, a knob 0-1, a sensor in its units). */
  setValue(i: number, value: number): void;
  setGrabbing(on: boolean): void;
}

/** The running preview (not state: a handle to the worker). */
let preview: { set(i: number, v: number): void; stop(): void } | null = null;
let nextId = 1;
let restartAfterStop = false;

const MUTE_KEY = "breadpilot.runMuted";
function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export const useRun = create<RunStore>((set, get) => {
  const update = (f: (r: Run) => Partial<Run>) => {
    const r = get().run;
    if (r) set({ run: { ...r, ...f(r) } });
  };

  return {
    run: null,
    grabbing: false,
    muted: readMuted(),
    toggleMute: () => {
      const muted = !get().muted;
      try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      } catch {
        // No storage: muted for this session only.
      }
      set({ muted });
    },
    lineToShow: null,
    showLine: (line) => set((s) => ({ lineToShow: { line, n: (s.lineToShow?.n ?? 0) + 1 } })),

    start: async (req) => {
      preview?.stop();
      preview = null;
      const model = electricalModel(req.build);
      const controls = controlsFor(inputSlots(model), req.build, model);
      const id = nextId++;
      const run: Run = { ...req, id, running: true, end: null, state: emptyPreview(), controls, values: controls.map((c) => c.value), ledFull: fullCurrents(ledFullMa(model), req.build.boardId), buzzers: buzzersOf(model.actuators), live: null };
      set({ run });
      try {
        // MicroPython and the worker load on the first run only.
        const { startPreview, startUnoPreview, previewAvailable } = await import("@breadpilot/sim/browser");
        if (get().run?.id !== id) return;
        if (!previewAvailable()) throw new Error("The simulator needs BreadPilot's own page. Restart the app and try again.");
        const p = (req.hex !== undefined ? startUnoPreview : startPreview)({
          code: req.code,
          hex: req.hex ?? "",
          circuit: req.build,
          files: req.files,
          onEvents: (events) => {
            const r = get().run;
            if (r?.id !== id) return;
            const state = applyEvents(r.state, events);
            set({ run: { ...r, state, live: liveFrom(state, r.ledFull, r.area, r.live) } });
          },
          onEnd: (e) => {
            if (get().run?.id === id) update(() => ({ running: false, end: e }));
            if (preview === p) preview = null;
            if (restartAfterStop) {
              restartAfterStop = false;
              const r = get().run;
              if (r) void get().start(r);
            }
          },
        });
        preview = p;
        // The controls as they are now (a switch left on, a knob turned before Run).
        controls.forEach((c, i) => {
          for (const [slot, v] of controlWrites(c, run.values[i] ?? c.value)) p.set(slot, v);
        });
      } catch (err) {
        if (get().run?.id === id) update(() => ({ running: false, end: { ended: "error", error: { type: "Preview", message: (err as Error).message, traceback: "" } } }));
      }
    },

    stop: () => preview?.stop(),

    restart: () => {
      const r = get().run;
      if (!r) return;
      if (preview) {
        restartAfterStop = true;
        preview.stop();
      } else void get().start(r);
    },

    close: () => {
      restartAfterStop = false;
      preview?.stop();
      preview = null;
      set({ run: null, grabbing: false });
    },

    setValue: (i, value) => {
      const r = get().run;
      const c = r?.controls[i];
      if (!r || !c || r.values[i] === value) return;
      update((x) => ({ values: x.values.map((v, n) => (n === i ? value : v)) }));
      if (preview) for (const [slot, v] of controlWrites(c, value)) preview.set(slot, v);
    },

    setGrabbing: (grabbing) => set({ grabbing }),
  };
});

/** Controls a person handles on the 3D part itself: buttons, switches, knobs (sensors stay in the bar). */
export const isPhysical = (c: TryControl) => c.kind === "hold" || c.kind === "side" || (c.kind === "toggle" && (c.label === "Tilted" || c.label === "Magnet near")) || (c.kind === "slider" && c.label === "Knob");

// The buzzers follow the run: a tone while the program drives one, silence once it stops, closes or
// is muted (20.6b). The audio starts only when something sounds.
const speakers = new BuzzerOut();
useRun.subscribe((s) => speakers.play(s.run ? tonesOf(s.run.buzzers, s.run.state.modules, s.run.running && !s.muted) : {}));
