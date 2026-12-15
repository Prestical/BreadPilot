// npm run gen:lesson-hex -- <course folder> (M22): an Arduino Uno R3 course's precompiled programs. Writes
// every lesson code entry to hex/<lesson>--<code>.ino, removes sketches no lesson has any more, and compiles
// them all with the pinned toolchain into .hex files and hex-manifest.json (rebuildable: LGPL-2.1 core).
// Development only: learners run these programs without a compiler.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { findToolchain, writeManifest } from "@breadpilot/arduino";
import { getBoard } from "@breadpilot/circuit-core";
import { readCourseFolder } from "../src/files";
import { HEX_FOLDER, sketchFile } from "../src/lint";
import { parseCourse, parseLesson } from "../src/schema";

const dir = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : undefined;
if (!dir) throw new Error("usage: npm run gen:lesson-hex -- <course folder>");
const files = readCourseFolder(dir);
const course = parseCourse(files.course);
if (getBoard(course.board)?.codeLanguage !== "arduino-cpp") throw new Error(`${course.id} is a course for ${course.board}: only Arduino courses have precompiled programs`);
const tc = findToolchain();
if (!tc) throw new Error("The Arduino toolchain isn't installed (npm run arduino:fetch).");

const out = join(dir, HEX_FOLDER);
mkdirSync(out, { recursive: true });
const sketches = new Map<string, string>();
for (const id of course.lessons) {
  const lesson = parseLesson(files.lessons[id], `${id}.lesson.json`);
  for (const [name, code] of Object.entries(lesson.code ?? {})) sketches.set(sketchFile(lesson.id, name), code.source);
}
for (const f of readdirSync(out)) {
  if (/\.(ino|hex)$/.test(f) && !sketches.has(f.replace(/\.hex$/, ".ino"))) rmSync(join(out, f));
}
for (const [f, source] of sketches) writeFileSync(join(out, f), source);
const m = await writeManifest(out, tc);
console.log(`gen:lesson-hex: ${m.programs.length} program(s) for ${course.id} with core ${m.core}, avr-gcc ${m.avrGcc}`);
