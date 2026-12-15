// M22 U5: the sketch step and compile() against arduino-cli's own output (fixtures/*.hex, made by scripts/reference-hex.ts); toolchain tests skip, saying why, when it isn't installed.
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { blankOut, compile, findToolchain, parseCompilerOutput, sketchFunctions, sketchToCpp } from "../src";

const fixtures = new URL("./fixtures/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, fixtures), "utf8");
const sketches = readdirSync(fixtures).filter((f) => f.endsWith(".ino"));
const toolchain = findToolchain();
const workRoot = mkdtempSync(join(tmpdir(), "bp-compile-test-"));

describe("the sketch step (no toolchain needed)", () => {
  it("blanks comments, strings, characters and preprocessor lines but keeps every line", () => {
    const src = '#define X 1\nchar c = \'{\'; // }\nconst char *s = "{";\n/* } */ int a;';
    const b = blankOut(src);
    expect(b.split("\n")).toHaveLength(4);
    expect(b).not.toMatch(/[{}#]/);
    expect(b).toContain("int a;");
  });

  it("finds top-level functions with their own lines, skipping strings, comments, structs and arrays", () => {
    const fns = sketchFunctions(read("tricky-text.ino"));
    expect(fns.map((f) => [f.name, f.line])).toEqual([
      ["setup", 12],
      ["loop", 19],
      ["twice", 25],
      ["add", 27],
      ["measure", 32],
      ["report", 39],
    ]);
    expect(fns.find((f) => f.name === "add")!.prototype).toBe("int add(int a, int b);");
    expect(fns.find((f) => f.name === "report")!.prototype).toBe("static void report(const Reading &r);");
  });

  it("adds Arduino.h and prototypes before the first function, keeps the learner's lines, and skips a function already declared", () => {
    const src = read("tricky-text.ino");
    const cpp = sketchToCpp(src, "sketch.ino");
    expect(cpp.startsWith('#include <Arduino.h>\n#line 1 "sketch.ino"\n')).toBe(true);
    expect(cpp).toContain('#line 27 "sketch.ino"\nint add(int a, int b);');
    expect(cpp).not.toContain("int twice(int x);\n#line"); // the hand-written prototype stays the only one
    expect(cpp.match(/int twice\(int x\);/g)).toHaveLength(1);
    expect(cpp.indexOf("int add(int a, int b);")).toBeLessThan(cpp.indexOf("void setup() {"));
    for (const line of src.split("\n")) expect(cpp).toContain(line);
  });

  it("reads compiler and linker output into problems at the sketch's lines", () => {
    const out = [
      "/tmp/x/sketch.ino: In function 'void loop()':",
      "/tmp/x/sketch.ino:6:3: error: 'digitalwrite' was not declared in this scope",
      "/tmp/x/sketch.ino:6:3: note: suggested alternative: 'digitalWrite'",
      "/core/main.cpp:46: undefined reference to `setup'",
      "/core/wiring.c:12:5: warning: something in the core",
    ].join("\n");
    expect(parseCompilerOutput(out)).toEqual([
      { severity: "error", key: "notDeclared", vars: { name: "digitalwrite" }, line: 6, column: 3, message: "'digitalwrite' was not declared in this scope" },
      { severity: "error", key: "missingSetup", vars: { name: "setup" }, message: "undefined reference to 'setup'" },
    ]);
  });
});

describe.skipIf(!toolchain)(`compile() with the bundled toolchain${toolchain ? "" : " (skipped: not installed, run npm run arduino:fetch)"}`, () => {
  it.each(sketches)("%s gives the same .hex as arduino-cli 1.6.0", async (file) => {
    const r = await compile(read(file));
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.hex).toBe(read(file.replace(/\.ino$/, ".hex")));
    expect(r.size!.flash).toBeGreaterThan(400);
    expect(r.size!.ram).toBeGreaterThan(0);
  }, 60_000);

  // M22 U8: an installed app's compiler folder is read-only, so the desktop app keeps the built core in its data folder.
  it("keeps the built core where BREADPILOT_AVR_CACHE says", async () => {
    const cache = mkdtempSync(join(tmpdir(), "bp-avr-cache-"));
    const before = process.env.BREADPILOT_AVR_CACHE;
    process.env.BREADPILOT_AVR_CACHE = cache;
    try {
      expect((await compile(read("blink-builtin.ino"))).ok).toBe(true);
      const [key] = readdirSync(cache);
      expect(readdirSync(join(cache, key!))).toContain("core.a");
    } finally {
      if (before === undefined) delete process.env.BREADPILOT_AVR_CACHE;
      else process.env.BREADPILOT_AVR_CACHE = before;
    }
  }, 60_000);

  const program = (loop: string, setup = "  pinMode(13, OUTPUT);") => `void setup() {\n${setup}\n}\n\nvoid loop() {\n${loop}\n}\n`;
  const broken: [string, string, { key: string; line?: number; name?: string }][] = [
    ["a missing ; (shown on the line that needs it)", "void setup() {\n  pinMode(13, OUTPUT)\n}\n\nvoid loop() {\n}\n", { key: "missingSemicolon", line: 2 }],
    ["digitalwrite in lower case", program("  digitalwrite(13, HIGH);"), { key: "notDeclared", line: 6, name: "digitalwrite" }],
    ["High instead of HIGH", program("  digitalWrite(13, High);"), { key: "notDeclared", line: 6, name: "High" }],
    ["a variable never declared", program("", "  pinMode(ledPin, OUTPUT);"), { key: "notDeclared", line: 2, name: "ledPin" }],
    ["a missing }", "void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  delay(10);\n", { key: "missingClosingBrace" }],
    ["one } too many", "void setup() {\n  pinMode(13, OUTPUT);\n}\n}\n\nvoid loop() {\n}\n", { key: "extraClosingBrace", line: 4 }],
    ["no setup()", "void loop() {\n  delay(1);\n}\n", { key: "missingSetup" }],
    ["no loop()", "void setup() {\n}\n", { key: "missingLoop" }],
    ["a program bigger than the Uno's flash", `const char a[20000] PROGMEM = {1};\nconst char b[20000] PROGMEM = {2};\nvoid setup() { Serial.begin(9600); Serial.print(pgm_read_byte(&a[millis() % 20000]) + pgm_read_byte(&b[millis() % 20000])); }\nvoid loop() {}\n`, { key: "programTooBig" }],
  ];
  it.each(broken)("%s: exactly one error, the right kind, at the right line", async (_name, src, want) => {
    const r = await compile(src);
    expect(r.ok).toBe(false);
    const errors = r.problems.filter((p) => p.severity === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]!.key).toBe(want.key);
    if (want.line) expect(errors[0]!.line).toBe(want.line);
    if (want.name) expect(errors[0]!.vars.name).toBe(want.name);
  }, 60_000);

  it("stops at its time limit, refuses a huge sketch, and always removes its temporary folder", async () => {
    await compile(read("blink-builtin.ino"), { workRoot }); // the core is built and cached
    const slow = await compile(read("tricky-text.ino"), { timeoutMs: 1, workRoot });
    expect(slow.problems.map((p) => p.key)).toEqual(["compileTimeout"]);
    const huge = await compile("// " + "x".repeat(100_001), { workRoot });
    expect(huge.problems.map((p) => p.key)).toEqual(["sketchTooLong"]);
    expect(readdirSync(workRoot)).toEqual([]);
  }, 60_000);

  it("compiles a changed sketch in well under 5 s once the core is cached", async () => {
    await compile(read("blink-builtin.ino"));
    const r = await compile(read("blink-builtin.ino").replace("500", "150"));
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(5000);
  }, 60_000);
});
