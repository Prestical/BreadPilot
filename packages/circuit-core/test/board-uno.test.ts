// M22 U1: the Arduino Uno R3's board data beside the Pico's. Shape, naming, every fact's source (only
// the A000066 documents, the ATmega328P datasheet DS40002061B, or the pinned Arduino AVR core for a
// software fact), the board registry, and the guards that keep Uno builds out of the Pico's rules.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import unoJson from "../../../data/boards/arduino-uno-r3.json";
import { BOARD_LIST, DEFAULT_BOARD, getBoard, gpioName, isArduinoBoard, isPinLikeLabel, labelMatchesPin, parseBoard, PICO_2_W, UNO_R3 } from "../src/board";
import { pinoutMarkdown } from "../src/pinout-text";
import { validateBuild } from "../src/validate";
import { parseConnections } from "../src/dsl";
import type { BesidePlacement, BoardPin } from "../src/types";

const ROOT = join(__dirname, "../../../");
const placement = UNO_R3.placement as BesidePlacement;
const pin = (name: string) => UNO_R3.pins.find((p) => p.name === name)!;
const named = (type: BoardPin["type"]) => UNO_R3.pins.filter((p) => p.type === type).map((p) => p.phys);

describe("Arduino Uno R3 ground truth", () => {
  it("has 32 sockets, each in exactly one of its 3 headers (POWER 1-8, ANALOG IN 9-14, DIGITAL 15-32)", () => {
    expect(UNO_R3.pins.map((p) => p.phys)).toEqual(Array.from({ length: 32 }, (_, i) => i + 1));
    expect(placement.headers.map((h) => [h.id, h.sockets[0], h.sockets.at(-1)])).toEqual([
      ["power", 1, 8],
      ["analog", 9, 14],
      ["digital", 15, 32],
    ]);
    expect(placement.maxWiresPerSocket).toBe(1);
  });

  it("has the datasheet's socket order (A000066 p.10, JANALOG and JDIGITAL)", () => {
    expect(UNO_R3.pins.map((p) => p.name)).toEqual([
      "NC", "IOREF", "RESET", "3.3V", "5V", "GND", "GND", "VIN",
      "A0", "A1", "A2", "A3", "A4", "A5",
      "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13", "GND", "AREF", "SDA", "SCL",
    ]);
    expect(named("ground")).toEqual([6, 7, 29]);
    expect(named("nc")).toEqual([1]);
  });

  it("has the supplies with their voltages and limits", () => {
    expect(pin("5V").voltage).toBe(5);
    expect([pin("3.3V").voltage, pin("3.3V").maxLoadMa]).toEqual([3.3, 50]); // full pinout p.1
    expect(pin("VIN").voltageRange).toEqual([7, 12]); // datasheet p.5 §2.2
    expect(pin("IOREF").voltage).toBe(5);
    expect(pin("AREF").role).toBe("adcRef");
  });

  it("names its 20 GPIOs D0-D13 and A0-A5 (= GPIO 14-19), with SDA/SCL as copies of A4/A5", () => {
    const gpio = UNO_R3.pins.filter((p) => p.type === "gpio" && p.sameAs === undefined);
    expect(gpio.map((p) => p.gpio).sort((a, b) => a! - b!)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    for (const p of gpio) expect(p.name).toBe(gpioName(UNO_R3, p.gpio!));
    expect([pin("SDA").sameAs, pin("SCL").sameAs]).toEqual([13, 14]);
    expect(UNO_R3.pins.filter((p) => p.adc !== undefined).map((p) => [p.name, p.adc])).toEqual([0, 1, 2, 3, 4, 5].map((n) => [`A${n}`, n]));
  });

  it("has PWM on exactly D3, D5, D6, D9, D10, D11 (the ~ pins)", () => {
    expect(UNO_R3.pins.filter((p) => p.functions?.includes("PWM")).map((p) => p.name)).toEqual(["D3", "D5", "D6", "D9", "D10", "D11"]);
  });

  it("keeps D0/D1 (USB serial) and D13 (the L LED) for last", () => {
    expect(UNO_R3.pins.filter((p) => p.avoid).map((p) => [p.name, p.avoid])).toEqual([
      ["D0", "serial"],
      ["D1", "serial"],
      ["D13", "onboardLed"],
    ]);
  });

  it("has the ATmega328P's current and level facts (DS40002061B Table 30-1)", () => {
    const c = UNO_R3.electrical.pinCurrent!;
    expect([c.recommendedMaxMa, c.absoluteMaxMa, c.supplyPinsMaxMa]).toEqual([20, 40, 200]);
    expect([c.outputHighMinV, c.outputLowMaxV, c.inputHighMinV, c.inputLowMaxV]).toEqual([4.2, 0.9, 3.0, 1.5]);
    expect(c.pullUpOhms).toEqual([20000, 50000]);
    expect(c.pullDownOhms).toBeUndefined();
    expect(c.sourceGroups.map((g) => g.maxMa)).toEqual([150, 150]);
    expect(c.sinkGroups.map((g) => g.maxMa)).toEqual([100, 100, 100]);
    // Every GPIO is in exactly one source group and one sink group.
    const gpio = UNO_R3.pins.filter((p) => p.type === "gpio" && p.sameAs === undefined).map((p) => p.name).sort();
    expect(c.sourceGroups.flatMap((g) => g.pins).sort()).toEqual(gpio);
    expect(c.sinkGroups.flatMap((g) => g.pins).sort()).toEqual(gpio);
    expect([UNO_R3.electrical.logicVoltage, UNO_R3.electrical.adcReadMax, UNO_R3.electrical.ledTargetMa]).toEqual([5, 1023, 15]);
  });

  it("has socket positions on a 2.54 mm grid with the 4.06 mm step between D7 and D8", () => {
    const along = (name: string) => pin(name).along!;
    expect(+(along("D7") - along("D8")).toFixed(2)).toBe(4.06);
    const digital = UNO_R3.pins.filter((p) => p.header === "digital");
    for (let i = 1; i < digital.length; i++) {
      const step = +(digital[i - 1]!.along! - digital[i]!.along!).toFixed(2);
      expect([2.54, 4.06], `${digital[i - 1]!.name} → ${digital[i]!.name}`).toContain(step);
    }
  });
});

// ---- sources ------------------------------------------------------------------------------------

/** The documents a fact may cite, with their page counts. */
const DOCS: Record<string, { pages: number; folder: string }> = {
  "A000066-datasheet.pdf": { pages: 14, folder: "arduino-uno-r3" },
  "A000066-full-pinout.pdf": { pages: 5, folder: "arduino-uno-r3" },
  "A000066-schematics.pdf": { pages: 2, folder: "arduino-uno-r3" },
  "atmega328p-datasheet.pdf": { pages: 653, folder: "atmega328p" },
};
const CORE = `Arduino AVR core ${(JSON.parse(readFileSync(join(ROOT, "tools/arduino/toolchain.json"), "utf8")) as { core: { version: string } }).core.version}`;

type Ref = { doc?: string; page?: number; software?: string; file?: string; decision?: string };
/** Every `src` list in the board file with where it is; problems with a reference as text. */
function sources(json: unknown): { where: string; refs: Ref[] }[] {
  const out: { where: string; refs: Ref[] }[] = [];
  const walk = (v: unknown, where: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (k === "src" || k.endsWith("Src")) out.push({ where: `${where}.${k}`, refs: x as Ref[] });
        else walk(x, `${where}.${k}`);
      }
    }
  };
  walk(json, "");
  return out;
}
function refProblem(r: Ref, where: string): string | null {
  if (r.doc !== undefined) {
    const d = DOCS[r.doc];
    if (!d) return `cites ${r.doc}, not an allowed document`;
    if (!Number.isInteger(r.page) || r.page! < 1 || r.page! > d.pages) return `${r.doc} has no page ${r.page}`;
    return null;
  }
  if (r.software !== undefined) return r.software === CORE && r.file ? null : `software fact from ${r.software}, not the pinned ${CORE}`;
  // A decision is BreadPilot's choice, never a board fact: only the placement and the LED target are decisions.
  if (r.decision !== undefined) return /^\.placement\.src|^\.electrical\.ledTargetSrc/.test(where) ? null : "a decision where a fact is needed";
  return "a reference that is no document, software or decision";
}
const problems = (json: unknown) => sources(json).flatMap(({ where, refs }) => (refs.length ? refs.flatMap((r) => (refProblem(r, where) ? [`${where}: ${refProblem(r, where)}`] : [])) : [`${where}: empty`]));

