// M22 U7: sending a program to an Arduino Uno R3 from the page, and the download fallback. Send to the Uno
// runs against the simulated bootloader (packages/upload/test/optiboot.ts); the sketch-to-.hex path is
// checked with a stubbed engine. The programs are the compiler tests' sketches.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutProject, UNO_R3, type Build } from "@breadpilot/circuit-core";
import { readHex, uploadToUno } from "@breadpilot/upload";
import { SimulatedUno } from "../../../packages/upload/test/optiboot";
import { arduinoStarter, unoProgram } from "../src/run/uno";
import { crc32, sketchName, unoDownload } from "../src/run/unoDownload";
import { sendToUno, type SendDeps, type SendStatus } from "../src/run/unoSend";

const HEX = readFileSync(new URL("../../../packages/arduino/test/fixtures/led-pattern.hex", import.meta.url), "utf8");
/** One LED on D2, as the layout engine wires it. */
const LED: Build = layoutProject([{ kind: "led" }], UNO_R3).build;
const BLINK = "void setup() {\n  pinMode(2, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(2, HIGH);\n  delay(500);\n  digitalWrite(2, LOW);\n  delay(500);\n}\n";
const quick = { wait: async () => {}, answerMs: 5 };

describe("Send to the Uno R3", () => {
  const deps = (board = new SimulatedUno(), over: Partial<SendDeps> = {}): SendDeps => ({
    findBoard: async () => ({ ok: true, port: {} as never, name: "Arduino Uno R3 (CH340 USB chip)" }),
    program: async () => ({ hex: HEX, problems: [] }),
    linkOf: () => board,
    upload: (link, hex, opts) => uploadToUno(link, hex, { ...opts, ...quick }),
    ...over,
  });

  it("writes the program byte for byte, saying each step, and names the board", async () => {
    const board = new SimulatedUno();
    const seen: SendStatus[] = [];
    const end = await sendToUno({ code: BLINK, build: LED }, (s) => seen.push(s), deps(board));
    expect(end).toEqual({ kind: "done", text: "Sent to Arduino Uno R3 (CH340 USB chip). It runs your program now." });
    const img = readHex(HEX).bytes;
    expect([...board.flash.subarray(0, img.length)]).toEqual([...img]);
    expect(seen.map((s) => s.text).filter((t, i, a) => a[i - 1] !== t)).toEqual(["Looking for the board…", "Found Arduino Uno R3 (CH340 USB chip). Making the program…", "Restarting the board…", "Waking the board's loader…", "Writing…", "Checking…", "Done", "Sent to Arduino Uno R3 (CH340 USB chip). It runs your program now."]);
  });

  it("never sends an unsafe circuit, and doesn't even look for the board", async () => {
    const findBoard = vi.fn();
    const shorted: Build = { ...LED, wires: [...LED.wires, { from: { kind: "pico", phys: 5, label: "5V" }, to: { kind: "pico", phys: 6, label: "GND" } }] };
    const end = await sendToUno({ code: BLINK, build: shorted }, () => {}, deps(undefined, { findBoard }));
    expect(end.kind).toBe("refused");
    expect(end.text).toMatch(/isn't safe yet/);
    expect(findBoard).not.toHaveBeenCalled();
  });

  it("says why it stopped: no board, a program with errors, a board that doesn't answer", async () => {
    expect((await sendToUno({ code: BLINK, build: LED }, () => {}, deps(undefined, { findBoard: async () => ({ ok: false, message: "No Arduino Uno R3 found." }) }))).text).toBe("No Arduino Uno R3 found.");
    const errors = await sendToUno({ code: BLINK, build: LED }, () => {}, deps(undefined, { program: async () => ({ problems: [{ line: 2, message: "a \";\" is missing" }] }) }));
    expect([errors.kind, errors.text]).toEqual(["refused", "Fix the program first:"]);
    const silent = await sendToUno({ code: BLINK, build: LED }, () => {}, deps(new SimulatedUno({ silent: true })));
    expect(silent.text).toMatch(/^The board didn't answer\./);
  });
});

describe("from a sketch to a .hex in the page", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  it("stops at the checker's errors without asking the engine", async () => {
    const fetchSpy = reply(200, {});
    vi.stubGlobal("fetch", fetchSpy);
    const r = await unoProgram(BLINK.replace(/\(2/g, "(7"), LED);
    expect(r.problems[0]!.message).toMatch(/^uses D7, but nothing is wired to D7/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses a lesson's own compiled program while the code is unchanged", async () => {
    vi.stubGlobal("fetch", reply(500, {}));
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(BLINK)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(await unoProgram(BLINK, LED, { hex: HEX, sourceSha256: sha })).toEqual({ hex: HEX, problems: [] });
  });

  it("sends the code with its wiring to the engine, and puts the compiler's problems in plain words", async () => {
    const fetchSpy = reply(200, { ok: false, problems: [{ severity: "error", key: "missingSemicolon", vars: {}, line: 3, message: "expected ';' before '}' token" }] });
    vi.stubGlobal("fetch", fetchSpy);
    expect((await unoProgram(BLINK, LED)).problems).toEqual([{ line: 3, message: 'a ";" is missing at the end of this line' }]);
    const body = JSON.parse(String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ boardId: "arduino-uno-r3", code: BLINK, gpioModes: { D2: "out" } });
    expect(body.connections).toContain("#17(D2)");
  });

  it("says plainly when there is no compiler (503) or no engine at all", async () => {
    vi.stubGlobal("fetch", reply(503, { code: "NO_COMPILER", message: "The Arduino compiler isn't installed." }));
    expect(await unoProgram(BLINK, LED)).toEqual({ noCompiler: true, problems: [{ message: "this copy of BreadPilot has no Arduino compiler, so only the lessons' own programs can run" }] });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect((await unoProgram(BLINK, LED)).noCompiler).toBe(true);
  });

  it("gives a first sketch that sets up each wired pin", () => {
    expect(arduinoStarter(LED)).toBe("void setup() {\n  pinMode(2, OUTPUT);\n}\n\nvoid loop() {\n  // What the Uno does again and again.\n}\n");
  });
});

describe("Download for the Uno R3 (the fallback)", () => {
  it("names the sketch as the Arduino IDE wants it, with accented letters spelled plainly", () => {
    expect(sketchName("Blink, then fade!")).toBe("blink_then_fade");
    expect(sketchName("Café Lights")).toBe("cafe_lights");
    expect(sketchName("2 LEDs")).toBe("sketch_2_leds");
  });

  it("checksums its files with CRC-32", () => expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926));

  const hasUnzip = spawnSync("unzip", ["-v"]).status === 0;
  it.skipIf(!hasUnzip)(`is a real .zip with the sketch folder and its .hex, which a standard unzip reads${hasUnzip ? "" : " (skipped: no unzip here)"}`, () => {
    const d = unoDownload("Blink", BLINK, HEX);
    expect([d.fileName, d.name]).toEqual(["blink.zip", "blink"]);
    const work = mkdtempSync(join(tmpdir(), "bp-unozip-"));
    try {
      writeFileSync(join(work, d.fileName), d.bytes);
      execFileSync("unzip", ["-q", join(work, d.fileName), "-d", join(work, "out")]);
      expect(readFileSync(join(work, "out", "blink", "blink.ino"), "utf8")).toBe(BLINK);
      expect(readFileSync(join(work, "out", "blink", "blink.hex"), "utf8")).toBe(HEX);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
