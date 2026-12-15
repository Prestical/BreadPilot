// Licence check for the staged app (M22 U8, restriction 3 and 6): every file that ships gets the
// licence it is under, and the check fails on any file it can't place. Run before anything ships:
//
//   node scripts/check-licences.mjs .stage [--list <file>]
//
// What it knows:
//   - BreadPilot's own files (Apache-2.0) and the license texts themselves;
//   - npm packages: the licence in each package's own package.json (a package without one fails);
//   - the Arduino compiler (compiler/): the core by each file's own notice (LGPL-2.1 unless the file
//     says otherwise), GCC and binutils GPL-3.0, GCC's runtime library with its exception, avr-libc BSD;
//   - the MicroPython firmware, WebAssembly builds and micropython-lib drivers (MIT / ISC);
//   - a precompiled Uno program (.hex) only with a hex-manifest.json beside it that lists it.
// It also fails when a license text the compiler needs is missing, when THIRD_PARTY_NOTICES.md
// doesn't name a bundled component, and on any development-only Arduino tool (arduino-cli, avrdude
// and the rest, D16), which may never ship.
// --list writes every file with its licence (tab-separated) to <file>.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const REPO = resolve(import.meta.dirname, "../../..");
const PINS = JSON.parse(readFileSync(join(REPO, "tools/arduino/toolchain.json"), "utf8"));

/** arduino-cli and the tools it installs: development and tests only (D16). */
const DEV_ONLY = new Set(["arduino-cli", ...PINS.devOnly.tools.map((t) => t.name), "serial-monitor"]);
/** The license texts the compiler is shipped with (tools/arduino/licenses). */
const COMPILER_TEXTS = ["GPL-3.0.txt", "GCC-exception-3.1.txt", "LGPL-2.1.txt", "LGPL-3.0.txt", "avr-libc.txt", "mingw-w64-runtime.txt", "mingw-w64-winpthreads.txt"];
/** Components THIRD_PARTY_NOTICES.md must name when they ship: [what to look for in the stage, name in the notices]. */
const MUST_BE_NAMED = [
  [(f) => f.startsWith("compiler/avr-core/"), "Arduino AVR core"],
  [(f) => f.startsWith("compiler/avr-gcc/"), "avr-gcc"],
  [(f) => f.startsWith("compiler/avr-gcc/") && f.includes("/avr/lib/"), "avr-libc"],
  [(f) => f.startsWith("compiler/avr-gcc/"), "GMP"],
  [(f) => /^compiler\/avr-gcc\/.+\.(dll|exe)$/i.test(f), "mingw-w64"],
  [(f) => f.startsWith("node_modules/avr8js/"), "avr8js"],
  [(f) => f.endsWith(".uf2"), "MicroPython"],
  [(f) => f.startsWith("node_modules/littlefs/") || /littlefs[^/]*\.wasm$/.test(f), "littlefs"],
];

const APACHE = "Apache-2.0 (BreadPilot)";
const TEXT = "license text";

const head = (path) => readFileSync(path, { encoding: "latin1" }).slice(0, 4096);

/** The licence of one Arduino AVR core file: its own notice if it has a permissive one, else the core's. */
function coreLicence(path) {
  const h = head(path);
  if (/Permission to use, copy, modify/i.test(h)) return "ISC-style (notice in the file), Arduino AVR core";
  if (/Permission is hereby granted/i.test(h)) return "MIT (notice in the file), Arduino AVR core";
  return "LGPL-2.1-or-later (Arduino AVR core)";
}

