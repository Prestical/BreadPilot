// M22 U5: precompiled programs that ship (lesson .hex files) must be rebuildable from their sketch and the
// pinned Arduino AVR core (LGPL-2.1). A folder's hex-manifest.json records, for each sketch, its SHA-256,
// its .hex's SHA-256 and the exact core, avr-gcc and ARDUINO define it was built with; checkManifest()
// builds every sketch again and compares the bytes.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compile, type Toolchain } from "./compile";

export const MANIFEST_FILE = "hex-manifest.json";

export interface HexEntry {
  sketch: string;
  hex: string;
  sketchSha256: string;
  hexSha256: string;
}
export interface HexManifest {
  $comment: string;
  core: string;
  avrGcc: string;
  arduinoDefine: string;
  programs: HexEntry[];
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** The pinned versions of a toolchain folder (its installed.json). */
function versions(tc: Toolchain) {
  const info = JSON.parse(readFileSync(join(tc.root, "installed.json"), "utf8")) as { core: string; avrGcc: string };
  return { core: info.core, avrGcc: info.avrGcc, arduinoDefine: tc.arduinoDefine };
}

/** Compiles every .ino in `dir` to the .hex beside it and writes the manifest. Throws on a sketch that doesn't compile. */
export async function writeManifest(dir: string, tc: Toolchain): Promise<HexManifest> {
  const programs: HexEntry[] = [];
  for (const sketch of readdirSync(dir).filter((f) => f.endsWith(".ino")).sort()) {
    const source = readFileSync(join(dir, sketch), "utf8");
    const r = await compile(source, { toolchain: tc });
    if (!r.ok || !r.hex) throw new Error(`${sketch} doesn't compile: ${r.problems.map((p) => p.message).join("; ")}`);
    const hex = sketch.replace(/\.ino$/, ".hex");
    writeFileSync(join(dir, hex), r.hex);
    programs.push({ sketch, hex, sketchSha256: sha256(source), hexSha256: sha256(r.hex) });
  }
  const manifest: HexManifest = {
    $comment: "Each .hex is rebuilt from its sketch with exactly this Arduino AVR core (LGPL-2.1) and avr-gcc; written by npm run gen:hex, checked by a test.",
    ...versions(tc),
    programs,
  };
  writeFileSync(join(dir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** What is wrong with a folder's precompiled programs: empty when every .hex is current and rebuilds byte for byte. */
export async function checkManifest(dir: string, tc: Toolchain, opts: { rebuild?: boolean } = {}): Promise<string[]> {
  const file = join(dir, MANIFEST_FILE);
  if (!existsSync(file)) return [`${MANIFEST_FILE} is missing (npm run gen:hex)`];
  const m = JSON.parse(readFileSync(file, "utf8")) as HexManifest;
  const problems: string[] = [];
  const v = versions(tc);
  for (const k of ["core", "avrGcc", "arduinoDefine"] as const) if (m[k] !== v[k]) problems.push(`built with ${k} ${m[k]}, the pinned toolchain has ${v[k]}`);
  const listed = new Set(m.programs.map((p) => p.sketch));
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ino"))) if (!listed.has(f)) problems.push(`${f} has no entry (npm run gen:hex)`);
  for (const p of m.programs) {
    if (!existsSync(join(dir, p.sketch)) || !existsSync(join(dir, p.hex))) {
      problems.push(`${p.sketch}: the sketch or its .hex is missing`);
      continue;
    }
    const source = readFileSync(join(dir, p.sketch), "utf8");
    const hex = readFileSync(join(dir, p.hex), "utf8");
    if (sha256(source) !== p.sketchSha256) problems.push(`${p.sketch} changed since its .hex was built (npm run gen:hex)`);
    if (sha256(hex) !== p.hexSha256) problems.push(`${p.hex} isn't the file the manifest lists`);
    if (opts.rebuild !== false) {
      const r = await compile(source, { toolchain: tc });
      if (r.hex !== hex) problems.push(`${p.hex} doesn't rebuild byte for byte from ${p.sketch}`);
    }
  }
  return problems;
}
