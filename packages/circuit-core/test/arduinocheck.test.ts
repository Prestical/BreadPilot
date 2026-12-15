// M22 U4: the Arduino C++ checker on general beginner programs: each rule fires on its mistake and stays quiet on correct programs (pins as numbers, names, arrays and for loops).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkArduino as check } from "../src/arduinocheck";
import { UNO_R3 } from "../src/board";
import { layoutProject, type BlockRequest } from "../src/layout";
import type { CodeIssue } from "../src/codecheck";
import type { Board, Build } from "../src/types";

/** Every issue these tests make, so the last tests can check every code was made and every message is whole. */
const seen: CodeIssue[] = [];
const checkArduino = (src: string, build: Build, board: Board) => {
  const report = check(src, build, board);
  seen.push(...report.issues);
  return report;
};

const leds = (n: number): BlockRequest[] => Array.from({ length: n }, () => ({ kind: "led", props: { color: "red" } }));
const built = (reqs: BlockRequest[]) => layoutProject(reqs, UNO_R3).build;
const EMPTY: Build = { boardId: "arduino-uno-r3", parts: [], wires: [], gpioModes: {} };
/** LED on D2, button on D3 (pull-up), knob on A0, as the layout engine makes it. */
const MIXED = built([{ kind: "led", props: { color: "red" } }, { kind: "button" }, { kind: "pot" }]);
const sketch = (setup: string, loop: string, top = "") => `${top}\nvoid setup() {\n${setup}\n}\n\nvoid loop() {\n${loop}\n}\n`;
const codes = (src: string, build: Build) => checkArduino(src, build, UNO_R3).issues.map((i) => i.code);
const fixture = (name: string) => readFileSync(new URL(`./fixtures/arduino/${name}`, import.meta.url), "utf8");

/** General beginner programs (written for these tests): n LEDs on D2 upward, switched in different styles. */
const PROGRAMS: [string, number, string][] = [
  ["two LEDs taking turns, pins as numbers", 2, sketch("  pinMode(2, OUTPUT);\n  pinMode(3, OUTPUT);", "  digitalWrite(2, HIGH);\n  digitalWrite(3, LOW);\n  delay(500);\n  digitalWrite(2, LOW);\n  digitalWrite(3, HIGH);\n  delay(500);")],
  ["two LEDs blinking together, pins as #define names", 2, sketch("  pinMode(LEFT, OUTPUT);\n  pinMode(RIGHT, OUTPUT);", "  digitalWrite(LEFT, HIGH);\n  digitalWrite(RIGHT, HIGH);\n  delay(250);\n  digitalWrite(LEFT, LOW);\n  digitalWrite(RIGHT, LOW);\n  delay(250);", "#define LEFT 2\n#define RIGHT 3")],
  ["three LEDs in a row with their own delays, pins as const int", 3, sketch("  pinMode(first, OUTPUT);\n  pinMode(second, OUTPUT);\n  pinMode(third, OUTPUT);", "  digitalWrite(first, HIGH);\n  delay(3000);\n  digitalWrite(first, LOW);\n  digitalWrite(second, HIGH);\n  delay(1000);\n  digitalWrite(second, LOW);\n  digitalWrite(third, HIGH);\n  delay(3000);\n  digitalWrite(third, LOW);", "const int first = 2;\nconst int second = 3;\nconst int third = 4;")],
  ["ten LEDs lit one after the other by a for loop", 10, sketch("  for (int pin = 2; pin <= 11; pin++) pinMode(pin, OUTPUT);", "  for (int pin = 2; pin <= 11; pin++) {\n    digitalWrite(pin, HIGH);\n    delay(80);\n    digitalWrite(pin, LOW);\n  }")],
];

