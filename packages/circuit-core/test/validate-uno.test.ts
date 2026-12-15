// M22 U3: golden tests for every validator rule the Arduino Uno R3 can trigger, ported from the Pico's: each known-bad circuit gives its code, each good one gives nothing. Numbers come from the ATmega328P datasheet and the parts' packs, never from a lesson.
import { describe, expect, it } from "vitest";
import { UNO_R3 } from "../src/board";
import { parseConnections } from "../src/dsl";
import { readFileSync } from "node:fs";
import type { Build, GpioMode, Issue, Part } from "../src/types";
import { validateBuild as validate } from "../src/validate";
import { btn, led, motor, pot, res, sonar } from "./helpers";

/** Every issue these tests make, so the last test can check that every code the Uno can give was made. */
const seen: Issue[] = [];
const validateBuild = (b: Build) => {
  const report = validate(b);
  seen.push(...report.issues);
  return report;
};

/** A build on the Uno from parts and wire lines in the Uno's sockets (#17(D2), #5(5V), #6(GND) …). */
function mk(parts: Part[], dsl: string, gpioModes: Record<string, GpioMode> = {}): Build {
  const parsed = parseConnections(dsl, UNO_R3);
  if (parsed.errors.length) throw new Error(`DSL error in test: ${JSON.stringify(parsed.errors)}`);
  return { boardId: UNO_R3.id, parts, wires: parsed.wires, gpioModes };
}
const codes = (b: Build) => validateBuild(b).issues.map((i) => i.code).sort();
const issue = (b: Build, code: string) => validateBuild(b).issues.find((i) => i.code === code);
const S = Object.fromEntries(UNO_R3.pins.filter((p) => p.sameAs === undefined).map((p) => [p.name, p.phys]));
/** "#17(D2)" for a socket by name; GND is socket 6 unless another is asked for. */
const at = (name: string, phys = S[name]!) => `#${phys}(${name})`;
const GND = at("GND", 6);
const GND2 = at("GND", 7);
const GND3 = at("GND", 29);
const RED = (n: number, pin: string, row: number, ohms = 220) => ({
  parts: [res(`R${n}`, `${row}h`, `${row + 3}h`, ohms), led(`LED${n}`, `${row + 3}g`, `${row + 4}g`)],
  dsl: `${at(pin)} -> #${row}j(R${n}.a)\n#${row + 4}j(LED${n}.cathode) -> #RR-(GND)`,
});

describe("good circuits pass cleanly", () => {
  it("an LED with 220 Ω on D2", () => {
    const l = RED(1, "D2", 30);
    expect(validateBuild(mk(l.parts, `${GND} -> #RR-(GND)\n${l.dsl}`, { D2: "out" }))).toEqual({ ok: true, errors: 0, warnings: 0, issues: [] });
  });

  it("a button to GND with the internal pull-up", () => {
    expect(codes(mk([btn("BTN1", 30)], `${at("D2")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> ${GND}`, { D2: "in_pullup" }))).toEqual([]);
  });

  it("a knob between 5V and GND on A0", () => {
    expect(codes(mk([pot("POT1", 30)], `${at("5V")} -> #30j(POT1.end1)\n${at("A0")} -> #31j(POT1.wiper)\n#32j(POT1.end2) -> ${GND}`, { A0: "adc" }))).toEqual([]);
  });

  it("a 5 V sensor (HC-SR04) straight on the Uno: its 5 V ECHO is fine on a 5 V pin", () => {
    const b = mk([sonar("US1", 30)], `${at("5V")} -> #30j(US1.vcc)\n#33j(US1.gnd) -> ${GND}\n${at("D2")} -> #31j(US1.trig)\n${at("D3")} -> #32j(US1.echo)`, { D2: "out", D3: "in" });
    expect(codes(b)).toEqual([]);
  });

  it("a button to 5V with its own 10 kΩ pull-down resistor", () => {
    const b = mk([btn("BTN1", 30), res("R1", "32h", "36h", 10000)], `${at("5V")} -> #30j(BTN1.1b)\n${at("D2")} -> #32j(BTN1.2b)\n#36j(R1.b) -> ${GND}`, { D2: "in" });
    expect(codes(b)).toEqual([]);
  });
});

