// M22 U10e: judging an Arduino Uno R3 project in the agent eval. The idea list (data/eval/agent-uno.jsonl) says
// what each project must do, written by hand; the simulator checks that on the project's compiled program, so a
// project isn't called correct because the AI's own description of its code holds.
import type { Build } from "@breadpilot/circuit-core";
import type { Claim } from "@breadpilot/sim";

export interface UnoExpect {
  /** Claims with places: {red} = the LED of that colour, {led1} / {button1} / {pot1} = the first of its kind. */
  must?: Claim[];
  /** LED colours in the order they sit on the breadboard. */
  leds?: string[];
  /** Pins the idea asks for. */
  pins?: string[];
  /** The simulator's phrases can't say all the idea asks: a pass counts only after someone read the sketch. */
  read?: boolean;
}

const PREFIX: Record<string, string> = { led: "LED", button: "BTN", pot: "POT" };
const leds = (build: Build) => build.parts.filter((p) => p.type === "led-5mm");

/** The claims with this build's part names; a place nothing fits stays as it is (and can't be checked). */
export function mustClaims(must: Claim[], build: Build): Claim[] {
  const fill = (s: string) =>
    s.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const nth = /^(led|button|pot)(\d)$/.exec(name);
      if (nth) {
        const refs = build.parts.map((p) => p.ref).filter((r) => new RegExp(`^${PREFIX[nth[1]!]}\\d+$`).test(r)).sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, "")));
        return refs[Number(nth[2]) - 1] ?? whole;
      }
      const same = leds(build).filter((p) => p.props?.color === name);
      return same.length === 1 ? same[0]!.ref : whole;
    });
  return must.map((c) => ({ when: fill(c.when), then: fill(c.then) }));
}

/** LED colours from the first row of the breadboard down. */
export const ledOrder = (build: Build): string[] => [...leds(build)].sort((a, b) => Number.parseInt(a.legs.anode!, 10) - Number.parseInt(b.legs.anode!, 10)).map((p) => String(p.props?.color));

/** What is wrong with a finished project, in words; empty = it does what the idea asks, as far as checked. */
export function unoProblems(expect: UnoExpect, build: Build, pins: string[], run: { claims: { when: string; then: string; held: boolean | null }[]; findings: { code: string; message: string }[] }): string[] {
  const out: string[] = [];
  if (expect.leds && ledOrder(build).join() !== expect.leds.join()) out.push(`LEDs sit ${ledOrder(build).join(", ")}, not ${expect.leds.join(", ")}`);
  for (const pin of expect.pins ?? []) if (!pins.includes(pin)) out.push(`nothing is on ${pin}`);
  for (const c of run.claims) if (c.held !== true) out.push(`${c.held === null ? "couldn't check" : "doesn't do"}: when ${c.when}, ${c.then}`);
  // An input the program never looks at, or an output nothing changes (the simulator's warnings S004 and S003).
  for (const f of run.findings) if (f.code === "S003" || f.code === "S004") out.push(f.message);
  return out;
}
