// M22 U4: trying to slip past the Arduino C++ checker, like codecheck-bypass.test.ts does for MicroPython.
// A pin hidden behind a macro, a function pointer, arithmetic or a port register must still be reported;
// unusual but correct ways of naming a pin must stay quiet. Limits are written down, not hidden.
import { describe, expect, it } from "vitest";
import { checkArduino, checkCode } from "../src/arduinocheck";
import { checkMicroPython } from "../src/codecheck";
import { PICO_2_W } from "../src/board";
import { UNO_R3 } from "../src/board";
import { layoutProject } from "../src/layout";

/** One red LED on D2 (the engine's layout); D7 has nothing wired. */
const LED = layoutProject([{ kind: "led" }], UNO_R3).build;
const sketch = (top: string, setup: string, loop: string) => `${top}\nvoid setup() {\n${setup}\n}\n\nvoid loop() {\n${loop}\n}\n`;
const codes = (src: string) => checkArduino(src, LED, UNO_R3).issues.map((i) => i.code).sort();

describe("tricks that hide a pin are still caught", () => {
  it.each([
    ["digitalWrite behind a #define", sketch("#define W digitalWrite", "  pinMode(2, OUTPUT);\n  pinMode(7, OUTPUT);", "  W(7, HIGH);\n  digitalWrite(2, HIGH);\n  delay(100);"), "A001"],
    ["digitalWrite through a function pointer", sketch("void (*w)(uint8_t, uint8_t) = digitalWrite;", "  pinMode(2, OUTPUT);\n  pinMode(7, OUTPUT);", "  w(7, HIGH);\n  digitalWrite(2, HIGH);\n  delay(100);"), "A001"],
    ["a pin made by arithmetic (3 + 4 = D7)", sketch("", "  pinMode(2, OUTPUT);\n  pinMode(3 + 4, OUTPUT);", "  digitalWrite(3 + 4, HIGH);\n  digitalWrite(2, HIGH);\n  delay(100);"), "A001"],
    ["a pin variable changed in loop()", sketch("int p = 2;", "  pinMode(2, OUTPUT);", "  p = 7;\n  digitalWrite(p, HIGH);\n  digitalWrite(2, HIGH);\n  delay(100);"), "A010"],
    ["the port register PORTD (bit 7 = D7)", sketch("", "  pinMode(2, OUTPUT);\n  DDRD |= 0x80;", "  PORTD |= 0x80;\n  digitalWrite(2, HIGH);\n  delay(100);"), "A010"],
    ["a pin as a hex number of an unwired pin", sketch("", "  pinMode(2, OUTPUT);\n  pinMode(0x07, OUTPUT);", "  digitalWrite(0x07, HIGH);\n  digitalWrite(2, HIGH);\n  delay(100);"), "A001"],
  ])("%s", (_name, src, code) => {
    expect(codes(src)).toContain(code);
  });

  it("says what a port register does instead of guessing its pins", () => {
    const r = checkArduino(sketch("", "  pinMode(2, OUTPUT);\n  DDRD |= 0x80;", "  PORTD |= 0x80;\n  digitalWrite(2, HIGH);\n  delay(100);"), LED, UNO_R3);
    expect(r.issues.filter((i) => i.code === "A010").map((i) => i.message)).toEqual([
      "Line 4: uses the port register DDRD, which switches pins without naming them, so the checker can't tell which pins it changes. Use pinMode() and digitalWrite() with the pin's number.",
      "Line 8: uses the port register PORTD, which switches pins without naming them, so the checker can't tell which pins it changes. Use pinMode() and digitalWrite() with the pin's number.",
    ]);
  });
});

describe("unusual but correct programs stay quiet", () => {
  it.each([
    ["const byte and a ternary value", sketch("const byte LED = 2;\nbool on = false;", "  pinMode(LED, OUTPUT);", "  on = !on;\n  digitalWrite(LED, on ? HIGH : LOW);\n  delay(300);")],
    ["the pin as a hex number", sketch("", "  pinMode(0x02, OUTPUT);", "  digitalWrite(0x02, HIGH);\n  delay(300);\n  digitalWrite(0x02, LOW);\n  delay(300);")],
    ["the pin in parentheses, and #define with a comment", sketch("#define LED (2) // the LED", "  pinMode((LED), OUTPUT);", "  digitalWrite(LED, HIGH);\n  delay(300);\n  digitalWrite(LED, LOW);\n  delay(300);")],
    ["words like PORTD inside strings and comments", sketch("// PORTD |= 0x80 would be a port register", "  pinMode(2, OUTPUT);\n  Serial.begin(9600);", "  Serial.println(\"PORTD\");\n  digitalWrite(2, HIGH);\n  delay(300);")],
  ])("%s", (_name, src) => {
    expect(codes(src)).toEqual([]);
  });
});

describe("known limits (warnings, never silence)", () => {
  it("a pin passed into a helper function's parameter can't be followed: A010, a warning", () => {
    const r = checkArduino(sketch("void on(int p) { digitalWrite(p, HIGH); }", "  pinMode(2, OUTPUT);", "  on(2);\n  delay(300);"), LED, UNO_R3);
    expect(r.issues.map((i) => [i.code, i.severity])).toEqual([["A010", "warning"]]);
    expect(r.ok).toBe(true);
  });
});

describe("the board picks the checker (its code language)", () => {
  it("Arduino C++ on the Uno, MicroPython on the Pico, with the same results as calling each one", () => {
    const cpp = sketch("", "  pinMode(2, OUTPUT);", "  digitalWrite(2, HIGH);\n  delay(300);");
    expect(checkCode(cpp, LED, UNO_R3)).toEqual(checkArduino(cpp, LED, UNO_R3));
    const pico = layoutProject([{ kind: "led" }], PICO_2_W).build;
    const py = "from machine import Pin\nimport time\n\nled = Pin(16, Pin.OUT)\n\nwhile True:\n    led.toggle()\n    time.sleep(0.5)\n";
    expect(checkCode(py, pico, PICO_2_W)).toEqual(checkMicroPython(py, pico, PICO_2_W));
    expect(checkCode(py, pico, PICO_2_W).ok).toBe(true);
  });
});
