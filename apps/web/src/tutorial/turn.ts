// 20.6e: "Your turn" pages. The learner builds the page's circuit on the learning table with the
// Playground's tools, the build steps hidden. "Check my circuit" decides with code only: the
// validator (safe), the same connections as the lesson's circuit wherever they sit on the board
// (sameConnections), and the same part values (a 330 Ω resistor, a red LED). Hints come one at a
// time, from the idea to where things go; the last one can also lay the answer on the table,
// see-through. Pure functions, golden-tested in test/turn.test.ts.
import { getComponent, type Build } from "@breadpilot/circuit-core";
import { connections, sameConnections, type Checks } from "@breadpilot/lessons";
import { check, circuitOf } from "../playground/playground";

export interface TurnState {
  /** How many hints are shown (0 = none yet). */
  hints: number;
  /** The answer circuit is laid on the table (only once every hint is shown). */
  answer: boolean;
  /** The last check passed: Next is open. */
  passed: boolean;
  /** What the last check said. */
  result: TurnResult | null;
}

export interface TurnResult {
  passed: boolean;
  /** What isn't right yet, in words, most important first. */
  problems: string[];
}

export const NEW_TURN: TurnState = { hints: 0, answer: false, passed: false, result: null };

/** Shows the next hint (none past the last). */
export const moreHint = (t: TurnState, hintCount: number): TurnState => ({ ...t, hints: Math.min(hintCount, t.hints + 1) });

/** The answer on the table can be shown only once every hint is (the ladder's last rung). */
export const canShowAnswer = (t: TurnState, hintCount: number): boolean => t.hints >= hintCount;

export const toggleAnswer = (t: TurnState, hintCount: number): TurnState => (canShowAnswer(t, hintCount) ? { ...t, answer: !t.answer } : t);

/** A net member in words: "LED1.cathode" → "LED1's cathode"; pins stay as they are. */
const said = (m: string) => {
  const x = /^([A-Z]+\d+)\.(.+)$/.exec(m);
  return x ? `${x[1]}'s ${x[2]}` : m;
};
/** Pins and GND first, so the pair named is easy to find on the board. */
const rank = (m: string) => (/^GND$|\(pin \d+\)$/.test(m) ? 0 : 1);

/**
 * How `a`'s nets differ from `b`'s, in wires: for each net of `b`, its members fall into k nets of
 * `a`, so k - 1 joins are missing. One missing join is named (a pin or GND first). Comparing whole
 * nets instead would call the GND net "wrong" when only the LED's GND wire is missing.
 */
function joinsMissing(a: string[][], b: string[][]): { count: number; example?: [string, string] } {
  const netOf = new Map<string, number>();
  a.forEach((net, i) => net.forEach((m) => netOf.set(m, i)));
  let count = 0;
  let example: [string, string] | undefined;
  for (const net of b) {
    const groups = new Map<string, string[]>();
    for (const m of net) {
      const g = netOf.has(m) ? `n${netOf.get(m)}` : `alone:${m}`;
      groups.set(g, [...(groups.get(g) ?? []), m]);
    }
    if (groups.size < 2) continue;
    count += groups.size - 1;
    if (!example) {
      const firsts = [...groups.values()].map((ms) => [...ms].sort((x, y) => rank(x) - rank(y))[0]!).sort((x, y) => rank(x) - rank(y));
      example = [firsts[0]!, firsts[1]!];
    }
  }
  return example ? { count, example } : { count };
}
const nets = (b: Build) => connections(b).map((c) => c.split(" – "));

const valueText = (k: string, v: string | number | undefined) => (v === undefined ? "the default" : k === "ohms" ? `${Number(v) >= 1000 ? `${Number(v) / 1000} kΩ` : `${v} Ω`}` : String(v));

/**
 * The page's checks on the learner's circuit. Only what code can decide: no validator errors
 * (always: nothing unsafe passes, whatever the page's `safe` says), and `same` (the same
 * connections and part values as that circuit). Claims and code checks belong to code pages; a
 * your-turn page checks the circuit.
 */
export function checkTurn(build: Build, checks: Checks, circuits: Record<string, Build>): TurnResult {
  const problems: string[] = [];
  if (!build.parts.length) return { passed: false, problems: ["The board is empty. Put the parts on it and wire them."] };
  const { findings, errors } = check(build);
  if (errors) problems.push(...findings.filter((f) => f.issue.severity === "error").map((f) => `Unsafe: ${f.issue.message}`));
  const target = checks.same ? circuits[checks.same] : undefined;
  if (target) {
    // Parts first: the same parts, with the same values (a 10 kΩ where 330 Ω belongs lights nothing).
    for (const want of target.parts) {
      const have = build.parts.find((p) => p.ref === want.ref);
      const name = getComponent(want.type)?.name ?? want.type;
      if (!have || have.type !== want.type) {
        problems.push(`${want.ref} (${name}) isn't on the board yet.`);
        continue;
      }
      for (const [k, v] of Object.entries(want.props ?? {})) {
        if (have.props?.[k] !== v) problems.push(`${want.ref} should be ${valueText(k, v)}; yours is ${valueText(k, have.props?.[k])}. Remove it and pick the right one.`);
      }
    }
    for (const p of build.parts) if (!target.parts.some((t) => t.ref === p.ref)) problems.push(`${p.ref} isn't part of this circuit. Take it off.`);
    if (!problems.length && !sameConnections(circuitOf(build), target).same) {
      // Gentle: how many wires, and one join to look at. The hints say more.
      const mine = nets(circuitOf(build));
      const want = nets(target);
      const missing = joinsMissing(mine, want);
      const extra = joinsMissing(want, mine);
      if (missing.example) problems.push(`${missing.count} join${missing.count > 1 ? "s are" : " is"} still missing, for example ${said(missing.example[0])} and ${said(missing.example[1])}.`);
      if (extra.example) problems.push(`${extra.count} join${extra.count > 1 ? "s" : ""} too many: ${said(extra.example[0])} and ${said(extra.example[1])} shouldn't be joined.`);
    }
  }
  return { passed: problems.length === 0, problems };
}
