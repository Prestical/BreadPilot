// M22 U7: the uploader against a simulated Uno bootloader: the board ends up holding exactly the program (and it runs in the emulator), the older bootloader's speed works, and every failure stops with its own message.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile, findToolchain } from "@breadpilot/arduino";
import { runUnoProgram } from "@breadpilot/sim";
import { checkUno, PAGE, readHex, UNO_MAX_BYTES, UploadError, uploadToUno, type UploadProgress } from "../src";
import { flashAsHex, SimulatedUno } from "./optiboot";

/** Programs compiled by arduino-cli 1.6.0 for the compiler's tests (packages/arduino/test/fixtures). */
const fixture = (name: string) => readFileSync(new URL(`../../arduino/test/fixtures/${name}`, import.meta.url), "utf8");
/** Four LEDs on D2-D5 showing patterns from a table, 0.25 s each. */
const LEDS = fixture("led-pattern.hex");
/** A button and a knob setting a PWM LED: analogRead and analogWrite. */
const KNOB = fixture("button-knob.hex");
const quick = { wait: async () => {}, answerMs: 5 };

/** The failure an upload ends with. */
async function failure(p: Promise<unknown>): Promise<UploadError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof UploadError) return e;
    throw e;
  }
  throw new Error("the upload didn't fail");
}

describe("Intel HEX", () => {
  it("reads avr-gcc's files into the flash image, gaps as erased flash", () => {
    const img = readHex(LEDS);
    expect(img.bytes.length).toBeGreaterThan(500);
    // An AVR program starts with its interrupt table: a JMP (0x940C) at address 0.
    expect([img.bytes[0], img.bytes[1]]).toEqual([0x0c, 0x94]);
    const gap = readHex(":020000000102FB\n:020006000304F1\n:00000001FF\n");
    expect([...gap.bytes]).toEqual([1, 2, 0xff, 0xff, 0xff, 0xff, 3, 4]);
    expect(readHex(LEDS.replace(/\n/g, "\r\n")).bytes).toEqual(img.bytes);
  });

  it("refuses a wrong checksum, a cut-off file and a line that isn't a record, naming the line", () => {
    expect(() => readHex(":020000000102FA\n:00000001FF\n")).toThrow(/line 1: wrong checksum/);
    expect(() => readHex(":020000000102FB\n")).toThrow(/no end record/);
    expect(() => readHex(":020000000102FB\nhello\n:00000001FF\n")).toThrow(/line 2: not an Intel HEX record/);
  });

  it.skipIf(!findToolchain())("a freshly compiled program's image is exactly its flash size", async () => {
    const r = await compile("void setup() { pinMode(2, OUTPUT); }\nvoid loop() { digitalWrite(2, HIGH); delay(500); digitalWrite(2, LOW); delay(500); }\n");
    expect(readHex(r.hex!).bytes.length).toBe(r.size!.flash);
  }, 60_000);
});

