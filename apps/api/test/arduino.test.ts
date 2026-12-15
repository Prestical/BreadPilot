// M22 U5: POST /api/arduino/compile. Only an Arduino board, only code the C++ checker passes, the same .hex
// arduino-cli makes; without a toolchain it says so instead of failing. Compiling tests skip (saying why)
// where the toolchain isn't fetched (npm run arduino:fetch).
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { compile, compilerBlock, findToolchain, ROSETTA_MESSAGE } from "@breadpilot/arduino";
import { formatWire, layoutProject, UNO_R3 } from "@breadpilot/circuit-core";
import { registerArduinoRoutes } from "../src/arduino";

let app: FastifyInstance;
beforeAll(() => {
  app = Fastify();
  registerArduinoRoutes(app);
});
afterAll(async () => {
  await app.close();
});

/** One LED on D2, as the layout engine wires it, in the route's body form. */
const led = layoutProject([{ kind: "led" }], UNO_R3).build;
const wiring = { parts: led.parts, connections: led.wires.map(formatWire).join("\n"), gpioModes: led.gpioModes };
const BLINK = "void setup() {\n  pinMode(2, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(2, HIGH);\n  delay(500);\n  digitalWrite(2, LOW);\n  delay(500);\n}\n";
const post = (body: unknown) => app.inject({ method: "POST", url: "/api/arduino/compile", payload: body as object });
const toolchain = findToolchain();

describe("POST /api/arduino/compile", () => {
  it("refuses a board that isn't programmed in Arduino C++, and an unknown board", async () => {
    expect((await post({ boardId: "pico-2-w", code: BLINK })).json().code).toBe("WRONG_BOARD");
    expect((await post({ boardId: "nope", code: BLINK })).statusCode).toBe(404);
  });

  it("never compiles code the checker finds errors in: it answers with the check", async () => {
    // D7 has nothing wired: A001, an error.
    const res = await post({ ...wiring, code: BLINK.replace(/\(2/g, "(7") });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("CODE_CHECK");
    expect(res.json().check.issues.map((i: { code: string }) => i.code)).toContain("A001");
    expect(res.json().hex).toBeUndefined();
  });

  it("refuses a sketch past the size cap before anything runs", async () => {
    expect((await post({ ...wiring, code: `// ${"x".repeat(100_001)}` })).statusCode).toBe(400);
  });

  it("says when the compiler isn't installed, instead of failing", async () => {
    const other = Fastify();
    registerArduinoRoutes(other, { toolchain: () => null });
    const res = await other.inject({ method: "POST", url: "/api/arduino/compile", payload: { ...wiring, code: BLINK } });
    expect([res.statusCode, res.json().code]).toEqual([503, "NO_COMPILER"]);
    await other.close();
  });

  it("tells an Apple Silicon Mac without Rosetta 2 what to install (D6), and never compiles there", async () => {
    const other = Fastify();
    registerArduinoRoutes(other, { toolchain: () => ({ root: "/x", gccBin: "/x/bin", coreDir: "/x/core", arduinoDefine: "10607" }), block: async () => ({ code: "NEEDS_ROSETTA", message: ROSETTA_MESSAGE }) });
    const res = await other.inject({ method: "POST", url: "/api/arduino/compile", payload: { ...wiring, code: BLINK } });
    expect([res.statusCode, res.json().code]).toEqual([503, "NEEDS_ROSETTA"]);
    expect(res.json().message).toContain("softwareupdate --install-rosetta --agree-to-license");
    await other.close();
  });

  it.skipIf(!toolchain)(`finds that the compiler runs on this computer${toolchain ? "" : " (skipped: run npm run arduino:fetch)"}`, async () => {
    expect(await compilerBlock(toolchain!)).toBeNull();
    // A compiler that can't start is reported as one, not as the learner's mistake.
    expect((await compilerBlock({ ...toolchain!, gccBin: "/nonexistent/bin" }))?.code).toBe("COMPILER_BROKEN");
  });

  it.skipIf(!toolchain)(`compiles a checked sketch to the same .hex as arduino-cli${toolchain ? "" : " (skipped: run npm run arduino:fetch)"}`, async () => {
    const res = await post({ ...wiring, code: BLINK });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect([body.ok, body.problems]).toEqual([true, []]);
    expect(body.hex).toMatch(/^:[0-9A-F]+\r?\n/);
    expect(body.size.flash).toBeGreaterThan(400);
    // Byte for byte what the compiler package makes for it (whose output equals arduino-cli's: packages/arduino tests).
    expect(body.hex).toBe((await compile(BLINK, { toolchain: toolchain! })).hex);
  }, 60_000);
});
