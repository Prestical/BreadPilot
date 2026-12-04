// Lesson text (M20 20.4b): **bold** key words (with the glossary's meaning), `code`, and {…} values
// filled from the circuit and the board (packages/lessons text.ts), so a number in a lesson is the
// one the simulator computes.
import { Fragment, createContext, useContext, useMemo } from "react";
import { getBoard, PICO_2_W, type Build } from "@breadpilot/circuit-core";
import { fillText } from "@breadpilot/lessons";
import { electricalModel, ledFullMa } from "@breadpilot/sim/model";

export interface TextScope {
  board: string;
  glossary: Record<string, string>;
  circuits: Record<string, Build>;
  /** The circuit a value without `@` reads. */
  circuit?: string;
}

export const TextScopeContext = createContext<TextScope>({ board: PICO_2_W.id, glossary: {}, circuits: {} });

const ledCurrents = (b: Build) => ledFullMa(electricalModel(b));

/** Splits **bold** and `code` marks (the lesson linter guarantees they're balanced). */
export function marks(text: string): { kind: "text" | "bold" | "code"; text: string }[] {
  const out: { kind: "text" | "bold" | "code"; text: string }[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    out.push(m[1] !== undefined ? { kind: "bold", text: m[1] } : { kind: "code", text: m[2]! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export function RichText({ text }: { text: string }) {
  const scope = useContext(TextScopeContext);
  const filled = useMemo(() => {
    const board = getBoard(scope.board) ?? PICO_2_W;
    return fillText(text, { board, circuits: scope.circuits, ...(scope.circuit ? { circuit: scope.circuit } : {}), ledCurrents }).text;
  }, [text, scope]);
  return (
    <>
      {marks(filled).map((m, i) => {
        if (m.kind === "code") return <code key={i}>{m.text}</code>;
        if (m.kind === "bold") {
          const meaning = scope.glossary[m.text.toLowerCase()];
          return meaning ? (
            <strong key={i} className="term" title={meaning}>
              {m.text}
            </strong>
          ) : (
            <strong key={i}>{m.text}</strong>
          );
        }
        return <Fragment key={i}>{m.text}</Fragment>;
      })}
    </>
  );
}
