// "Same circuit?" for tasks: two builds are the same when the same part legs and Pico pins are
// joined, wherever on the breadboard that happens (another row, the other rail, a jumper instead
// of a shared strip). Parts are matched by ref (LED1 is LED1); all GND pins count as one GND.
import { buildNets, resolveBuild, type Build } from "@breadpilot/circuit-core";

export interface Sameness {
  same: boolean;
  /** Connections the target has and the build doesn't, in words ("LED1.cathode – GND"). */
  missing: string[];
  /** Connections the build has and the target doesn't. */
  extra: string[];
}

/** Each net with at least two members (legs or pins), as sorted "a – b – c" strings. */
export function connections(build: Build): string[] {
  const { resolved } = resolveBuild(build);
  if (!resolved) throw new Error("the circuit doesn't resolve");
  const nets = buildNets(resolved);
  const out = new Set<string>();
  for (const net of nets.all) {
    const members = new Set<string>();
    for (const l of net.legs) members.add(`${l.part.ref}.${l.leg.id}`);
    for (const p of net.pins) members.add(p.type === "ground" ? "GND" : `${p.name} (pin ${p.phys})`);
    if (members.size >= 2) out.add([...members].sort().join(" – "));
  }
  return [...out].sort();
}

export function sameConnections(build: Build, target: Build): Sameness {
  const a = new Set(connections(build));
  const b = new Set(connections(target));
  const missing = [...b].filter((x) => !a.has(x));
  const extra = [...a].filter((x) => !b.has(x));
  return { same: missing.length === 0 && extra.length === 0, missing, extra };
}