describe("E001 short circuit", () => {
  it("5V straight to GND", () => expect(codes(mk([], `${at("5V")} -> ${GND}`))).toContain("E001"));
  it("3.3V to GND through a button: a short only while pressed", () => {
    const short = issue(mk([btn("BTN1", 30)], `${at("3.3V")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> ${GND}`), "E001");
    expect(short?.when).toBe("when BTN1 is pressed");
  });
  it("5V to GND through the power rails", () => expect(codes(mk([], `${at("5V")} -> #RR+(5V)\n${GND} -> #RR-(GND)\n#RR+:20 -> #RR-:20`))).toContain("E001"));
});

describe("E002 two supplies joined", () => {
  it("3.3V to 5V", () => expect(codes(mk([], `${at("3.3V")} -> ${at("5V")}`))).toContain("E002"));
  it("VIN to 5V", () => expect(codes(mk([], `${at("VIN")} -> ${at("5V")}`))).toContain("E002"));
  it("IOREF to 5V is not a second supply (IOREF is the 5 V logic level)", () => expect(codes(mk([], `${at("IOREF")} -> ${at("5V")}`))).not.toContain("E002"));
});

describe("E003 a pin tied directly", () => {
  it("an output straight to GND", () => expect(codes(mk([], `${at("D2")} -> ${GND}`, { D2: "out" }))).toContain("E003"));
  it("an input tied to GND for good", () => expect(codes(mk([], `${at("D2")} -> ${GND}`, { D2: "in" }))).toContain("E003"));
  it("two outputs joined", () => expect(codes(mk([], `${at("D2")} -> ${at("D3")}`, { D2: "out", D3: "out" }))).toContain("E003"));
  it("an output shorted to GND only while a button is pressed", () => {
    const b = mk([btn("BTN1", 30)], `${at("D2")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> ${GND}`, { D2: "out" });
    expect(issue(b, "E003")?.when).toBe("when BTN1 is pressed");
  });
});

describe("E004 an LED without a resistor", () => {
  it("D2 → LED → GND", () => expect(codes(mk([led("LED1", "30g", "31g")], `${at("D2")} -> #30j(LED1.anode)\n#31j(LED1.cathode) -> ${GND}`, { D2: "out" }))).toContain("E004"));
  it("5V → LED → LED → GND (still no resistor)", () => {
    const b = mk([led("LED1", "30g", "31g"), led("LED2", "31h", "32h")], `${at("5V")} -> #30j(LED1.anode)\n#32j(LED2.cathode) -> ${GND}`);
    expect(codes(b)).toEqual(["E004", "E004"]);
    expect(validateBuild(b).issues.filter((i) => i.code === "E004").map((i) => i.parts)).toEqual([["LED1"], ["LED2"]]);
  });
  it("a button that bypasses the LED's resistor while pressed", () => {
    const l = RED(1, "D2", 30);
    const b = mk([...l.parts, btn("BTN1", 40)], `${GND} -> #RR-(GND)\n${l.dsl}\n#30i -> #40j(BTN1.1b)\n#42j(BTN1.2b) -> #33i`, { D2: "out" });
    expect(codes(b)).toContain("E004");
  });
});

describe("E005 a part shorted by the breadboard", () => {
  it("a resistor with both legs in one strip", () => expect(codes(mk([res("R1", "30a", "30c")], ""))).toContain("E005"));
  it("a button turned so it is always pressed", () => {
    const b = mk([{ ref: "BTN1", type: "button-6mm", legs: { "1a": "30g", "2a": "30h", "1b": "32g", "2b": "32h" } }], "");
    expect(codes(b)).toContain("E005");
    expect(issue(b, "E005")!.message).toMatch(/always pressed/);
  });
  it("an LED shorted out, with words that say so", () => {
    const b = mk([res("R1", "30h", "33h"), led("LED1", "33g", "33f")], `${at("D2")} -> #30j(R1.a)`, { D2: "out" });
    expect(issue(b, "E005")!.message).toMatch(/LED1 is shorted out: its .* are in the same connected strip/);
  });
});

