// M22 U5: the compiler the desktop app ships, cut down to what an Uno sketch needs (the ATmega328P's avr5 libraries, the core's cores/ and variants/, the tools compile() runs) with every licence text.
// Usage: node tools/arduino/bundle.mjs <fetched toolchain folder> <out folder>; a test compiles with the result and compares it with the full toolchain.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The ATmega328P's multilib (avr-gcc's library set for its core family). */
const MULTILIB = "avr5";
/** The programs compile() calls, and the ones avr-gcc itself calls for them. */
const BIN = ["avr-gcc", "avr-g++", "avr-gcc-ar", "avr-objcopy", "avr-size", "avr-ar", "avr-as", "avr-ld"];

/** In Arduino's Windows build but loaded by none of its programs (their import tables), so it isn't shipped. */
const UNUSED = /[\\/]libiconv-2\.dll$/i;

const copy = (from, to, filter) => cpSync(from, to, { recursive: true, filter: (p) => !UNUSED.test(p) && (!filter || filter(p)) });

/**
 * Every link in `dir` becomes the file it points to. cpSync rewrites avr-gcc's relative link to its
 * link-time plugin as an absolute path on the building computer (its `dereference` option doesn't reach
 * links inside folders), and then no sketch compiles anywhere else.
 */
function replaceLinks(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isSymbolicLink()) {
      const real = realpathSync(path);
      rmSync(path);
      cpSync(real, path, { recursive: true });
    } else if (e.isDirectory()) replaceLinks(path);
  }
}

/** Library folders of other chip families are left out (avr25, avr6, avrxmega…), everything else is kept. */
const otherFamily = (name) => /^(avr\d+|avrxmega\d+|avrtiny|tiny-stack)$/.test(name) && name !== MULTILIB;

export function makeBundle(src, out) {
  const info = JSON.parse(readFileSync(join(src, "installed.json"), "utf8"));
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(src, "installed.json"), join(out, "installed.json"));
  copy(join(src, "licenses"), join(out, "licenses"));

  const core = join(src, "avr-core", info.core);
  const coreOut = join(out, "avr-core", info.core);
  mkdirSync(coreOut, { recursive: true });
  for (const f of ["platform.txt", "boards.txt"]) cpSync(join(core, f), join(coreOut, f));
  copy(join(core, "cores"), join(coreOut, "cores"));
  copy(join(core, "variants", "standard"), join(coreOut, "variants", "standard"));

  const gcc = join(src, "avr-gcc", info.avrGcc);
  const gccOut = join(out, "avr-gcc", info.avrGcc);
  mkdirSync(join(gccOut, "bin"), { recursive: true });
  for (const f of readdirSync(join(gcc, "bin"))) {
    // Windows builds keep their DLLs beside the programs.
    if (BIN.includes(f.replace(/\.exe$/, "")) || f.endsWith(".dll")) copy(join(gcc, "bin", f), join(gccOut, "bin", f));
  }
  copy(join(gcc, "libexec"), join(gccOut, "libexec"));
  const lib = join(gcc, "lib", "gcc", "avr");
  // Also left out: GCC's plugin headers, and the top-level libgcc/libgcov (another chip family's; avr5 has its own).
  copy(lib, join(gccOut, "lib", "gcc", "avr"), (p) => {
    const parts = p.split(/[\\/]/);
    const name = parts.at(-1);
    if (name === "plugin" || ((name === "libgcc.a" || name === "libgcov.a") && /^\d+\.\d+\.\d+$/.test(parts.at(-2) ?? ""))) return false;
    return !otherFamily(name);
  });
  copy(join(gcc, "avr"), join(gccOut, "avr"), (p) => {
    const parts = p.split(/[\\/]/);
    const name = parts.at(-1);
    // Start-up files and libraries for single old chips (crtattiny11.o …) sit at the top of avr/lib.
    if (parts.at(-2) === "lib" && parts.at(-3) === "avr" && statSync(p).isFile()) return false;
    return !otherFamily(name);
  });
  for (const extra of readdirSync(gcc).filter((n) => !["bin", "libexec", "lib", "avr", "include", "share"].includes(n))) copy(join(gcc, extra), join(gccOut, extra));
  replaceLinks(out);
  return out;
}

/** Total size of a folder in bytes. */
export function folderBytes(dir) {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) n += e.isDirectory() ? folderBytes(join(dir, e.name)) : statSync(join(dir, e.name)).size;
  return n;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [src, out] = process.argv.slice(2);
  if (!src || !out || !existsSync(join(src, "installed.json"))) throw new Error("usage: node tools/arduino/bundle.mjs <fetched toolchain folder> <out folder>");
  makeBundle(resolve(src), resolve(out));
  console.log(`bundle: ${(folderBytes(resolve(out)) / 1e6).toFixed(1)} MB in ${out}`);
}