/** The licence of a file inside compiler/avr-gcc/<version>/ (path relative to that folder), or null. */
function gccLicence(rel) {
  // A Windows build's libraries, each looked at by name; any other .dll stops the build.
  if (/(^|\/)libwinpthread-1\.dll$/.test(rel)) return "MIT AND BSD-3-Clause (mingw-w64 winpthreads)";
  if (/\.dll$/i.test(rel) && !/^libexec\/gcc\/avr\/[\d.]+\/liblto_plugin-0\.dll$/.test(rel)) return null;
  if (rel.startsWith("avr/lib/ldscripts/")) return "FSF all-permissive (binutils linker scripts, notice in the file)";
  if (/^avr\/(include|lib)\//.test(rel)) return "BSD-3-Clause (avr-libc, AVR device headers)";
  if (/^lib\/gcc\/avr\/[\d.]+\/(avr5\/lib(gcc|gcov)\.a|include\/|include-fixed\/)/.test(rel)) return "GPL-3.0-or-later WITH GCC-exception-3.1 (GCC runtime library)";
  if (/^(bin|libexec|lib|avr\/bin)\//.test(rel) || /^[\w.-]+-[\w.]+-[\w.-]+\/avr\//.test(rel)) return "GPL-3.0-or-later (GCC, binutils; GMP, MPFR LGPL-3.0-or-later and MPC LGPL-2.1-or-later linked in)";
  return null;
}

/** The licence of an npm package's file: from the package's own package.json. */
function npmLicence(stage, rel, cache) {
  // The innermost package that has a package.json: a folder named node_modules inside a package
  // (pino's test fixtures) is part of that package.
  const parts = rel.split("/");
  let root = null;
  for (let at = parts.lastIndexOf("node_modules"); at >= 0; at = parts.lastIndexOf("node_modules", at - 1)) {
    const nameParts = parts[at + 1]?.startsWith("@") ? parts.slice(at + 1, at + 3) : parts.slice(at + 1, at + 2);
    const candidate = parts.slice(0, at + 1 + nameParts.length).join("/");
    if (candidate !== rel && existsSync(join(stage, candidate, "package.json"))) {
      root = candidate;
      break;
    }
    if (at === 0) break;
  }
  if (!root) return null;
  if (!cache.has(root)) {
    let licence = null;
    try {
      const pkg = JSON.parse(readFileSync(join(stage, root, "package.json"), "utf8"));
      const l = pkg.license ?? pkg.licenses;
      const text = typeof l === "string" ? l : Array.isArray(l) ? l.map((x) => x.type ?? x).join(" OR ") : l?.type;
      if (text && !/^(UNLICENSED|SEE LICENSE IN)/i.test(text)) licence = `${text} (npm ${pkg.name}@${pkg.version})`;
    } catch {
      // no package.json: no licence known
    }
    cache.set(root, licence);
  }
  return cache.get(root);
}

/** The licence of one staged file (path relative to the stage, with "/"), or null when none is known. */
export function licenceOf(stage, rel, cache = new Map()) {
  if (rel.split("/").includes("node_modules")) return npmLicence(stage, rel, cache);
  if (["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "web/third-party-licenses.txt", "web/licenses.json"].includes(rel) || /^compiler\/licenses\/[\w.-]+\.txt$/.test(rel)) return TEXT;
  if (/^[\w-]+\.mjs$/.test(rel) || rel === "package.json" || rel === "compiler/installed.json") return APACHE;
  if (rel.startsWith("compiler/avr-core/")) return coreLicence(join(stage, rel));
  const gcc = /^compiler\/avr-gcc\/[^/]+\/(.+)$/.exec(rel);
  if (gcc) return gccLicence(gcc[1]);
  if (rel === "engine/desktop.js") return `${APACHE}; npm packages bundled in under their own licences (THIRD_PARTY_NOTICES.md)`;
  if (/^engine\/sim\/py\/frozen\/(dht|onewire|ds18x20)\.py$/.test(rel)) return "MIT (micropython-lib)";
  if (/^engine\/sim\/.+\.(mjs|py)$/.test(rel)) return APACHE;
  if (/^web\/assets\/micropython-[\w-]+\.wasm$/.test(rel)) return "MIT (MicroPython WebAssembly build)";
  if (/^web\/assets\/littlefs-[\w-]+\.wasm$/.test(rel)) return "ISC (littlefs WebAssembly build)";
  if (/^web\/assets\/RPI_PICO2_W-[\w.-]+\.uf2$/.test(rel)) return "MIT (MicroPython firmware)";
  if (/^web\/.+\.(html|css|js|png|webp|svg|ico|webmanifest)$/.test(rel)) return `${APACHE}; npm packages bundled in under their own licences (THIRD_PARTY_NOTICES.md)`;
  if (/^migrations\/[\w-]+\.sql$/.test(rel) || /^rag\/data\/boards\/[\w-]+\.pinout\.generated\.md$/.test(rel)) return APACHE;
  if (/^rag\/docs\/hardware\/pico-2-w\/[\w.-]+\.pdf$/.test(rel)) return "Raspberry Pi Ltd's own terms (THIRD_PARTY_NOTICES.md)";
  if (rel === "template.tar.gz") return `${APACHE} (the ready-made database: text indexed from the files above)`;
  if (/(^|\/)hex-manifest\.json$/.test(rel)) return APACHE;
  if (rel.endsWith(".hex")) {
    const dir = rel.split("/").slice(0, -1).join("/");
    const manifest = join(stage, dir, "hex-manifest.json");
    const listed = existsSync(manifest) && readFileSync(manifest, "utf8").includes(`"${rel.split("/").pop()}"`);
    return listed ? "Apache-2.0 sketch + LGPL-2.1-or-later Arduino AVR core (rebuildable: hex-manifest.json)" : null;
  }
  return null;
}

function* walk(dir, base = dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* walk(path, base);
    else if (e.isFile() || e.isSymbolicLink()) yield relative(base, path).split(sep).join("/");
  }
}

/** Checks a staged app; returns { files: [[rel, licence]], problems: [text] }. */
export function checkLicences(stage) {
  const cache = new Map();
  const files = [];
  const problems = [];
  for (const rel of walk(stage)) {
    const base = rel.split("/").pop().replace(/\.exe$/i, "");
    if (rel.split("/").some((s) => DEV_ONLY.has(s.replace(/\.exe$/i, ""))) || DEV_ONLY.has(base)) {
      problems.push(`${rel}: a development-only Arduino tool, never shipped (D16)`);
      continue;
    }
    const licence = licenceOf(stage, rel, cache);
    if (!licence) problems.push(`${rel}: no licence known for this file`);
    files.push([rel, licence ?? "?"]);
  }
  const names = files.map(([f]) => f);
  if (names.includes("web/index.html") && !names.includes("web/third-party-licenses.txt")) problems.push("web/third-party-licenses.txt: missing (the licenses of the packages built into the page)");
  if (names.some((f) => f.startsWith("compiler/"))) {
    for (const t of COMPILER_TEXTS) if (!names.includes(`compiler/licenses/${t}`)) problems.push(`compiler/licenses/${t}: missing (the compiler must ship with it)`);
  }
  const notices = existsSync(join(stage, "THIRD_PARTY_NOTICES.md")) ? readFileSync(join(stage, "THIRD_PARTY_NOTICES.md"), "utf8") : "";
  if (!notices) problems.push("THIRD_PARTY_NOTICES.md: missing");
  for (const [ships, name] of MUST_BE_NAMED) {
    if (names.some(ships) && !notices.includes(name)) problems.push(`THIRD_PARTY_NOTICES.md: doesn't name ${name}, which ships`);
  }
  if (names.some((f) => f.startsWith("node_modules/avr8js/")) && !names.some((f) => /^node_modules\/avr8js\/LICEN[CS]E/i.test(f))) problems.push("node_modules/avr8js: its license file is missing (MIT: keep the copyright notice)");
  return { files, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const stage = resolve(args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--list") ?? join(REPO, "apps/desktop/.stage"));
  if (!existsSync(stage) || !statSync(stage).isDirectory()) {
    console.error(`licence check couldn't run: ${stage} is not a folder`);
    process.exit(1);
  }
  const { files, problems } = checkLicences(stage);
  if (args.includes("--list")) writeFileSync(resolve(args[args.indexOf("--list") + 1]), files.map(([f, l]) => `${l}\t${f}`).join("\n") + "\n");
  const counts = new Map();
  for (const [, l] of files) {
    const key = l.replace(/ \(npm [^)]+\)$/, " (npm packages)");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  console.log(`checked the licence of ${files.length} files in ${stage}:`);
  for (const [l, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(6)}  ${l}`);
  if (problems.length) {
    console.error(`\nLICENCE CHECK FAILED (${problems.length}):\n${problems.slice(0, 50).map((p) => `  - ${p}`).join("\n")}${problems.length > 50 ? `\n  … and ${problems.length - 50} more` : ""}`);
    process.exit(1);
  }
  console.log("licence check passed: every file has a known licence");
}
