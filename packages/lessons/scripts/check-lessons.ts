// npm run check:lessons [-- <course folder>...]: lints the built-in courses (data/lessons/*) or the
// folders given. Errors fail (exit 1); warnings and empty image slots are listed.
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lintCourse } from "../src/lint";
import { readCourseFolder, SIM_DEPS } from "../src/files";

const root = resolve(fileURLToPath(new URL("../../../data/lessons", import.meta.url)));
const args = process.argv.slice(2);
const dirs = args.length ? args.map((a) => resolve(a)) : readdirSync(root).map((d) => join(root, d)).filter((d) => existsSync(join(d, "course.json")));

let errors = 0;
for (const dir of dirs) {
  const r = await lintCourse(readCourseFolder(dir), SIM_DEPS);
  const name = r.course ? `${r.course.id} ${r.course.version}` : dir;
  const e = r.issues.filter((i) => i.severity === "error");
  const w = r.issues.filter((i) => i.severity === "warning");
  errors += e.length;
  console.log(`\n${name}: ${r.lessons.length} lesson(s), ${r.lessons.reduce((n, l) => n + l.pages.length, 0)} pages, ${e.length} error(s), ${w.length} warning(s), ${r.emptyImages.length} empty image slot(s)`);
  for (const i of e) console.log(`  error    ${i.where}: ${i.message}`);
  for (const i of w) console.log(`  warning  ${i.where}: ${i.message}`);
  for (const i of r.emptyImages) console.log(`  image    ${i} (placeholder until drawn)`);
}
process.exit(errors ? 1 : 0);
