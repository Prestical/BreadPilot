// 20.6c: a bench's state: the hand-built circuit, the tool in hand (a part from the tray, a wire,
// remove), the half-made action (a first leg, a wire's first end) and an undo history. The circuit
// is kept on this computer under the bench's key. Two benches: the Playground's own, and the one a
// lesson's "Your turn" page builds on (20.6e: its key follows the page). The rules are in playground.ts.
import { create } from "zustand";
import type { Build, Part } from "@breadpilot/circuit-core";
import type { Target } from "../scene/targets";
import { targetKey } from "../scene/targets";
import { PICO_2_W } from "@breadpilot/circuit-core";
import { addPart, addWire, boardOf, defOf, emptyBuild, holeProblem, legByLeg, legsAt, nextRef, removePart, removeWire, type Result } from "./playground";

export type Tool =
  | { kind: "place"; type: string; props: NonNullable<Part["props"]>; legs: Record<string, string> }
  | { kind: "wire"; from: Target | null }
  | { kind: "remove" }
  | null;

export interface Note {
  ok: boolean;
  text: string;
}

export interface PlaygroundStore {
  /** Where this bench's circuit is kept ("" = nowhere yet: a your-turn bench before its page opens). */
  key: string;
  /**
   * Opens the bench kept under another key (a your-turn page); the tool and history start fresh. A
   * bench with nothing kept yet starts as a copy of `seed`'s (the lesson's previous your-turn page).
   */
  open(key: string, seed?: string, boardId?: string): void;
  /**
   * Builds on another board (M22, the room's board picker): each board has its own circuit and code,
   * kept under the bench's key (the Pico's, as before) or `<key>.<board id>`.
   */
  setBoard(boardId: string): void;
  build: Build;
  past: Build[];
  tool: Tool;
  /** The hole, pin or rail under the pointer (the ghost part or wire follows it). */
  hover: Target | null;
  /** What just happened, or what to click next. */
  note: Note | null;
  /** Holes, pins and parts lit while the learner looks at a problem in the list. */
  spot: string[];
  /** The program for the circuit (20.6d), "" until the learner starts one. */
  code: string;
  codeOpen: boolean;
  /** A line to point at in the editor (a code problem, a crash in the run), `n` counts repeats. */
  lineToShow: { line: number; n: number } | null;
  setCode(code: string): void;
  setCodeOpen(open: boolean): void;
  showLine(line: number): void;
  pickPart(type: string): void;
  setProp(key: string, value: string | number): void;
  pickWire(): void;
  pickRemove(): void;
  drop(): void;
  click(t: Target): void;
  clickPart(ref: string): void;
  clickWire(index: number): void;
  setHover(t: Target | null): void;
  setSpot(keys: string[]): void;
  undo(): void;
  clear(): void;
}

const MAX_UNDO = 50;

function load(key: string, boardId: string = PICO_2_W.id): { build: Build; code: string } {
  const empty = emptyBuild(boardId);
  try {
    const raw = key ? localStorage.getItem(key) : null;
    const b = raw ? (JSON.parse(raw) as Partial<Build> & { code?: unknown }) : null;
    if (b && Array.isArray(b.parts) && Array.isArray(b.wires)) return { build: { ...empty, parts: b.parts, wires: b.wires }, code: typeof b.code === "string" ? b.code : "" };
  } catch {
    // Unreadable or no storage: start with an empty board.
  }
  return { build: empty, code: "" };
}

/** Where a bench keeps a board's circuit: the Pico's under the bench's own key (as before M22). */
const boardKey = (base: string, boardId: string) => (!base || boardId === PICO_2_W.id ? base : `${base}.${boardId}`);

/** The circuit and its program, kept on this computer. */
function save(key: string, b: Build, code: string) {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify({ parts: b.parts, wires: b.wires, code }));
  } catch {
    // No storage: kept for this session only.
  }
}


/** What to click next for a part being placed leg by leg. */
export function legPrompt(build: Build, type: string, legs: Record<string, string>): string {
  const def = defOf(type)!;
  const ref = nextRef(build, type);
  const next = def.legs.find((l) => !legs[l.id]);
  if (!next) return "";
  const first = Object.keys(legs).length === 0;
  return `${first ? "Click" : "Now click"} the hole for ${ref}'s ${next.label}.`;
}

export function placePrompt(build: Build, type: string): string {
  if (legByLeg(type)) return legPrompt(build, type, {});
  const def = defOf(type)!;
  return `Click the hole for ${nextRef(build, type)}'s ${def.legs[0]!.label}; its other legs go into the rows below.`;
}