describe("correct programs give no issues", () => {
  it.each(PROGRAMS)("%s, on %i engine-made LEDs", (_name, n, src) => {
    expect(checkArduino(src, built(leds(n)), UNO_R3).issues).toEqual([]);
  });

  it("a button, a knob and an LED read and switched with names, A0 and Serial", () => {
    const src = sketch("  pinMode(LED, OUTPUT);\n  pinMode(BUTTON, INPUT_PULLUP);\n  Serial.begin(9600);", "  int level = analogRead(A0);\n  Serial.println(level);\n  if (digitalRead(BUTTON) == LOW) {\n    digitalWrite(LED, HIGH);\n  } else {\n    digitalWrite(LED, LOW);\n  }\n  delay(100);", "const int LED = 2;\nconst int BUTTON = 3;");
    expect(checkArduino(src, MIXED, UNO_R3).issues).toEqual([]);
  });

  it("pins from an array indexed in a for loop, and the board's own LED with nothing wired", () => {
    const src = sketch("  for (int i = 0; i < 3; i++) pinMode(leds[i], OUTPUT);", "  for (int i = 0; i < 3; i++) {\n    digitalWrite(leds[i], HIGH);\n    delay(200);\n    digitalWrite(leds[i], LOW);\n  }", "int leds[] = {2, 3, 4};");
    expect(codes(src, built(leds(3)))).toEqual([]);
    expect(codes(sketch("  pinMode(LED_BUILTIN, OUTPUT);", "  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);"), EMPTY)).toEqual([]);
  });
});

describe("for loops that step by more than one or use a global", () => {
  it("+= 2 and -= 3 steps give the pins the loop reaches, so an unwired one is found", () => {
    const build = built(leds(7));
    expect(codes(sketch("  for (int p = 2; p <= 8; p += 2) pinMode(p, OUTPUT);\n  for (int p = 8; p >= 2; p -= 3) pinMode(p, OUTPUT);", "  for (int p = 2; p <= 8; p += 2) {\n    digitalWrite(p, HIGH);\n    delay(100);\n  }\n  for (int p = 8; p >= 2; p = p - 3) {\n    digitalWrite(p, LOW);\n    delay(100);\n  }"), build).sort()).toEqual(["A016", "A016"]);
    expect(codes(sketch("  for (int p = 2; p <= 10; p += 4) pinMode(p, OUTPUT);", "  for (int p = 2; p <= 10; p += 4) digitalWrite(p, HIGH);"), built(leds(3)))).toContain("A001");
  });

  it("a for loop on a global changes it: after the loop its value is unknown (A010), not the value it was declared with", () => {
    const src = sketch("  for (int p = 2; p <= 5; p++) pinMode(p, OUTPUT);", "  for (pin = 2; pin <= 4; pin++) {\n    digitalWrite(pin, HIGH);\n    delay(200);\n  }\n  digitalWrite(pin, HIGH);\n  delay(200);", "int pin = 0;");
    expect(codes(src, built(leds(4)))).toEqual(["A010"]);
  });
});

