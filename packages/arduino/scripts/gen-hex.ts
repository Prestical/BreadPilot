// npm run gen:hex -- <folder>: compiles every sketch in the folder with the pinned toolchain and writes each
// .hex and hex-manifest.json (M22 U5). Development only: the app compiles with the same bundled compiler.
import { resolve } from "node:path";
import { findToolchain } from "../src/compile";
import { writeManifest } from "../src/manifest";

const dir = process.argv[2];
if (!dir) throw new Error("usage: npm run gen:hex -- <folder with .ino sketches>");
const tc = findToolchain();
if (!tc) throw new Error("The Arduino toolchain isn't installed (npm run arduino:fetch).");
const m = await writeManifest(resolve(process.cwd(), dir), tc);
console.log(`gen:hex: ${m.programs.length} program(s) in ${dir} with core ${m.core}, avr-gcc ${m.avrGcc}`);