describe("E006 unknown or mismatched names", () => {
  it("a socket name that doesn't match its number", () => {
    const b = mk([], "#17(D3) -> #30a");
    expect(codes(b)).toEqual(["E006"]);
    expect(issue(b, "E006")!.message).toMatch(/17 is D2, not D3/);
  });
  it("a socket number the Uno doesn't have", () => expect(codes(mk([], "#40(GND) -> #30a"))).toEqual(["E006"]));
  it("a label that names a part that isn't there", () => expect(codes(mk([], `${at("D2")} -> #30j(R9.a)`, { D2: "out" }))).toContain("E006"));
  it("a label that names the wrong leg for its row", () => expect(codes(mk([res("R1", "30h", "33h")], `${at("D2")} -> #30j(R1.b)`, { D2: "out" }))).toContain("E006"));
  it("an unknown part type", () => expect(codes(mk([{ ref: "X1", type: "warp-drive", legs: { a: "30a" } }], ""))).toContain("E006"));
  it("a mode on something that isn't a pin the code can set", () => expect(codes(mk([], "", { "5V": "out" }))).toContain("E006"));
  it("E006 lists the Uno's own pins", () => expect(issue(mk([], "", { GP16: "out" }), "E006")!.message).toMatch(/D0-D13.*A0-A5|A0-A5.*D0-D13/));
});

