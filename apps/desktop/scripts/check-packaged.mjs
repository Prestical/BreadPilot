// Checks every unpacked app electron-builder made: the Arduino compiler inside must hold every file
// the stage has. electron-builder leaves out .a and .o files by default, and without those no sketch
// links, so the compiler is copied as extraResources (electron-builder.yml) and checked here.
//
//   node scripts/check-packaged.mjs [release folder] [stage folder]
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const DESKTOP = resolve(import.meta.dirname, "..");

function* walk(dir, base = dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* walk(path, base);
    else yield relative(base, path).split(sep).join("/");
  }
}

/** The app folders (Resources/app) inside a release folder: macOS, Windows and Linux layouts. */
export function packagedApps(release) {
  return readdirSync(release).flatMap((d) => {
    const dir = join(release, d);
    if (!statSync(dir).isDirectory()) return [];
    const apps = readdirSync(dir).filter((n) => n.endsWith(".app")).map((n) => join(dir, n, "Contents/Resources/app"));
    return [...apps, join(dir, "resources/app")].filter((p) => existsSync(p));
  });
}

/** The compiler files of the stage that a packaged app lacks (or has empty, where the stage's aren't). */
export function missingCompilerFiles(stage, app) {
  const from = join(stage, "compiler");
  return [...walk(from)].filter((f) => {
    const there = join(app, "compiler", f);
    return !existsSync(there) || (statSync(there).size === 0 && statSync(join(from, f)).size > 0);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const release = resolve(process.argv[2] ?? join(DESKTOP, "release"));
  const stage = resolve(process.argv[3] ?? join(DESKTOP, ".stage"));
  const apps = packagedApps(release);
  if (!apps.length) {
    console.error(`packaged check couldn't run: no unpacked app in ${release}`);
    process.exit(1);
  }
  for (const app of apps) {
    const missing = missingCompilerFiles(stage, app);
    if (missing.length) {
      console.error(`PACKAGED CHECK FAILED: ${app} lacks ${missing.length} compiler files, so no sketch would compile:\n${missing.slice(0, 10).map((f) => `  - ${f}`).join("\n")}`);
      process.exit(1);
    }
    console.log(`packaged check passed: the whole Arduino compiler is in ${relative(release, app)}`);
  }
}