describe("each rule on its mistake", () => {
  it("A001: a pin with nothing wired, reported once with its other lines", () => {
    const r = checkArduino(sketch("  pinMode(2, OUTPUT);\n  pinMode(3, OUTPUT);\n  pinMode(7, OUTPUT);", "  digitalWrite(7, HIGH);\n  delay(100);\n  digitalWrite(2, HIGH);\n  digitalWrite(3, HIGH);"), built(leds(2)), UNO_R3);
    expect(r.issues.map((i) => [i.code, i.line])).toEqual([["A001", 5]]);
    expect(r.issues[0]!.message).toMatch(/nothing is wired to D7.*Wired pins: D2 \(an output, R1 and LED1\), D3 .*\(Also on line 9\.\)/);
    expect(r.ok).toBe(false);
  });

  it("A002: a pin number the Uno doesn't have", () => {
    expect(codes(sketch("  pinMode(20, OUTPUT);", "  delay(100);"), EMPTY)).toEqual(["A002"]);
  });

  it("A003: analogRead on a pin that isn't analog is an error; analogRead(0) works but is pointed out", () => {
    expect(codes(sketch("", "  analogRead(7);\n  delay(100);"), MIXED).sort()).toEqual(["A003", "A016", "A016", "A016"]);
    const r = checkArduino(sketch("  pinMode(2, OUTPUT);\n  pinMode(3, INPUT_PULLUP);", "  digitalWrite(2, digitalRead(3));\n  analogRead(0);\n  delay(100);"), MIXED, UNO_R3);
    expect(r.issues.map((i) => [i.code, i.severity])).toEqual([["A003", "warning"]]);
    expect(r.issues[0]!.message).toMatch(/analogRead\(0\) reads A0/);
  });

  it("A004: digitalWrite without pinMode(…, OUTPUT)", () => {
    expect(codes(sketch("", "  digitalWrite(2, HIGH);\n  delay(100);"), built(leds(1)))).toEqual(["A004"]);
  });

  it("A005: driving a button's or a knob's pin as an output", () => {
    const r = checkArduino(sketch("  pinMode(2, OUTPUT);\n  pinMode(3, OUTPUT);", "  digitalWrite(2, HIGH);\n  digitalWrite(A0, HIGH);\n  delay(100);"), MIXED, UNO_R3);
    expect(r.issues.map((i) => [i.code, i.line])).toEqual([["A005", 4], ["A005", 9]]);
    expect(r.issues[0]!.message).toMatch(/D3 is wired as an input with pull-up \(BTN1\).*shorted to GND.*pinMode\(3, INPUT_PULLUP\)/);
  });

  it("A006: reading back an LED that analogWrite dims; a plain output's own level may be read", () => {
    expect(codes(sketch("  pinMode(2, OUTPUT);", "  digitalWrite(2, !digitalRead(2));\n  delay(100);"), built(leds(1)))).toEqual([]);
    const r = checkArduino(sketch("  pinMode(3, OUTPUT);\n  pinMode(2, OUTPUT);", "  digitalWrite(3, !digitalRead(3));\n  analogWrite(3, 90);\n  digitalWrite(2, LOW);\n  delay(100);"), built(leds(2)), UNO_R3);
    expect(r.issues.map((i) => [i.code, i.severity])).toEqual([["A006", "error"]]);
    expect(r.issues[0]!.message).toMatch(/D3.*dims that pin.*bool ledOn/);
  });

  it("A018: Serial used without Serial.begin", () => {
    const r = checkArduino(sketch("", '  Serial.println("hi");\n  delay(100);'), EMPTY, UNO_R3);
    expect(r.issues.map((i) => [i.code, i.severity])).toEqual([["A018", "error"]]);
    expect(codes(sketch("  Serial.begin(9600);", '  Serial.println("hi");\n  delay(100);'), EMPTY)).toEqual([]);
  });

  it("A007: an LED's pin set as an input", () => {
    expect(codes(sketch("  pinMode(2, INPUT_PULLUP);", "  digitalWrite(2, HIGH);\n  delay(100);"), built(leds(1)))).toEqual(["A007"]);
  });

  it("A008: analogWrite on a pin without PWM warns; on a PWM pin it doesn't", () => {
    expect(codes(sketch("", "  analogWrite(2, 128);\n  delay(100);"), built(leds(1)))).toEqual(["A008"]);
    expect(codes(sketch("", "  analogWrite(2, 0);\n  analogWrite(3, 128);\n  delay(100);"), built(leds(2)))).toEqual(["A008"]);
  });

  it("A009: a button set as INPUT without its pull-up", () => {
    expect(codes(sketch("  Serial.begin(9600);\n  pinMode(2, OUTPUT);\n  pinMode(3, INPUT);", "  digitalWrite(2, digitalRead(3));\n  Serial.println(analogRead(A0));"), MIXED)).toEqual(["A009"]);
  });

  it("A010: a pin the checker can't work out", () => {
    const src = sketch("  pinMode(2, OUTPUT);", "  flash(2);", "void flash(int p) {\n  digitalWrite(p, HIGH);\n  delay(100);\n  digitalWrite(p, LOW);\n}");
    expect(codes(src, built(leds(1)))).toEqual(["A010", "A010"]);
  });

  it("A011: a knob read with digitalRead", () => {
    expect(codes(sketch("  pinMode(2, OUTPUT);\n  pinMode(3, INPUT_PULLUP);", "  digitalWrite(2, digitalRead(A0) && digitalRead(3));"), MIXED)).toEqual(["A011"]);
  });

  it("A012: no loop()", () => {
    expect(codes("void setup() {\n  pinMode(2, OUTPUT);\n  digitalWrite(2, HIGH);\n}\n", built(leds(1)))).toEqual(["A012"]);
  });

  it("A013: wrong capitals, with the corrected line", () => {
    const r = checkArduino(sketch("  pinMode(2, OUTPUT);", "  digitalwrite(2, high);\n  delay(100);"), built(leds(1)), UNO_R3);
    expect(r.issues.map((i) => i.code)).toEqual(["A013", "A013"]);
    expect(r.issues[0]!.fix).toEqual({ line: 7, write: "  digitalWrite(2, high);" });
    expect(r.issues[1]!.fix).toEqual({ line: 7, write: "  digitalwrite(2, HIGH);" });
  });

  it("A014: a missing ; at the end of a line, but not on calls split over lines or bodies without braces", () => {
    const r = checkArduino(sketch("  pinMode(2, OUTPUT)", "  digitalWrite(2, HIGH);\n  delay(100)\n  digitalWrite(2, LOW);\n  delay(100);"), built(leds(1)), UNO_R3);
    expect(r.issues.map((i) => [i.code, i.line])).toEqual([["A014", 3], ["A014", 8]]);
    expect(r.issues[0]!.fix).toEqual({ line: 3, write: "  pinMode(2, OUTPUT);" });
    expect(codes(fixture("tricky-text.ino"), EMPTY).filter((c) => c === "A014")).toEqual([]);
    expect(codes(sketch("  pinMode(2,\n          OUTPUT);", "  if (millis() > 1000)\n    digitalWrite(2, HIGH);\n  else\n    digitalWrite(2, LOW);"), built(leds(1)))).toEqual([]);
  });

  it("A015: Serial while D0 or D1 is wired", () => {
    const build: Build = { ...EMPTY, gpioModes: { D0: "out" } };
    expect(codes(sketch("  pinMode(0, OUTPUT);\n  Serial.begin(9600);", "  digitalWrite(0, HIGH);\n  Serial.println(1);"), build)).toEqual(["A015"]);
  });

  it("A016: a wired part the program never uses", () => {
    const r = checkArduino(sketch("  pinMode(2, OUTPUT);\n  pinMode(3, OUTPUT);", "  digitalWrite(2, HIGH);\n  digitalWrite(3, LOW);\n  delay(100);"), built(leds(3)), UNO_R3);
    expect(r.issues.map((i) => [i.code, i.severity, i.message])).toEqual([["A016", "warning", "D4 is wired to R3 and LED3 as an output, but the program never uses D4, so R3 and LED3 do nothing."]]);
  });

  it("A017: delay(1) where a second was meant", () => {
    expect(codes(sketch("  pinMode(2, OUTPUT);", "  digitalWrite(2, HIGH);\n  delay(1);\n  digitalWrite(2, LOW);\n  delay(1000);"), built(leds(1)))).toEqual(["A017"]);
  });
});