describe("every Uno fact has its source", () => {
  it("cites only the A000066 documents, the ATmega328P datasheet (with a real page) or the pinned core", () => {
    expect(problems(unoJson)).toEqual([]);
  });

  it("gives every socket at least one document page, and every fact block a source", () => {
    for (const p of unoJson.pins) expect((p.src as Ref[]).some((r) => r.doc), `socket ${p.phys}`).toBe(true);
    const where = sources(unoJson).map((s) => s.where);
    for (const block of [".electrical.src", ".electrical.pinCurrent.src", ".onboardLed.src", ".usb.src", ".mechanical.src", ".placement.src"]) expect(where, block).toContain(block);
  });

  it("finds a fact without a source, a made-up document, a page past the end and a decision used as a fact", () => {
    const bad = JSON.parse(JSON.stringify(unoJson)) as typeof unoJson & Record<string, unknown>;
    bad.pins[16]!.src = [];
    (bad.pins[17]!.src as Ref[]) = [{ doc: "some-blog.pdf", page: 1 }];
    (bad.electrical.pinCurrent.src as Ref[]) = [{ doc: "atmega328p-datasheet.pdf", page: 900 }];
    (bad.usb.src as Ref[]) = [{ decision: "we think so" }];
    expect(problems(bad).sort()).toEqual([
      ".electrical.pinCurrent.src: atmega328p-datasheet.pdf has no page 900",
      ".pins[16].src: empty",
      ".pins[17].src: cites some-blog.pdf, not an allowed document",
      ".usb.src: a decision where a fact is needed",
    ]);
  });

  it("lists each cited document with its SHA-256 in reference.md, and a local copy matches it", () => {
    const cited = new Set(sources(unoJson).flatMap((s) => s.refs.flatMap((r) => (r.doc ? [r.doc] : []))));
    expect([...cited].sort()).toEqual(Object.keys(DOCS).sort());
    for (const doc of cited) {
      const dir = join(ROOT, "docs/hardware", DOCS[doc]!.folder);
      const row = readFileSync(join(dir, "reference.md"), "utf8").split("\n").find((l) => l.startsWith(`| ${doc} |`));
      expect(row, doc).toBeDefined();
      const sha = /\b([0-9a-f]{64})\b/.exec(row!)![1];
      if (existsSync(join(dir, doc))) expect(createHash("sha256").update(readFileSync(join(dir, doc))).digest("hex"), doc).toBe(sha);
    }
  });

  it("keeps the documents out of git and out of the documentation search", () => {
    const ignore = readFileSync(join(ROOT, ".gitignore"), "utf8");
    for (const folder of ["arduino-uno-r3", "atmega328p"]) {
      expect(ignore).toContain(`docs/hardware/${folder}/*.pdf`);
      const rag = readFileSync(join(ROOT, "docs/hardware", folder, ".ragignore"), "utf8");
      for (const [doc, d] of Object.entries(DOCS)) if (d.folder === folder) expect(rag.split("\n"), doc).toContain(doc);
    }
  });

  it("is English, plain ASCII, and never calls a board a clone", () => {
    const text = readFileSync(join(ROOT, "data/boards/arduino-uno-r3.json"), "utf8");
    expect(/[^\x00-\x7f]/.test(text)).toBe(false);
    expect(text).not.toMatch(/clone|genuine/i);
  });
});