/** A bench kept under `key` ("" for one that opens its key later). */
export const createBench = (key: string) => create<PlaygroundStore>((set, get) => {
  const saved = load(key);
  /** The bench's own key (the Pico's); a board's circuit is kept beside it. */
  let base = key;
  /** Applies a change: kept, saved, and undoable. */
  const apply = (r: Result, after: Partial<PlaygroundStore> = {}) => {
    if (!r.ok) return set({ note: { ok: false, text: r.message } });
    const past = [...get().past, get().build].slice(-MAX_UNDO);
    save(get().key, r.build, get().code);
    set({ build: r.build, past, note: { ok: true, text: r.message }, spot: [], ...after });
  };

  return {
    key,
    open: (next, seed, boardId) => {
      if (next === get().key) return;
      base = next;
      let b = load(next, boardId);
      if (!b.build.parts.length && !b.build.wires.length && seed) b = load(seed, boardId);
      set({ key: next, build: b.build, code: b.code, past: [], tool: null, hover: null, note: null, spot: [], codeOpen: false, lineToShow: null });
    },
    setBoard: (boardId) => {
      if (boardId === get().build.boardId) return;
      const next = boardKey(base, boardId);
      const b = load(next, boardId);
      set({ key: next, build: b.build, code: b.code, past: [], tool: null, hover: null, note: null, spot: [], codeOpen: false, lineToShow: null });
    },
    build: saved.build,
    code: saved.code,
    codeOpen: false,
    lineToShow: null,
    setCode: (code) => {
      save(get().key, get().build, code);
      set({ code });
    },
    setCodeOpen: (codeOpen) => set({ codeOpen }),
    showLine: (line) => set((st) => ({ codeOpen: true, lineToShow: { line, n: (st.lineToShow?.n ?? 0) + 1 } })),
    past: [],
    tool: null,
    hover: null,
    note: null,
    spot: [],

    pickPart: (type) => {
      const def = defOf(type);
      if (!def) return;
      const props = Object.fromEntries(Object.entries(def.props ?? {}).map(([k, p]) => [k, p.default]));
      set({ tool: { kind: "place", type, props, legs: {} }, note: { ok: true, text: placePrompt(get().build, type) } });
    },
    setProp: (key, value) => {
      const tool = get().tool;
      if (tool?.kind === "place") set({ tool: { ...tool, props: { ...tool.props, [key]: value } } });
    },
    pickWire: () => set({ tool: { kind: "wire", from: null }, note: { ok: true, text: `Click where the wire starts: a hole, ${boardOf(get().build).placement.kind === "beside" ? "one of the Uno's header sockets" : "a Pico pin"} or a rail.` } }),
    pickRemove: () => set({ tool: { kind: "remove" }, note: { ok: true, text: "Click a part or a wire to take it off the board." } }),
    drop: () => set({ tool: null, note: null }),

    click: (t) => {
      const { tool, build } = get();
      if (!tool) return set({ note: { ok: false, text: "Pick a part or Wire first." } });
      if (tool.kind === "wire") {
        if (!tool.from) return set({ tool: { kind: "wire", from: t }, note: { ok: true, text: "Now click where the other end goes." } });
        return apply(addWire(build, tool.from, t), { tool: { kind: "wire", from: null } });
      }
      if (tool.kind === "remove") {
        // A hole: the part with a leg in it, else the wire that ends there.
        const key = targetKey(t);
        const part = build.parts.find((p) => Object.values(p.legs).includes(key));
        if (part) return apply(removePart(build, part.ref));
        return set({ note: { ok: false, text: "Nothing there to take off. Click the part or the wire itself." } });
      }
      // Placing a part: only into holes.
      if (t.kind !== "hole") return set({ note: { ok: false, text: t.kind === "pin" ? (boardOf(build).placement.kind === "beside" ? "That's one of the Uno's header sockets. Parts go into free holes; a wire joins them to the socket." : "That's a Pico pin. Parts go into free holes; a wire joins them to the pin.") : "Parts go into the holes in the middle. Use a wire to reach a rail." } });
      if (!legByLeg(tool.type)) {
        const legs = legsAt(tool.type, t.key);
        if (typeof legs === "string") return set({ note: { ok: false, text: legs } });
        return apply(addPart(build, tool.type, legs, tool.props), { tool: { ...tool, legs: {} } });
      }
      if (Object.values(tool.legs).includes(t.key)) return set({ note: { ok: false, text: "The other leg is already in that hole. Pick another one." } });
      const def = defOf(tool.type)!;
      const leg = def.legs.find((l) => !tool.legs[l.id])!;
      const legs = { ...tool.legs, [leg.id]: t.key };
      if (Object.keys(legs).length < def.legs.length) {
        // The first leg must fit on its own (not under the Pico, not in a taken hole).
        const problem = holeProblem(build, t.key);
        if (problem) return set({ note: { ok: false, text: problem } });
        return set({ tool: { ...tool, legs }, note: { ok: true, text: legPrompt(build, tool.type, legs) } });
      }
      const r = addPart(build, tool.type, legs, tool.props);
      if (!r.ok) return set({ tool: { ...tool, legs: {} }, note: { ok: false, text: `${r.message} Start again with the first leg.` } });
      apply(r, { tool: { ...tool, legs: {} } });
    },

    clickPart: (ref) => {
      const { tool, build } = get();
      if (tool?.kind === "remove") return apply(removePart(build, ref));
      if (tool?.kind === "wire") return set({ note: { ok: false, text: `A wire goes into a free hole in the same row as ${ref}'s leg, not onto the part.` } });
      set({ note: { ok: true, text: `${ref}: pick Remove, then click it, to take it off.` } });
    },

    clickWire: (index) => {
      const { tool, build } = get();
      if (tool?.kind === "remove") return apply(removeWire(build, index));
      set({ note: { ok: true, text: "Pick Remove, then click the wire, to take it out." } });
    },

    setHover: (hover) => {
      const now = get().hover;
      if ((now && hover && targetKey(now) === targetKey(hover)) || (!now && !hover)) return;
      set({ hover });
    },
    setSpot: (spot) => set({ spot }),

    undo: () => {
      const past = get().past;
      const last = past.at(-1);
      if (!last) return;
      save(get().key, last, get().code);
      set({ build: last, past: past.slice(0, -1), note: { ok: true, text: "Undone." }, spot: [] });
    },

    clear: () => {
      if (!get().build.parts.length && !get().build.wires.length) return;
      apply({ ok: true, build: emptyBuild(get().build.boardId), message: "The board is empty. Undo brings it back." });
    },
  };
});

export type Bench = ReturnType<typeof createBench>;
/** The Playground's own bench. */
export const usePlayground = createBench("breadpilot.playground");
/** The bench of the lesson's "Your turn" page (opened per page by the app). */
export const useTurnBench = createBench("");