describe("E007 too much voltage into a pin", () => {
  it("a pin wired to VIN (7-12 V)", () => expect(codes(mk([], `${at("D2")} -> ${at("VIN")}`, { D2: "in" }))).toContain("E007"));
  it("a pin on 5V is fine on a 5 V board", () => expect(codes(mk([], `${at("D2")} -> ${at("5V")}`, { D2: "in" }))).not.toContain("E007"));
  it("an analog output that follows its supply, on a module powered from VIN", () => {
    const wl = { ref: "WL1", type: "water-level-sensor", legs: { gnd: "30g", vcc: "31g", sig: "32g" } };
    const b = mk([wl], `#30j(WL1.gnd) -> ${GND}\n${at("VIN")} -> #31j(WL1.vcc)\n${at("A0")} -> #32j(WL1.sig)`, { A0: "adc" });
    expect(issue(b, "E007")!.message).toMatch(/can rise to the module's ~\d+(\.\d+)? V supply/);
  });
});

describe("E008 analog on a pin without an ADC", () => {
  it("adc mode on D2", () => expect(issue(mk([], "", { D2: "adc" }), "E008")!.message).toMatch(/Only A0, A1, A2, A3, A4 and A5 have an ADC/));
  it("a knob's wiper on a digital pin, or on A0 not set to adc", () => {
    const knob = (pin: string) => mk([pot("POT1", 30)], `${at("5V")} -> #30j(POT1.end1)\n${at(pin)} -> #31j(POT1.wiper)\n#32j(POT1.end2) -> ${GND}`, { [pin]: "in" });
    expect(codes(knob("D2"))).toContain("E008");
    expect(issue(knob("A0"), "E008")!.message).toMatch(/set A0 to "adc" mode/);
  });
});

describe("E009 bus pins", () => {
  it("I2C SDA on a pin that can't be SDA", () => expect(issue(mk([], "", { D2: "i2c0_sda", A5: "i2c0_scl" }), "E009")!.message).toMatch(/Pins that can: A4/));
  it("an I2C bus with SDA but no SCL", () => expect(codes(mk([], "", { A4: "i2c0_sda" }))).toContain("E009"));
  it("an SPI bus without its clock", () => expect(codes(mk([], "", { D11: "spi0_copi" as GpioMode, D12: "spi0_cipo" as GpioMode }))).toContain("E009"));
  it("the Uno's I2C pair A4/A5 passes", () => expect(codes(mk([], "", { A4: "i2c0_sda", A5: "i2c0_scl" }))).toEqual([]));
});

describe("E011 an input used to light an LED", () => {
  it("a pin set to input drives an LED", () => {
    const l = RED(1, "D2", 30);
    expect(codes(mk(l.parts, `${GND} -> #RR-(GND)\n${l.dsl}`, { D2: "in" }))).toContain("E011");
  });
});

describe("E012 a pin without a mode", () => {
  it("a wired pin with no mode", () => {
    const l = RED(1, "D2", 30);
    expect(codes(mk(l.parts, `${GND} -> #RR-(GND)\n${l.dsl}`))).toContain("E012");
  });
});

describe("E013 holes and sockets", () => {
  it("two legs in one hole", () => expect(codes(mk([res("R1", "30a", "33a"), res("R2", "30a", "36a")], ""))).toContain("E013"));
  it("a hole the breadboard doesn't have", () => expect(codes(mk([res("R1", "64a", "66a")], ""))).toContain("E013"));
  it("two jumpers in one header socket (a female header takes one pin)", () => {
    expect(codes(mk([res("R1", "30h", "33h")], `${at("D2")} -> #30j(R1.a)\n${at("D2")} -> #33j(R1.b)`, { D2: "out" }))).toContain("E013");
  });
});

describe("E020 a pull-down the chip doesn't have (ATmega328P: pull-ups only, datasheet p. 84)", () => {
  it("in_pulldown on an Uno pin, with what to do instead", () => {
    const b = mk([btn("BTN1", 30)], `${at("5V")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> ${at("D2")}`, { D2: "in_pulldown" });
    expect(issue(b, "E020")!.message).toMatch(/D2 can't use "in_pulldown": the Uno's chip has internal pull-ups only.*10 kΩ resistor from D2 to GND/);
    // W003's "wire the button to 5V instead" would leave the pin floating on a chip without pull-downs.
    expect(issue(mk([btn("BTN1", 30)], `#30j(BTN1.1b) -> ${at("D2")}\n#32j(BTN1.2b) -> ${at("GND")}`, { D2: "in_pulldown" }), "W003")).toBeUndefined();
  });
});

describe("W001 the 3.3V pin's 50 mA", () => {
  it("47 Ω from 3.3V to GND: about 70 mA", () => {
    const b = mk([res("R1", "30h", "33h", 47)], `${at("3.3V")} -> #30j(R1.a)\n#33j(R1.b) -> ${GND}`);
    expect(issue(b, "W001")!.message).toMatch(/about 70 mA, more than the 50 mA/);
  });
  it("counts a part's known load: one 150 mA motor on 3.3V", () => {
    const b = mk([motor("M1", "30g", "31g")], `${at("3.3V")} -> #30j(M1.a)\n#31j(M1.b) -> ${GND}`);
    expect(issue(b, "W001")!.message).toMatch(/about 150 mA, more than the 50 mA/);
  });
  it("current from 5V doesn't count toward the 3.3V pin", () => {
    expect(codes(mk([res("R1", "30h", "33h", 1000)], `${at("5V")} -> #30j(R1.a)\n#33j(R1.b) -> ${GND}`))).toEqual([]);
  });
});

describe("W002 a high-current part on a pin", () => {
  it("a motor straight on D2", () => expect(codes(mk([motor("M1", "30g", "31g")], `${at("D2")} -> #30j(M1.a)\n#31j(M1.b) -> ${GND}`, { D2: "out" }))).toContain("W002"));
});

describe("W003 inputs that can't read right", () => {
  it("a floating input, with the Uno's way out (no pull-down to suggest)", () => {
    const w = issue(mk([btn("BTN1", 30)], `${at("D2")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> ${GND}`, { D2: "in" }), "W003")!;
    expect(w.message).toMatch(/Use "in_pullup" \(button to GND\), or add a 10 kΩ resistor from D2 to GND/);
    expect(w.message).not.toMatch(/in_pulldown/);
  });
  it("a pull-up with the button to 5V always reads 1", () => {
    const w = issue(mk([btn("BTN1", 30)], `${at("D2")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> ${at("5V")}`, { D2: "in_pullup" }), "W003")!;
    expect(w.message).toMatch(/always reads 1\. Wire the button to GND instead\.$/);
  });
});

describe("W005 / W006 control pins", () => {
  it("RESET to GND holds the Uno in reset", () => expect(codes(mk([], `${at("RESET")} -> ${GND}`))).toContain("W005"));
  it("anything on AREF", () => expect(codes(mk([], `${at("AREF")} -> #30j`))).toContain("W006"));
});

describe("W008 incomplete circuits", () => {
  it("an LED that isn't connected", () => expect(codes(mk([led("LED1", "30g", "31g")], ""))).toContain("W008"));
  it("a sensor without power", () => expect(codes(mk([sonar("US1", 30)], `#33j(US1.gnd) -> ${GND}\n${at("D2")} -> #31j(US1.trig)`, { D2: "out" }))).toContain("W008"));
  it("a resistor that isn't connected", () => expect(codes(mk([res("R1", "30h", "33h")], ""))).toContain("W008"));
  it("a powered module whose GND leg goes nowhere, said once", () => {
    const dht = { ref: "DHT1", type: "dht11", legs: { vcc: "30g", data: "31g", nc: "32g", gnd: "33g" } };
    const b = mk([dht, res("R1", "30h", "34h", 10000)], `${at("5V")} -> #30j(DHT1.vcc)\n${at("D2")} -> #31j(DHT1.data)\n#34j -> #31i`, { D2: "in" });
    expect(codes(b).filter((c) => c === "W008")).toEqual(["W008"]);
    expect(issue(b, "W008")!.message).toBe("DHT1 GND (leg 4) isn't connected to GND, so DHT1 won't work.");
  });
  // A shared − rail with no GND wire: the only way through is pin → LED → rail → another LED backwards → pin, which turning an LED round doesn't fix.
  for (const n of [1, 2, 4]) {
    it(`${n} LED(s) on a − rail with no GND wire: each is incomplete, none backwards`, () => {
      const pins = ["D2", "D3", "D4", "D5"].slice(0, n);
      const ls = pins.map((pin, i) => RED(i + 1, pin, 30 + i * 6));
      const b = mk(ls.flatMap((l) => l.parts), ls.map((l) => l.dsl).join("\n"), Object.fromEntries(pins.map((p) => [p, "out" as const])));
      expect(codes(b)).toEqual(Array(n).fill("W008"));
    });
  }
  it("LEDs sharing a + rail with no supply wire: incomplete, not backwards", () => {
    const parts = [led("LED1", "30g", "31g"), res("R1", "31h", "34h"), led("LED2", "40g", "41g"), res("R2", "41h", "44h")];
    const b = mk(parts, `#30j(LED1.anode) -> #RR+(5V)\n#40j(LED2.anode) -> #RR+(5V)\n${at("D2")} -> #34j\n${at("D3")} -> #44j`, { D2: "out", D3: "out" });
    expect(codes(b)).toEqual(["W008", "W008"]);
  });
});

describe("W009 an LED backwards", () => {
  it("anode toward GND", () => {
    const b = mk([res("R1", "30h", "33h"), led("LED1", "34g", "33g")], `${at("D2")} -> #30j(R1.a)\n#34j(LED1.anode) -> ${GND}`, { D2: "out" });
    expect(codes(b)).toContain("W009");
  });
  it("next to a button it is still W009, not E011", () => {
    const l = { parts: [res("R1", "30h", "33h"), led("LED1", "34g", "33g")], dsl: `${at("D2")} -> #30j(R1.a)\n#34j -> #RR-(GND)` };
    const b = mk([...l.parts, btn("BTN1", 40)], `${GND} -> #RR-(GND)\n${l.dsl}\n${at("D3")} -> #40j(BTN1.1b)\n#42j(BTN1.2b) -> #RR-(GND)`, { D2: "out", D3: "in_pullup" });
    expect(codes(b)).toEqual(["W009"]);
  });
  it("two LEDs on a − rail with the GND wire, one backwards: only that one is W009", () => {
    const l1 = RED(1, "D2", 30);
    const b = mk([...l1.parts, res("R2", "36h", "39h"), led("LED2", "40g", "39g")], `${GND} -> #RR-(GND)\n${l1.dsl}\n${at("D3")} -> #36j(R2.a)\n#40j(LED2.anode) -> #RR-(GND)`, { D2: "out", D3: "out" });
    expect(validateBuild(b).issues.map((i) => [i.code, i.parts])).toEqual([["W009", ["LED2"]]]);
  });
  it("in series after a good LED, anode toward GND: still W009", () => {
    const b = mk([res("R1", "30h", "33h"), led("LED1", "33g", "34g"), led("LED2", "35g", "34f")], `${at("D2")} -> #30j(R1.a)\n#35j(LED2.anode) -> ${GND}`, { D2: "out" });
    expect(validateBuild(b).issues.map((i) => [i.code, i.parts])).toEqual([["W008", ["LED1"]], ["W009", ["LED2"]]]);
  });
});

describe("W010 a part's supply out of range", () => {
  it("an HC-SR04 (5 V part) on 3.3V", () => {
    const b = mk([sonar("US1", 30)], `${at("3.3V")} -> #30j(US1.vcc)\n#33j(US1.gnd) -> ${GND}\n${at("D2")} -> #31j(US1.trig)\n${at("D3")} -> #32j(US1.echo)`, { D2: "out", D3: "in" });
    expect(codes(b)).toContain("W010");
  });
});

describe("W012 a module that needs a pull-up", () => {
  it("a DHT11 without its pull-up resistor", () => {
    const dht = { ref: "DHT1", type: "dht11", legs: { vcc: "30g", data: "31g", nc: "32g", gnd: "33g" } };
    const b = mk([dht], `${at("5V")} -> #30j(DHT1.vcc)\n${at("D2")} -> #31j(DHT1.data)\n#33j(DHT1.gnd) -> ${GND}`, { D2: "in" });
    expect(issue(b, "W012")!.message).toMatch(/^DHT1 DATA \(leg 2\) needs a pull-up resistor .*from DATA to VCC/);
  });
});

describe("E014 / E015 an I2C module (the SH1106 OLED, made for at most 3.3 V by its pack)", () => {
  const oled: Part = { ref: "OLED1", type: "oled-sh1106-i2c", legs: { vcc: "30g", gnd: "31g", scl: "32g", sda: "33g" } };
  const wire = (vcc: string, scl: string, sda: string, modes: Record<string, GpioMode>) => mk([oled], `${at(vcc)} -> #30j\n${GND} -> #31j\n${at(scl)} -> #32j\n${at(sda)} -> #33j`, modes);
  const i2c = { A4: "i2c0_sda", A5: "i2c0_scl" } as const;
  it("on 3.3V with SDA on A4 and SCL on A5: clean", () => expect(codes(wire("3.3V", "A5", "A4", i2c))).toEqual([]));
  it("E014: on 5V", () => expect(issue(wire("5V", "A5", "A4", i2c), "E014")!.message).toMatch(/OLED1 VCC gets ~5 V\. Power OLED1 from 3\.3V instead: it is made for at most 3\.3 V/));
  it("E015: SDA and SCL swapped", () => expect(validateBuild(wire("3.3V", "A4", "A5", i2c)).issues.map((i) => i.code)).toEqual(["E015", "E015"]));
  it("E015: on pins that can't be I2C, it names the Uno's I2C pins instead of a mode they can't take", () => {
    const msgs = validateBuild(wire("3.3V", "D2", "D3", { D2: "out", D3: "out" })).issues.filter((i) => i.code === "E015").map((i) => i.message);
    expect(msgs).toEqual(["OLED1 SCL goes to D2, which can't be an I2C SCL line. The Uno's I2C SCL pin is A5.", "OLED1 SDA goes to D3, which can't be an I2C SDA line. The Uno's I2C SDA pin is A4."]);
  });
});

describe("E018 a module in the wrong way round", () => {
  it("a DHT11 with its supply and GND legs swapped", () => {
    const dht = { ref: "DHT1", type: "dht11", legs: { vcc: "33g", data: "31g", nc: "32g", gnd: "30g" } };
    const b = mk([dht, res("R1", "33h", "31h", 10000)], `${at("5V")} -> #30j\n${at("D2")} -> #31j\n#33j -> ${GND}`, { D2: "in" });
    expect(issue(b, "E018")!.message).toMatch(/GND \(leg 4\) is connected to 5V\. DHT1 is in the wrong way round/);
  });
});

describe("pin current and resistor power (ATmega328P: 20 mA recommended, 40 mA absolute, groups 150 mA, all 200 mA)", () => {
  it("a red LED through 220 Ω (about 13.6 mA) has no issues", () => {
    const l = RED(1, "D2", 30);
    expect(codes(mk(l.parts, `${GND} -> #RR-(GND)\n${l.dsl}`, { D2: "out" }))).toEqual([]);
  });
  it("W011: 100 Ω wants about 30 mA from one pin", () => {
    const l = RED(1, "D2", 30, 100);
    expect(issue(mk(l.parts, `${GND} -> #RR-(GND)\n${l.dsl}`, { D2: "out" }), "W011")!.message).toMatch(/about 30 mA/);
  });
  it("W011: an LED lit while the pin is LOW (from 5V) counts as current into the pin", () => {
    const b = mk([res("R1", "30h", "33h", 100), led("LED1", "33g", "34g")], `${at("5V")} -> #30j(R1.a)\n#34j(LED1.cathode) -> ${at("D2")}`, { D2: "out" });
    expect(issue(b, "W011")!.message).toMatch(/take about 30 mA when LOW/);
  });
  it("a 10 kΩ resistor from an output to GND is a tiny current (no issues)", () => {
    expect(codes(mk([res("R1", "30h", "33h", 10000)], `${at("D2")} -> #30j(R1.a)\n#33j(R1.b) -> ${GND}`, { D2: "out" }))).toEqual([]);
  });
  it("E016: eleven LEDs at about 30 mA on D2-D12 pass the 150 mA of a port group and the 200 mA of all pins", () => {
    const pins = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12"];
    const ls = pins.map((p, i) => RED(i + 1, p, 4 + 5 * i, 100));
    const b = mk(ls.flatMap((l) => l.parts), [`${GND} -> #RR-(GND)`, ...ls.map((l) => l.dsl)].join("\n"), Object.fromEntries(pins.map((p) => [p, "out" as const])));
    const messages = validateBuild(b).issues.filter((i) => i.code === "E016").map((i) => i.message).join("\n");
    expect(messages).toMatch(/150 mA/);
    expect(messages).toMatch(/200 mA/);
  });
  it("ten red LEDs through 220 Ω on D2-D11 stay under every limit", () => {
    const pins = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11"];
    const ls = pins.map((p, i) => RED(i + 1, p, 4 + 5 * i));
    expect(codes(mk(ls.flatMap((l) => l.parts), [`${GND} -> #RR-(GND)`, ...ls.map((l) => l.dsl)].join("\n"), Object.fromEntries(pins.map((p) => [p, "out" as const]))))).toEqual([]);
  });
  it("E019: 47 Ω wants about 64 mA, past the chip's 40 mA absolute maximum", () => {
    const l = RED(1, "D2", 30, 47);
    expect(codes(mk(l.parts, `${GND} -> #RR-(GND)\n${l.dsl}`, { D2: "out" }))).toContain("E019");
  });
  it("E017: 22 Ω straight from 5V to GND turns about 1136 mW into heat in a 250 mW resistor", () => {
    const b = mk([res("R1", "30h", "33h", 22)], `${at("5V")} -> #30j(R1.a)\n#33j(R1.b) -> ${GND}`);
    expect(issue(b, "E017")!.message).toMatch(/R1 \(22 Ω\) would turn about 1136 mW into heat with 227 mA through it, more than the 250 mW/);
  });
  it("E017 through a pin: 10 Ω from D2 to GND", () => {
    expect(codes(mk([res("R1", "30h", "33h", 10)], `${at("D2")} -> #30j(R1.a)\n#33j(R1.b) -> ${GND}`, { D2: "out" }))).toEqual(expect.arrayContaining(["E017", "E019"]));
  });
  it("a button that closes a strong path is checked while pressed", () => {
    const b = mk([btn("BTN1", 30), res("R1", "34h", "37h", 100), led("LED1", "37g", "38g")], `${at("D2")} -> #30j(BTN1.1b)\n#32j(BTN1.2b) -> #34j(R1.a)\n#38j(LED1.cathode) -> ${GND}`, { D2: "out" });
    expect(issue(b, "W011")?.when).toBe("when BTN1 is pressed");
  });
  it("an LED in series with a button is a complete circuit (it lights while pressed)", () => {
    const b = mk([btn("BTN1", 40), res("R1", "30h", "33h"), led("LED1", "33g", "34g")], `${at("D2")} -> #40j(BTN1.1b)\n#42j(BTN1.2b) -> #30j(R1.a)\n#34j(LED1.cathode) -> ${GND}`, { D2: "out" });
    expect(codes(b)).toEqual([]);
  });
});

describe("many switches (more than 8 contacts)", () => {
  const rows = [24, 28, 32, 36, 40, 44, 48, 52, 56];
  const buttons = (n: number) => rows.slice(0, n).map((r, i) => btn(`BTN${i + 1}`, r));
  const slide: Part = { ref: "SW1", type: "slide-switch", legs: { end1: "60a", com: "61a", end2: "62a" } };

  it("a short that needs two buttons pressed, with a slide switch present", () => {
    const b = mk([...buttons(8), slide], `${at("5V")} -> #24j(BTN1.1b)\n#26j(BTN1.2b) -> #28j(BTN2.1b)\n#30j(BTN2.2b) -> ${GND}`);
    expect(issue(b, "E001")?.when).toBe("when BTN1 and BTN2 are pressed");
  });
  it("a short through the slide switch's second side and two buttons", () => {
    const b = mk([...buttons(9), slide], `${at("5V")} -> #61b(SW1.com)\n#62b(SW1.end2) -> #24j(BTN1.1b)\n#26j(BTN1.2b) -> #28j(BTN2.1b)\n#30j(BTN2.2b) -> ${GND}`);
    expect(issue(b, "E001")!.when).toMatch(/SW1 is slid toward outer leg 3/);
  });
  it("an output shorted to GND through three buttons", () => {
    const b = mk(buttons(9), `${at("D2")} -> #24j(BTN1.1b)\n#26j(BTN1.2b) -> #28j(BTN2.1b)\n#30j(BTN2.2b) -> #32j(BTN3.1b)\n#34j(BTN3.2b) -> ${GND}`, { D2: "out" });
    expect(codes(b)).toContain("E003");
  });
  it("nine buttons on their own inputs and a slide switch: no false alarms", () => {
    const pins = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10"];
    const lines = [`${GND} -> #RR-(GND)`, ...rows.map((r, i) => `${at(pins[i]!)} -> #${r}j(BTN${i + 1}.1b)\n#${r + 2}j(BTN${i + 1}.2b) -> #RR-:${r + 2}`), `${at("D11")} -> #61b(SW1.com)`, `#60b(SW1.end1) -> #RR-:60`];
    const b = mk([...buttons(9), slide], lines.join("\n"), Object.fromEntries([...pins, "D11"].map((p) => [p, "in_pullup" as const])));
    expect(codes(b)).toEqual([]);
  });
  it("a slide switch between 5V and GND isn't a short: its two sides are never closed together", () => {
    const sw: Part = { ref: "SW1", type: "slide-switch", legs: { end1: "30a", com: "31a", end2: "32a" } };
    expect(codes(mk([sw], `${at("5V")} -> #30b(SW1.end1)\n#31b(SW1.com) -> ${at("D2")}\n#32b(SW1.end2) -> ${GND}`, { D2: "in" }))).not.toContain("E001");
  });
});

describe("report shape", () => {
  it("errors come before warnings, and both are counted", () => {
    const r = validateBuild(mk([led("LED1", "30g", "31g"), res("R2", "40h", "43h")], `${at("D2")} -> #30j(LED1.anode)\n#31j(LED1.cathode) -> ${GND2}\n${GND3} -> #RR-`, { D2: "out" }));
    expect(r.errors).toBeGreaterThan(0);
    expect(r.warnings).toBeGreaterThan(0);
    const firstWarning = r.issues.findIndex((i) => i.severity === "warning");
    expect(r.issues.slice(firstWarning).every((i) => i.severity === "warning")).toBe(true);
  });
  it("refuses an unknown board", () => expect(validateBuild({ boardId: "no-such-board", parts: [], wires: [], gpioModes: {} }).ok).toBe(false));
});

// Runs last: every E/W code the checker can give on the Uno was made above.
describe("coverage", () => {
  it("the tests above make every code the checker has, except the Pico-only ones", () => {
    // E010 (GPIOs inside the Pico 2 W) and W007 (VBUS joined to VSYS) name Pico pins the Uno doesn't have.
    const picoOnly = ["E010", "W007"];
    const all = new Set([...readFileSync(new URL("../src/validate.ts", import.meta.url), "utf8").matchAll(/code: "([EW]\d{3})"/g)].map((m) => m[1]!));
    expect([...all].filter((c) => !picoOnly.includes(c) && !seen.some((i) => i.code === c))).toEqual([]);
  });

  it("every message is plain English with nothing left unfilled", () => {
    expect(seen.length).toBeGreaterThan(50);
    for (const i of seen) expect(i.message, i.code).not.toMatch(/\{\w+\}|undefined|NaN|\[object/);
  });
});