describe("messages", () => {
  it("speak of the Uno's pins, never the Pico's", () => {
    const src = sketch("  pinMode(20, OUTPUT);\n  pinMode(3, OUTPUT);\n  pinMode(2, INPUT)", "  analogWrite(2, 1);\n  digitalwrite(7, HIGH);\n  analogRead(9);\n  delay(2);", "");
    const all = checkArduino(src, MIXED, UNO_R3).issues.map((i) => i.message).join("\n");
    expect(all).not.toMatch(/Pico|GP\d|3\.3 ?V|machine|Pin\(/);
    expect(all).toMatch(/Uno/);
  });
});

// Runs last: every A-code the checker can give was made above, and each message is whole English.
describe("coverage", () => {
  it("each message is filled in, and its body is the message without \"Line N\"", () => {
    expect(seen.length).toBeGreaterThan(40);
    for (const i of seen) {
      expect(i.message, i.code).not.toMatch(/\{\w+\}|\bcode\.[a-zA-Z]|undefined|\[object/);
      expect(i.body, i.message).toBe(i.message.replace(/^Line \d+:? /, ""));
    }
  });

  it("the tests above make every code the checker has", () => {
    const all = new Set([...readFileSync(new URL("../src/arduinocheck.ts", import.meta.url), "utf8").matchAll(/(?:err|warn)\("(A\d{3})"/g)].map((m) => m[1]));
    expect([...all].filter((c) => !seen.some((i) => i.code === c))).toEqual([]);
  });
});