describe("two boards", () => {
  it("knows the Pico and the Uno, the Pico first and by default", () => {
    expect(BOARD_LIST.map((b) => b.id)).toEqual(["pico-2-w", "arduino-uno-r3"]);
    expect(DEFAULT_BOARD).toBe(PICO_2_W);
    expect(getBoard("arduino-uno-r3")).toBe(UNO_R3);
    expect(getBoard("pico-2-wh")).toBe(PICO_2_W);
  });

  it("names each board's pins and language its own way", () => {
    expect([PICO_2_W.gpioNaming, PICO_2_W.codeLanguage, isArduinoBoard(PICO_2_W)]).toEqual(["pico", "micropython", false]);
    expect([UNO_R3.gpioNaming, UNO_R3.codeLanguage, isArduinoBoard(UNO_R3)]).toEqual(["arduino", "arduino-cpp", true]);
    expect([gpioName(PICO_2_W, 15), gpioName(UNO_R3, 7), gpioName(UNO_R3, 14)]).toEqual(["GP15", "D7", "A0"]);
    expect([isPinLikeLabel(UNO_R3, "D12"), isPinLikeLabel(UNO_R3, "a3"), isPinLikeLabel(UNO_R3, "GP5")]).toEqual([true, true, false]);
    expect([isPinLikeLabel(PICO_2_W, "GP5"), isPinLikeLabel(PICO_2_W, "D12")]).toEqual([true, false]);
    expect([labelMatchesPin(pin("A0"), "D14"), labelMatchesPin(pin("A4"), "sda"), labelMatchesPin(pin("3.3V"), "3V3")]).toEqual([true, true, true]);
  });

  it("refuses broken Uno data: wrong pin name, a socket in no header, no position, a copy of a non-GPIO", () => {
    const copy = () => JSON.parse(JSON.stringify(unoJson)) as typeof unoJson;
    const renamed = copy();
    renamed.pins[16]!.name = "GP2";
    expect(() => parseBoard(renamed)).toThrow(/gpio\/name mismatch/);
    const lost = copy();
    lost.placement.headers[2]!.sockets.pop();
    expect(() => parseBoard(lost)).toThrow(/exactly one header/);
    const unplaced = copy();
    delete (unplaced.pins[20] as { along?: number }).along;
    expect(() => parseBoard(unplaced)).toThrow(/position along the board/);
    const wrongCopy = copy();
    (wrongCopy.pins[30] as { sameAs?: number }).sameAs = 5;
    expect(() => parseBoard(wrongCopy)).toThrow(/isn't a GPIO/);
  });

  it("checks an Uno build with its own rules (M22 U3): an empty Uno build is clean, a short is caught", () => {
    expect(validateBuild({ boardId: "arduino-uno-r3", parts: [], wires: [], gpioModes: {} }).issues).toEqual([]);
    const short = parseConnections("#5(5V) -> #6(GND)", UNO_R3).wires;
    expect(validateBuild({ boardId: "arduino-uno-r3", parts: [], wires: short, gpioModes: {} }).issues.map((i) => i.code)).toEqual(["E001"]);
  });

});

describe("generated Uno pinout text", () => {
  it("is up to date with the board JSON (run `npm run gen:pinout`)", () => {
    expect(readFileSync(join(ROOT, "data/boards/arduino-uno-r3.pinout.generated.md"), "utf8")).toBe(pinoutMarkdown(UNO_R3));
  });

  it("speaks Arduino C++ and the board's own facts", () => {
    const md = pinoutMarkdown(UNO_R3);
    expect(md).toContain("Socket 17 (DIGITAL (PWM ~) header) is D2.");
    expect(md).toContain("analogRead(A0) reads 0-1023");
    expect(md).toContain("PWM pins (analogWrite): D3, D5, D6, D9, D10, D11.");
    expect(md).toContain("at most 20 mA per I/O pin (absolute maximum 40 mA)");
    expect(md).not.toMatch(/MicroPython|Never connect 5 V/);
  });
});
