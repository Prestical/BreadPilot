// Development only (needs npm run arduino:fetch; M22 U6): compiles every test/fixtures/avr/sim/*.ino to its .hex and records each source's SHA-256 in programs.json, so the simulator tests run without the toolchain and notice a stale .hex.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { compile } from "../../arduino/src";

const dir = new URL("../test/fixtures/avr/sim/", import.meta.url);
const manifest: Record<string, string> = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith(".ino")).sort()) {
  const name = file.slice(0, -4);
  const source = readFileSync(new URL(file, dir), "utf8");
  const r = await compile(source);
  if (!r.ok) throw new Error(`${file} didn't compile: ${JSON.stringify(r.problems)}`);
  writeFileSync(new URL(`${name}.hex`, dir), r.hex!);
  manifest[name] = createHash("sha256").update(source).digest("hex");
  console.log(`${name}: ${r.size?.flash ?? "?"} bytes`);
}
writeFileSync(new URL("programs.json", dir), JSON.stringify(manifest, null, 1) + "\n");
