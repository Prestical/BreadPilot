// The leak check must actually catch leaks: plant each kind in a throwaway folder and expect a
// failure naming the file and the rule (never the value).
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SCRIPT = resolve(import.meta.dirname, "../scripts/check-leaks.mjs");
let dir;

/** A made-up private name for the tests (the real list is .local/private-words.txt, never in the repository). */
const PRIVATE_WORD = "Zorblatix";
/** One of the letters only Turkish uses, made here so this file holds none. */
const TR = String.fromCodePoint(0x11f);
let words;

const run = (target, env = { BREADPILOT_PRIVATE_WORDS: words }) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [SCRIPT, target], { encoding: "utf8", stdio: "pipe", env: { ...process.env, ...env } }) };
  } catch (err) {
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "breadpilot-leaks-"));
  words = join(dir, "private-words.txt");
  await writeFile(words, `# test list\n${PRIVATE_WORD}\n`);
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("check-leaks", () => {
  it("passes a clean folder", async () => {
    const clean = join(dir, "clean");
    await mkdir(join(clean, "web"), { recursive: true });
    await writeFile(join(clean, "web", "index.html"), "<!doctype html><title>BreadPilot</title>");
    const r = run(clean);
    expect(r.code).toBe(0);
    expect(r.out).toContain("leak check passed");
  });

  it("fails on each planted leak, and never prints the value", async () => {
    const bad = join(dir, "bad");
    const fakeKey = `sk-proj-${"Q".repeat(40)}`;
    await mkdir(join(bad, "rag", ".claude"), { recursive: true });
    await mkdir(join(bad, "engine"), { recursive: true });
    await writeFile(join(bad, ".env"), "OPENAI_API_KEY=");
    await writeFile(join(bad, "engine", "desktop.js"), `const where = ${JSON.stringify(join(homedir(), "Desktop", "x"))};`);
    await writeFile(join(bad, "engine", "desktop.js.map"), "{}");
    await writeFile(join(bad, "notes.txt"), `key: ${fakeKey}`);
    await writeFile(join(bad, "template.tar.gz"), gzipSync(Buffer.from(`home ${homedir()} inside`)));
    await writeFile(join(bad, "MEMORY.md"), "private");
    const r = run(bad);
    expect(r.code).toBe(1);
    for (const line of [
      ".env: private file name",
      ".claude: private file name",
      "desktop.js.map: private file name",
      "MEMORY.md: private file name",
      "desktop.js: contains the home folder path",
      "notes.txt: contains something shaped like an OpenAI key",
      "template.tar.gz (unpacked): contains the home folder path",
    ]) {
      expect(r.out, line).toContain(line);
    }
    expect(r.out).not.toContain(fakeKey);
    expect(r.out).not.toContain(homedir());
  });

  it("doesn't mistake words that end in sk- for keys, but still finds a real-looking key", async () => {
    const words = join(dir, "words");
    await mkdir(words, { recursive: true });
    await writeFile(join(words, "engine.bin"), "SubgroupEqMask-SubgroupEqMask-04370 kiosk-appUpdaterInformatie HRsk-SKsq-ALsv-SEth-THtr-TRur");
    expect(run(words).code).toBe(0);
    await writeFile(join(words, "config.js"), `const k = "sk-${"A1b2".repeat(8)}";`);
    const r = run(words);
    expect(r.code).toBe(1);
    expect(r.out).toContain("config.js: contains something shaped like an OpenAI key");
  });

  it("checks the installers themselves in a release folder, not only the app folders", async () => {
    const release = join(dir, "release");
    await mkdir(join(release, "win-unpacked", "resources"), { recursive: true });
    await writeFile(join(release, "win-unpacked", "resources", "main.mjs"), "clean");
    await writeFile(join(release, "builder-debug.yml"), "log");
    await writeFile(join(release, "BreadPilot-0.0.0-Setup.exe"), `MZ…${`sk-${"Z".repeat(30)}`}…`);
    const r = run(release);
    expect(r.code).toBe(1);
    expect(r.out).toContain("BreadPilot-0.0.0-Setup.exe: contains something shaped like an OpenAI key");
    expect(r.out).toContain("Never upload: builder-debug.yml");
  });

  // M22 U8: nothing Turkish, no Arduino logo or wordmark lettering, no private name in what ships.
  it("finds Turkish text, Arduino logos and lettering, and private names, and never prints the name", async () => {
    const bad = join(dir, "u8-bad");
    await mkdir(join(bad, "web", "assets"), { recursive: true });
    await mkdir(join(bad, "engine"), { recursive: true });
    await writeFile(join(bad, "web", "assets", "lesson.js"), `const t = "x${TR}y";`);
    await writeFile(join(bad, "web", "assets", "escaped.js"), 'const t = "x\\u0131y";');
    await writeFile(join(bad, "web", "assets", "board.js"), 'ctx.fillText("UNO", 10, 20);');
    await writeFile(join(bad, "web", "badge.svg"), '<svg><text>ARDUINO</text></svg>');
    await writeFile(join(bad, "web", "mark.svg"), '<svg><title>Arduino mark</title></svg>');
    await writeFile(join(bad, "web", "assets", "Arduino_Logo-x1.png"), "png");
    await writeFile(join(bad, "engine", "desktop.js"), `// copied from the ${PRIVATE_WORD.toLowerCase()} project`);
    const r = run(bad);
    expect(r.code).toBe(1);
    for (const line of [
      "lesson.js: contains Turkish text",
      "escaped.js: contains Turkish text",
      "board.js: contains the ARDUINO / UNO wordmark lettering",
      "badge.svg: contains the ARDUINO / UNO wordmark lettering",
      "mark.svg: an image that mentions Arduino (a logo?)",
      "Arduino_Logo-x1.png: an image named after Arduino (a logo?)",
      "desktop.js: contains the private name 1",
    ]) {
      expect(r.out, line).toContain(line);
    }
    expect(r.out.toLowerCase()).not.toContain(PRIVATE_WORD.toLowerCase());
  });

  it("leaves npm packages and the compiler alone, and accepts the plain name and compiler flags", async () => {
    const ok = join(dir, "u8-ok");
    await mkdir(join(ok, "node_modules", "locale-pack"), { recursive: true });
    await mkdir(join(ok, "compiler", "avr-core", "cores"), { recursive: true });
    await mkdir(join(ok, "web"), { recursive: true });
    await writeFile(join(ok, "node_modules", "locale-pack", "tr.json"), `{"a": "x${TR}y"}`);
    await writeFile(join(ok, "compiler", "avr-core", "cores", "Arduino.h"), "#ifdef ARDUINO\n#define UNO 1\n#endif");
    await writeFile(join(ok, "web", "app.js"), 'const name = "Arduino Uno R3"; const flags = ["-DARDUINO=10607", "-DARDUINO_AVR_UNO"]; const x = "Universal";');
    const r = run(ok);
    expect(r.out).toContain("leak check passed");
    expect(r.code).toBe(0);
  });

  it("refuses to run without a list of private names", async () => {
    const r = run(join(dir, "clean"), { BREADPILOT_PRIVATE_WORDS: join(dir, "no-such-list.txt") });
    expect(r.code).toBe(1);
    expect(r.out).toContain("no list of private names");
  });

  it.skipIf(process.platform === "win32")("finds a link that leaves the app, and accepts one inside it", async () => {
    const app = join(dir, "links");
    await mkdir(join(app, "lib"), { recursive: true });
    await writeFile(join(app, "lib", "plugin.0.so"), "x");
    await symlink("plugin.0.so", join(app, "lib", "plugin.so"));
    expect(run(app).code).toBe(0);
    await symlink(join(dir, "private-words.txt"), join(app, "lib", "absolute.so"));
    await symlink("../../private-words.txt", join(app, "lib", "outside.so"));
    const r = run(app);
    expect(r.code).toBe(1);
    expect(r.out).toContain("absolute.so: a link to a place outside the app");
    expect(r.out).toContain("outside.so: a link to a place outside the app");
    expect(r.out).not.toContain("lib/plugin.so:");
  });
});