describe("uploading to an Uno R3", () => {
  it("the board holds the program byte for byte, read back page by page, and the program starts", async () => {
    const uno = new SimulatedUno();
    const seen: UploadProgress[] = [];
    const r = await uploadToUno(uno, LEDS, { ...quick, onProgress: (p) => seen.push(p) });
    const img = readHex(LEDS).bytes;
    expect(r).toEqual({ bytes: img.length, baud: 115200 });
    expect([...uno.flash.subarray(0, img.length)]).toEqual([...img]);
    // The rest of the last page is erased flash, as avrdude pads it.
    expect(uno.flash[img.length]).toBe(0xff);
    expect(uno.pagesWritten).toBe(Math.ceil(img.length / PAGE));
    expect(uno).toMatchObject({ resets: 1, programStarted: true, isOpen: false });
    expect(seen.map((p) => p.stage).filter((s, i, a) => a[i - 1] !== s)).toEqual(["reset", "sync", "write", "verify", "done"]);
    expect(seen.at(-1)).toEqual({ stage: "done", done: img.length * 2, total: img.length * 2 });
    // The conversation: sync, signature, enter, (address, page) for each page, (address, read) for each page, leave.
    const n = Math.ceil(img.length / PAGE);
    expect(uno.commands).toEqual([0x30, 0x75, 0x50, ...Array(n).fill([0x55, 0x64]).flat(), ...Array(n).fill([0x55, 0x74]).flat(), 0x51]);
  });

  it("what the board holds runs in the emulator as the program does: the LEDs on D2 and D3 change", async () => {
    const uno = new SimulatedUno();
    const { bytes } = await uploadToUno(uno, LEDS, quick);
    const run = await runUnoProgram({ hex: flashAsHex(uno.flash, bytes), virtualSeconds: 4 });
    const outs = run.events.filter((e) => e.kind === "out");
    const changes = (pin: number) => outs.filter((e) => Number(e.a) === pin).length;
    expect(changes(2)).toBeGreaterThanOrEqual(3);
    expect(changes(3)).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it("a bigger program (a button and a knob, with analogRead and PWM) is written whole too", async () => {
    const uno = new SimulatedUno();
    const img = readHex(KNOB).bytes;
    await uploadToUno(uno, KNOB, quick);
    expect([...uno.flash.subarray(0, img.length)]).toEqual([...img]);
  });

  it("the older bootloader some Uno R3 boards keep answers at 57600: tried after 115200", async () => {
    const uno = new SimulatedUno({ baud: 57600 });
    const r = await uploadToUno(uno, LEDS, quick);
    expect(r.baud).toBe(57600);
    expect(uno.resets).toBe(2);
  });
});

describe("an upload that can't go through stops with its reason", () => {
  it("no answer at either speed (wrong port, no bootloader, the port held by the Arduino IDE)", async () => {
    const uno = new SimulatedUno({ silent: true });
    const e = await failure(uploadToUno(uno, LEDS, quick));
    expect(e.code).toBe("no-sync");
    expect(e.message).toMatch(/didn't answer.*USB cable.*Arduino IDE/);
    expect(uno).toMatchObject({ resets: 2, isOpen: false, pagesWritten: 0 });
  });

  it("another chip: nothing is written", async () => {
    const uno = new SimulatedUno({ signature: [0x1e, 0x98, 0x01] });
    const e = await failure(uploadToUno(uno, LEDS, quick));
    expect(e.code).toBe("wrong-chip");
    expect(e.message).toContain("1E 98 01");
    expect(uno.pagesWritten).toBe(0);
  });

  it("a byte the flash didn't keep is found by the read-back, with its address", async () => {
    const e = await failure(uploadToUno(new SimulatedUno({ badByteAt: 300 }), LEDS, quick));
    expect(e.code).toBe("verify");
    expect(e.message).toContain("address 300");
  });

  it("the cable pulled out in the middle", async () => {
    const e = await failure(uploadToUno(new SimulatedUno({ cutAfterPages: 3 }), LEDS, quick));
    expect(e.code).toBe("lost");
    expect(e.message).toMatch(/cable/);
  });

  it("a program too big for the Uno, or a file that isn't a program, before the board is touched", async () => {
    const uno = new SimulatedUno();
    const big = { bytes: new Uint8Array(UNO_MAX_BYTES + 1) };
    expect((await failure(uploadToUno(uno, big, quick))).code).toBe("too-big");
    expect((await failure(uploadToUno(uno, "not a hex file", quick))).code).toBe("bad-hex");
    expect(uno.resets).toBe(0);
  });
});

describe("each failure says what happened and what to do", () => {
  it("in plain English with every value filled in", async () => {
    const uno = () => new SimulatedUno();
    const fails = [
      await failure(uploadToUno(new SimulatedUno({ silent: true }), LEDS, quick)),
      await failure(uploadToUno(new SimulatedUno({ signature: [0x1e, 0x98, 0x01] }), LEDS, quick)),
      await failure(uploadToUno(new SimulatedUno({ badByteAt: 300 }), LEDS, quick)),
      await failure(uploadToUno(new SimulatedUno({ cutAfterPages: 3 }), LEDS, quick)),
      await failure(uploadToUno(uno(), { bytes: new Uint8Array(UNO_MAX_BYTES + 1) }, quick)),
      await failure(uploadToUno(uno(), "not a hex file", quick)),
    ];
    expect(fails.map((e) => e.code)).toEqual(["no-sync", "wrong-chip", "verify", "lost", "too-big", "bad-hex"]);
    for (const e of fails) expect(e.message).not.toMatch(/\{\w+\}|upload\.|undefined/);
    expect(fails[1]!.message).toBe("This board's chip answered 1E 98 01, not the ATmega328P's 1E 95 0F, so it isn't an Arduino Uno R3. Nothing was written.");
    expect(fails[4]!.message).toBe("The program is 32257 bytes; the Uno takes at most 32256.");
  });
});

describe("checking the board without writing", () => {
  it("wakes the bootloader, checks the chip and leaves: nothing is written, the board's own program starts again", async () => {
    const uno = new SimulatedUno();
    expect(await checkUno(uno, quick)).toEqual({ baud: 115200 });
    expect(uno.commands).toEqual([0x30, 0x75, 0x51]);
    expect(uno).toMatchObject({ pagesWritten: 0, programStarted: true, isOpen: false });
  });

  it("says why when the board doesn't answer or isn't an Uno", async () => {
    expect((await failure(checkUno(new SimulatedUno({ silent: true }), quick))).code).toBe("no-sync");
    expect((await failure(checkUno(new SimulatedUno({ signature: [0x1e, 0x98, 0x01] }), quick))).code).toBe("wrong-chip");
  });
});
