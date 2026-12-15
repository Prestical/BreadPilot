// Development only: compiles every test sketch (test/fixtures/*.ino) with arduino-cli and stores its .hex beside it, as the reference compile() must match byte for byte.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findToolchain } from "../src/compile";

const tc = findToolchain();
if (!tc) throw new Error("The Arduino toolchain isn't installed (npm run arduino:fetch).");
const cli = join(tc.root, "bin", process.platform === "win32" ? "arduino-cli.exe" : "arduino-cli");
const fixtures = fileURLToPath(new URL("../test/fixtures", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "bp-ref-"));
try {
  for (const file of readdirSync(fixtures).filter((f) => f.endsWith(".ino"))) {
    const name = file.slice(0, -4);
    const sketch = join(work, name);
    mkdirSync(sketch);
    copyFileSync(join(fixtures, file), join(sketch, file));
    const out = join(work, `${name}-out`);
    const r = spawnSync(cli, ["--config-file", join(tc.root, "arduino-cli.yaml"), "compile", "-b", "arduino:avr:uno", "--build-path", join(work, `${name}-build`), "--output-dir", out, sketch], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${file} didn't compile with arduino-cli:\n${r.stdout}${r.stderr}`);
    writeFileSync(join(fixtures, `${name}.hex`), readFileSync(join(out, `${file}.hex`)));
    console.log("reference", `${name}.hex`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
