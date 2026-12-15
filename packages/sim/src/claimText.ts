// M22 U6: the claim forms beyond single words: timing ("LED1 on for 1 s", "LED1 blinks every 2 s") and order
// ("LED1 then LED2 then LED3"). General rules for any circuit, read the same way as the word claims.

/** "When BTN1 is pressed." → "btn1 pressed": case, filler words and full stops don't matter. */
export const normClaim = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.!]+$/, "")
    .replace(/^(when|while|if|whenever)\s+/, "")
    .replace(/\b(is|are|gets|goes|turns|stays|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** A timing claim: an output stays on/off for `seconds` in each stretch, or its on-off cycle lasts `seconds`; `ref` is written as in the claim. */
export interface TimingClaim {
  ref: string;
  kind: "on" | "off" | "every";
  seconds: number;
}

const NUM = "(\\d+(?:[.,]\\d+)?)";
const UNIT = "(ms|s|sec|secs|second|seconds)";
const asSeconds = (n: string, unit: string) => Number(n.replace(",", ".")) / (unit === "ms" ? 1000 : 1);
/** The part's name as the claim writes it (its case kept). */
const refOf = (text: string, lower: string) => text.split(/[\s.!,]+/).find((w) => w.toLowerCase() === lower);

/** "LED1 on for 1 s" / "LED1 off for 0,5 s" / "LED1 blinks every 2 s" (a decimal point or comma, s or ms), or null. */
export function parseTiming(text: string): TimingClaim | null {
  const n = normClaim(text);
  const m = new RegExp(`^(\\S+) (?:(on|off) for|(blinks) every) ${NUM} ?${UNIT}$`).exec(n);
  const ref = m && refOf(text, m[1]!);
  if (!m || !ref) return null;
  const seconds = asSeconds(m[4]!, m[5]!);
  return seconds > 0 ? { ref, kind: m[3] ? "every" : (m[2] as "on" | "off"), seconds } : null;
}

/** "LED1 then LED2 then LED3": the part names in order as written (two or more), or null. */
export function parseOrder(text: string): string[] | null {
  const n = normClaim(text);
  const lowers = n.split(" then ");
  if (lowers.length < 2 || lowers.some((x) => !/^\S+$/.test(x))) return null;
  const refs = lowers.map((x) => refOf(text, x));
  return refs.every((r): r is string => !!r) ? refs : null;
}
