// Lesson text: plain text with **bold** and `code` only, and values the app fills in so a text can
// never drift from what the simulator and the board data say:
//   {current:LED1}      the LED's current when its pin drives it ("3.9 mA"), from the circuit solver
//   {ohms:R1}           a resistor's value ("330 Ω")
//   {pin:GP16}          the Pico pin number of a GPIO ("pin 21")
//   {gpio:21}           the GPIO name of a Pico pin ("GP16")
// `{current:LED1@c2}` reads circuit c2; without `@` the page's circuit (or the lesson's only one).
import { formatOhms, pinByGpio, pinByPhys, type Board, type Build } from "@breadpilot/circuit-core";

export const VALUE = /\{([a-z]+):([^}@\s]+)(?:@([A-Za-z][A-Za-z0-9_-]*))?\}/g;
const KINDS = ["current", "ohms", "pin", "gpio"] as const;

export interface TextContext {
  board: Board;
  circuits: Record<string, Build>;
  /** The circuit a value without `@` reads. */
  circuit?: string;
  /** LED currents in mA per ref (the simulator's solver); without it {current:…} can't be filled. */
  ledCurrents?: (build: Build) => Record<string, number>;
}

/** Problems with the text's markup: unbalanced **, HTML, unknown {…} values. */
export function markupProblems(text: string): string[] {
  const out: string[] = [];
  if ((text.match(/\*\*/g) ?? []).length % 2) out.push("a **bold** isn't closed");
  if ((text.match(/`/g) ?? []).length % 2) out.push("a `code` mark isn't closed");
  if (/<\/?[A-Za-z][^>]*>/.test(text)) out.push("HTML isn't allowed in lesson text");
  for (const m of text.matchAll(/\{([^}]*)\}/g)) {
    const kind = /^([a-z]+):/.exec(m[1]!)?.[1];
    if (!kind || !(KINDS as readonly string[]).includes(kind)) out.push(`unknown value "{${m[1]}}" (known: ${KINDS.map((k) => `{${k}:…}`).join(", ")})`);
  }
  return out;
}

const mA = (v: number) => `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} mA`;

/** Fills the {…} values. Each value that can't be filled leaves its text and adds an error. */
export function fillText(text: string, ctx: TextContext): { text: string; errors: string[] } {
  const errors: string[] = [];
  const cache = new Map<string, Record<string, number>>();
  const out = text.replace(VALUE, (whole, kind: string, arg: string, at?: string) => {
    // Unknown kinds are markupProblems' to report.
    if (!(KINDS as readonly string[]).includes(kind)) return whole;
    const name = at ?? ctx.circuit;
    const build = name ? ctx.circuits[name] : undefined;
    const needBuild = () => {
      if (!build) errors.push(`${whole}: ${name ? `no circuit "${name}"` : "no circuit to read (add @<circuit>)"}`);
      return build;
    };
    switch (kind) {
      case "pin": {
        const pin = pinByGpio(ctx.board, arg);
        if (!pin) break;
        return `pin ${pin.phys}`;
      }
      case "gpio": {
        const pin = /^\d+$/.test(arg) ? pinByPhys(ctx.board, Number(arg)) : undefined;
        if (!pin) break;
        return pin.gpio !== undefined ? `GP${pin.gpio}` : pin.name;
      }
      case "ohms": {
        const b = needBuild();
        if (!b) return whole;
        const part = b.parts.find((p) => p.ref === arg);
        const ohms = Number(part?.props?.ohms);
        if (!part || !Number.isFinite(ohms)) break;
        return formatOhms(ohms);
      }
      case "current": {
        const b = needBuild();
        if (!b) return whole;
        if (!ctx.ledCurrents) {
          errors.push(`${whole}: the circuit solver isn't available here`);
          return whole;
        }
        const key = name!;
        if (!cache.has(key)) cache.set(key, ctx.ledCurrents(b));
        const v = cache.get(key)![arg];
        if (v === undefined) break;
        return mA(v);
      }
    }
    errors.push(`${whole}: ${kind === "pin" ? `no GPIO "${arg}"` : kind === "gpio" ? `no Pico pin ${arg}` : `no ${kind === "ohms" ? "resistor" : "LED"} "${arg}" in the circuit`}`);
    return whole;
  });
  return { text: out, errors };
}
