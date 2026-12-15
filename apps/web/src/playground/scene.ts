// 20.6c: what the learning table shows in the Playground: the hand-built circuit, plus a see-through
// ghost of what the next click would add (the part under the pointer, the wire from its first end).
// The circuit's own scene is made once per change (playgroundBoard); the ghost is laid over it on
// every hover (withGhost), so the parts already on the board keep their shapes.
import { PICO_2_W, resolveBuild, type Build, type Resolved } from "@breadpilot/circuit-core";
import { resolvedWires, type SceneModel, type ScenePart, type SceneWire } from "../scene/model";
import { targetKey, type Target } from "../scene/targets";
import { addPart, addWire, defOf, legByLeg, legsAt, withRoles } from "./playground";
import type { Tool } from "./playgroundStore";

export interface Table {
  model: SceneModel;
  resolved: Resolved | null;
}

export function playgroundBoard(build: Build): Table {
  const { resolved } = resolveBuild(withRoles(build));
  if (!resolved) return { model: { pico: "done", ...(build.boardId === PICO_2_W.id ? {} : { board: build.boardId }), parts: [], wires: [], highlights: [], focus: null }, resolved };
  const parts: ScenePart[] = resolved.parts.map((part) => ({ part, state: "done" }));
  const wires = resolvedWires(resolved, build.wires, () => "done");
  // The Uno (M22) is drawn beside the breadboard; the Pico's model stays as it always was.
  const board = build.boardId === PICO_2_W.id ? {} : { board: build.boardId };
  return { model: { pico: "done", ...board, parts, wires, highlights: [], focus: null }, resolved };
}

/** The part or wire the next click would add, see-through, or nothing. */
export function ghostOf(build: Build, tool: Tool, hover: Target | null): { part?: ScenePart; wire?: SceneWire } {
  if (!tool || !hover || tool.kind === "remove") return {};
  if (tool.kind === "wire") {
    if (!tool.from || targetKey(tool.from) === targetKey(hover)) return {};
    const r = addWire(build, tool.from, hover);
    if (!r.ok) return {};
    const { resolved } = resolveBuild(r.build);
    const last = r.build.wires.length - 1;
    const w = resolved ? resolvedWires(resolved, r.build.wires, (i) => (i === last ? "ghost" : null))[0] : undefined;
    return w ? { wire: { ...w, id: "ghost-wire" } } : {};
  }
  if (hover.kind !== "hole") return {};
  let legs: Record<string, string> | string;
  if (legByLeg(tool.type)) {
    const def = defOf(tool.type)!;
    const missing = def.legs.filter((l) => !tool.legs[l.id]);
    // The last leg follows the pointer; before the first leg there's nothing to draw yet.
    if (missing.length !== 1) return {};
    legs = { ...tool.legs, [missing[0]!.id]: hover.key };
  } else legs = legsAt(tool.type, hover.key);
  if (typeof legs === "string") return {};
  const r = addPart(build, tool.type, legs, tool.props);
  if (!r.ok) return {};
  const part = resolveBuild(r.build).resolved?.parts.at(-1);
  return part ? { part: { key: "ghost-part", part, state: "ghost" } } : {};
}

/** The table's scene: the board, the ghost, and the holes being pointed at or looked at. */
export function withGhost(board: Table, build: Build, tool: Tool, hover: Target | null, spot: string[]): Table {
  const ghost = ghostOf(build, tool, hover);
  const highlights = [...spot];
  if (tool?.kind === "wire" && tool.from) highlights.push(targetKey(tool.from));
  if (tool?.kind === "place") highlights.push(...Object.values(tool.legs));
  if (!ghost.part && !ghost.wire && !highlights.length) return board;
  return {
    resolved: board.resolved,
    model: {
      ...board.model,
      parts: ghost.part ? [...board.model.parts, ghost.part] : board.model.parts,
      wires: ghost.wire ? [...board.model.wires, ghost.wire] : board.model.wires,
      highlights,
    },
  };
}

/**
 * A your-turn page's answer (20.6e), laid over the learner's bench see-through: the lesson's
 * circuit, every part and wire as a ghost. Only after the last hint; the learner's own parts stay.
 */
export function withAnswer(table: Table, answer: Build): Table {
  const { resolved } = resolveBuild(answer);
  if (!resolved) return table;
  const parts: ScenePart[] = resolved.parts.map((part) => ({ key: `answer-${part.ref}`, part, state: "ghost" }));
  const wires = resolvedWires(resolved, answer.wires, () => "ghost").map((w) => ({ ...w, id: `answer-${w.id}` }));
  return { ...table, model: { ...table.model, parts: [...table.model.parts, ...parts], wires: [...table.model.wires, ...wires] } };
}
