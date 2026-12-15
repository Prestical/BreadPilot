// M22 (Uno R3): downloads the pinned Arduino AVR toolchain (toolchain.json), checks every archive's SHA-256 and unpacks it.
// With --no-cli only what the app will ship (core, avr-gcc, licences); without it also arduino-cli and the tools its
// `core install` needs, for development and tests only (reference builds; never shipped).
// With --sources only the exact source archives of what the app ships (toolchain.json "sources"), checked, into <dir>/sources: they go on
// each GitHub release beside the installers (GPL-3.0 / LGPL).
// Usage: node tools/arduino/fetch.mjs [--dir <folder>] [--host darwin-arm64|darwin-x64|win32-x64|linux-x64|linux-arm64] [--no-cli] [--sources]
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PINS = JSON.parse(readFileSync(join(HERE, "toolchain.json"), "utf8"));
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const DIR = resolve(opt("--dir", join(HERE, "fetched")));
const HOST = opt("--host", `${process.platform}-${process.arch}`);
const WITH_CLI = !args.includes("--no-cli");

// Behind a proxy Node's fetch uses HTTPS_PROXY and the computer's own certificates too.
if (process.env.HTTPS_PROXY && http.setGlobalProxyFromEnv) http.setGlobalProxyFromEnv();
if (tls.getCACertificates && tls.setDefaultCACertificates) tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);

const log = (...a) => console.log("[arduino:fetch]", ...a);

async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline((await import("node:fs")).createReadStream(file), hash);
  return hash.digest("hex");
}

/** Downloads `url` into `folder` unless a file with the right SHA-256 is already there; a wrong checksum is an error, never a warning. */
async function download(url, sum, folder, name = url.split("/").pop()) {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, name);
  if (existsSync(file) && (await sha256(file)) === sum) return file;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
      break;
    } catch (e) {
      if (attempt >= 3) throw new Error(`download failed: ${url}: ${e.message}`);
      log(`retrying ${url} (${e.message})`);
    }
  }
  const got = await sha256(file);
  if (got !== sum) {
    rmSync(file);
    throw new Error(`checksum mismatch for ${url}: expected ${sum}, got ${got}`);
  }
  log("ok", name);
  return file;
}

/** Unpacks an archive (tar.gz, tar.bz2 or zip, all read by the system's tar) and moves its single top folder to `target`. */
function unpack(archive, target) {
  const tmp = `${target}.unpack`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const r = spawnSync("tar", ["-xf", archive, "-C", tmp], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`could not unpack ${archive}`);
  const top = readdirSync(tmp);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  renameSync(top.length === 1 ? join(tmp, top[0]) : tmp, target);
  rmSync(tmp, { recursive: true, force: true });
}

/**
 * Packs a checked .tar.gz again without one folder: Arduino's build scripts carry ready-made Windows
 * DLLs (libiconv among them) and its core FTDI's Windows drivers, which aren't sources and aren't ours to pass on.
 */
function withoutFolder(archive, folder, target) {
  const tmp = `${target}.unpack`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const run = (...a) => {
    if (spawnSync("tar", a, { stdio: "inherit", env: { ...process.env, COPYFILE_DISABLE: "1" } }).status !== 0) throw new Error(`could not repack ${archive}`);
  };
  run("-xf", archive, "-C", tmp);
  const [top] = readdirSync(tmp);
  if (!existsSync(join(tmp, top, folder))) throw new Error(`${archive} has no folder ${folder}`);
  rmSync(join(tmp, top, folder), { recursive: true });
  run("-czf", target, "-C", tmp, top);
  rmSync(tmp, { recursive: true, force: true });
}

if (args.includes("--sources")) {
  const out = join(DIR, "sources");
  // Saved under toolchain.json's names (codeload.github.com's URLs end in the tag alone).
  for (const f of PINS.sources.files) {
    if (f.without) withoutFolder(await download(f.url, f.sha256, join(DIR, "archives"), f.name), f.without, join(out, f.name));
    else await download(f.url, f.sha256, out, f.name);
  }
  log(`${PINS.sources.files.length} source archives in ${out}: attach them to the release`);
  process.exit(0);
}

const gcc = PINS.avrGcc.hosts[HOST];
if (!gcc) throw new Error(`no pinned avr-gcc for ${HOST}; hosts: ${Object.keys(PINS.avrGcc.hosts).join(", ")}`);
const archives = join(DIR, "archives");

// What the app ships: the core, avr-gcc and the licence texts.
const coreDir = join(DIR, "avr-core", PINS.core.version);
if (!existsSync(join(coreDir, "platform.txt"))) unpack(await download(PINS.core.url, PINS.core.sha256, archives), coreDir);
const gccDir = join(DIR, "avr-gcc", PINS.avrGcc.version);
if (!existsSync(join(gccDir, "bin"))) unpack(await download(gcc.url, gcc.sha256, archives), gccDir);
cpSync(join(HERE, "licenses"), join(DIR, "licenses"), { recursive: true });
writeFileSync(join(DIR, "installed.json"), JSON.stringify({ host: HOST, core: PINS.core.version, avrGcc: PINS.avrGcc.version, arduinoVersionDefine: PINS.devOnly.arduinoCli.arduinoVersionDefine }, null, 2));
log(`core ${PINS.core.version} and avr-gcc ${PINS.avrGcc.version} for ${HOST} in ${DIR}`);

// Development and tests only: arduino-cli installs the same core from the same checked archives, offline (its own downloader can't use every proxy).
if (WITH_CLI) {
  const cli = PINS.devOnly.arduinoCli.hosts[HOST];
  if (!cli) throw new Error(`no pinned arduino-cli for ${HOST}`);
  const bin = join(DIR, "bin");
  const exe = join(bin, process.platform === "win32" ? "arduino-cli.exe" : "arduino-cli");
  if (!existsSync(exe)) {
    const a = await download(cli.url, cli.sha256, archives);
    mkdirSync(bin, { recursive: true });
    if (spawnSync("tar", ["-xf", a, "-C", bin], { stdio: "inherit" }).status !== 0) throw new Error("could not unpack arduino-cli");
  }
  const staging = join(DIR, "staging", "packages");
  await download(PINS.core.url, PINS.core.sha256, staging);
  await download(gcc.url, gcc.sha256, staging);
  for (const t of PINS.devOnly.tools) {
    const h = t.hosts[HOST];
    if (h) await download(h.url, h.sha256, staging);
  }
  const data = join(DIR, "data");
  mkdirSync(data, { recursive: true });
  const index = await fetch(PINS.devOnly.packageIndex);
  if (!index.ok) throw new Error(`package index: HTTP ${index.status}`);
  writeFileSync(join(data, "package_index.json"), await index.text());
  // arduino-cli wants a library index; no sketch uses a library yet, so an empty one saves a 60 MB download.
  if (!existsSync(join(data, "library_index.json"))) writeFileSync(join(data, "library_index.json"), JSON.stringify({ libraries: [] }));
  const config = join(DIR, "arduino-cli.yaml");
  writeFileSync(config, ["directories:", `  data: ${data}`, `  downloads: ${join(DIR, "staging")}`, `  user: ${join(DIR, "user")}`, "build_cache:", `  path: ${join(DIR, "cache")}`, "updater:", "  enable_notification: false", ""].join("\n"));
  const r = spawnSync(exe, ["--config-file", config, "core", "install", `arduino:avr@${PINS.core.version}`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`arduino-cli core install failed:\n${r.stdout}\n${r.stderr}`);
  log(`arduino-cli ${PINS.devOnly.arduinoCli.version} with arduino:avr@${PINS.core.version} (development only)`);
}
