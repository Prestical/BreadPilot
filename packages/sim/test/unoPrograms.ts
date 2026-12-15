// The compiled Uno programs the simulator tests run (test/fixtures/avr/sim, written by scripts/sim-fixtures.ts).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const dir = new URL("./fixtures/avr/sim/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("programs.json", dir), "utf8")) as Record<string, string>;

/** A program's source and .hex; throws when the .ino changed since its .hex was written (run the sim-fixtures script). */
export function unoProgram(name: string): { source: string; hex: string } {
  const source = readFileSync(new URL(`${name}.ino`, dir), "utf8");
  if (manifest[name] !== createHash("sha256").update(source).digest("hex")) throw new Error(`${name}.hex is stale: run npm run sim:fixtures -w @breadpilot/sim`);
  return { source, hex: readFileSync(new URL(`${name}.hex`, dir), "utf8") };
}

export const UNO_PROGRAMS = Object.keys(manifest);
