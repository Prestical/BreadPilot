// M22 U10b: Build mode writes Arduino C++ for the Uno. A scripted model writes the sketches; the Arduino
// checker, the pin choice, the repairs and (where the toolchain is installed) the compiler and the emulated
// ATmega328P are the real ones.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as z from "zod/v4";
import { compile, findToolchain, type CompileResult } from "@breadpilot/arduino";
import { UNO_R3 } from "@breadpilot/circuit-core";
import { arduinoTools } from "../src/arduino";
import { unoBehaviourCheck } from "../src/agent/behaviour";
import { LlmError, type ChatMessage, type LlmClient } from "../src/agent/llm";
import { createProject, retryProject, type AgentDeps } from "../src/agent/pipeline";
import { memoryStore } from "../src/agent/project";
import { IntakeSchema, PlanSchema, type Intake, type Plan } from "../src/agent/schemas";
import { dimmableLeds, forbiddenInSketch, type ArduinoTools } from "../src/agent/sketch";

/** Scripted model: one intake, one plan, and the code answers in order (the last one repeats). */
function fakeLlm(parts: Plan["parts"], code: unknown[]) {
  const codeCalls: ChatMessage[][] = [];
  const llm: LlmClient = {
    model: "fake",
    async json<T>(schema: z.ZodType<T>, messages: ChatMessage[]) {
      const which = schema as unknown;
      const intake: Intake = { clarity: "clear", title: "Uno project", goal: "Do it.", behaviors: ["It works."], missing: [], unsupportedParts: [] };
      const plan: Plan = { title: "Uno project", goal: "Do it.", behavior: ["It works."], parts, questions: [] };
      let reply: unknown = which === IntakeSchema ? intake : plan;
      if (which !== IntakeSchema && which !== PlanSchema) {
        codeCalls.push(messages);
        reply = code[Math.min(codeCalls.length, code.length) - 1];
        if (reply === undefined) throw new LlmError("no scripted code");
      }
      return { data: schema.parse(reply), ms: 5, attempts: 1, usage: { input: 100, output: 20, reasoning: 0 } };
    },
  };
  return { llm, codeCalls };
}
const OK: CompileResult = { ok: true, hex: ":00000001FF\n", problems: [], ms: 1 };
const FINE = { findings: [], notes: [], seconds: 20, ended: "time limit" };
const tools = (t: Partial<ArduinoTools> = {}): ArduinoTools => ({ blocked: async () => null, compile: async () => OK, ...t });
const deps = (llm: LlmClient, arduino?: ArduinoTools): AgentDeps => ({ llm, store: memoryStore(), ...(arduino ? { arduino } : {}) });
const text = (m: ChatMessage[]) => m.map((x) => x.content).join("\n");

const LED_BUTTON: Plan["parts"] = [{ kind: "led", purpose: "light", color: "green" }, { kind: "button", purpose: "switch" }];
const IDEA = "turn on an LED while I hold a button";
/** The LED is on D3 and the button on D2 (dimmableLeds). */
const sketch = (body: string, setup = "  pinMode(LED_PIN, OUTPUT);\n  pinMode(BUTTON_PIN, INPUT_PULLUP);\n") => `const int LED_PIN = 3;\nconst int BUTTON_PIN = 2;\n\nvoid setup() {\n${setup}}\n\nvoid loop() {\n${body}}\n`;
const HOLD = sketch("  if (digitalRead(BUTTON_PIN) == LOW) {\n    digitalWrite(LED_PIN, HIGH);\n  } else {\n    digitalWrite(LED_PIN, LOW);\n  }\n");
const good = { code: HOLD, explanation: "The LED is on while you hold the button." };

describe("Build mode writes an Arduino sketch for the Uno", () => {
  it("asks for C++ with the Uno's pins, checks, compiles and simulates it, and keeps the program with its sketch", async () => {
    const { llm, codeCalls } = fakeLlm(LED_BUTTON, [good]);
    const ran: string[] = [];
    const p = await createProject(deps(llm, tools({ behaviour: async (hex) => (ran.push(hex), FINE) })), IDEA, UNO_R3.id);
    expect([p.state, p.failure, p.handoffReason]).toEqual(["READY", undefined, undefined]);
    const prompt = text(codeCalls[0]!);
    expect(prompt).toContain("You write Arduino C++ (a sketch) for an Arduino Uno R3");
    expect(prompt).toContain("green LED LED1 on pin 3: pinMode(3, OUTPUT)");
    expect(prompt).toContain("Pin 3 has PWM: analogWrite(3, 0..255)");
    expect(prompt).toContain("push button BTN1 on pin 2: pinMode(2, INPUT_PULLUP); digitalRead(2) is LOW while pressed");
    expect(prompt).toContain("LED_BUILTIN");
    expect(prompt).toContain('when: "BTN1 pressed"');
    expect(prompt).not.toMatch(/MicroPython|Pico|import time|GP\d|\{\w+\}/);
    expect(p.build!.program).toEqual({ hex: OK.hex, sourceSha256: createHash("sha256").update(HOLD).digest("hex") });
    expect(p.build!.codeCheck!.ok).toBe(true);
    expect(ran).toEqual([OK.hex]);
  });

  it("sends back what the Arduino checker finds, before compiling", async () => {
    const { llm, codeCalls } = fakeLlm(LED_BUTTON, [{ ...good, code: HOLD.replace("LED_PIN = 3", "LED_PIN = 7") }, good]);
    const compiled: string[] = [];
    const p = await createProject(deps(llm, tools({ compile: async (c) => (compiled.push(c), OK) })), IDEA, UNO_R3.id);
    expect(p.state).toBe("READY");
    expect(p.build!.codeAttempts).toBe(2);
    expect(text(codeCalls[1]!)).toMatch(/uses D7, but nothing is wired to D7/);
    expect(compiled).toEqual([HOLD]);
  });

  it("sends back a compiler error in plain words with the sketch's own line", async () => {
    const bad = HOLD.replace("digitalWrite(LED_PIN, LOW)", "digitalWrite(LED_PNI, LOW)");
    const { llm, codeCalls } = fakeLlm(LED_BUTTON, [{ ...good, code: bad }, good]);
    const error: CompileResult = { ok: false, ms: 1, problems: [{ severity: "error", key: "notDeclared", vars: { name: "LED_PNI" }, line: 13, message: "'LED_PNI' was not declared in this scope" }] };
    const p = await createProject(deps(llm, tools({ compile: async (c) => (c.includes("LED_PNI") ? error : OK) })), IDEA, UNO_R3.id);
    expect(p.state).toBe("READY");
    const fix = codeCalls[1]!.at(-1)!.content;
    expect(fix).toContain('"LED_PNI" isn\'t known here');
    expect(p.build!.codeHistory!.map((h) => h.ok)).toEqual([false, true]);
    expect(p.build!.program!.sourceSha256).toBe(createHash("sha256").update(HOLD).digest("hex"));
  });

  it("gives up after the last try with the code marked as not working, never READY", async () => {
    const { llm } = fakeLlm(LED_BUTTON, [good]);
    const error: CompileResult = { ok: false, ms: 1, problems: [{ severity: "error", key: "other", vars: {}, message: "something odd" }] };
    const p = await createProject(deps(llm, tools({ compile: async () => error })), IDEA, UNO_R3.id);
    expect(p.state).toBe("HANDOFF");
    expect(p.handoffReason).toMatch(/matches the wiring and compiles after 4 tries/);
    expect(p.build!.program).toBeUndefined();
    expect(p.build!.codeCheck!.ok).toBe(false);
    expect(p.build!.codeCheck!.issues[0]!.message).toBe("The compiler says: something odd");
  });

  it("repairs a claim the simulated Uno doesn't show, and a run that ends in an error", async () => {
    for (const code of ["S006", "S001"]) {
      const { llm, codeCalls } = fakeLlm(LED_BUTTON, [good]);
      let runs = 0;
      const finding = { code, severity: "error" as const, message: `${code} found something` };
      const p = await createProject(deps(llm, tools({ behaviour: async () => (++runs === 1 ? { ...FINE, findings: [finding] } : FINE) })), IDEA, UNO_R3.id);
      expect(p.state).toBe("READY");
      expect(codeCalls).toHaveLength(2);
      expect(codeCalls[1]!.at(-1)!.content).toContain(finding.message);
    }
  });

  it("sends an unread button or a dark LED back once, then keeps the program with the warning (U10e)", async () => {
    for (const code of ["S003", "S004"]) {
      const { llm, codeCalls } = fakeLlm(LED_BUTTON, [good]);
      const finding = { code, severity: "warning" as const, message: `${code} found something` };
      const p = await createProject(deps(llm, tools({ behaviour: async () => ({ ...FINE, findings: [finding] }) })), IDEA, UNO_R3.id);
      expect(p.state).toBe("READY");
      expect(codeCalls).toHaveLength(2);
      expect(codeCalls[1]!.at(-1)!.content).toContain(finding.message);
      expect(p.build!.behaviour!.findings).toEqual([finding]);
    }
  });

  it("keeps the sketch that ran when the fixes for a false claim break it (U10e)", async () => {
    const broken = { ...good, code: HOLD.replace("LED_PIN, LOW", "LED- PIN, LOW") };
    const { llm, codeCalls } = fakeLlm(LED_BUTTON, [good, broken]);
    const error: CompileResult = { ok: false, ms: 1, problems: [{ severity: "error", key: "notDeclared", vars: { name: "LED" }, line: 13, message: "'LED' was not declared in this scope" }] };
    const claim = { code: "S006", severity: "error" as const, message: "a claim that didn't hold" };
    const p = await createProject(deps(llm, tools({ compile: async (c) => (c.includes("LED- PIN") ? error : OK), behaviour: async () => ({ ...FINE, findings: [claim] }) })), IDEA, UNO_R3.id);
    expect(codeCalls).toHaveLength(4);
    expect([p.state, p.handoffReason, p.build!.code, p.build!.codeAttempts, p.build!.codeCheck!.ok]).toEqual(["READY", undefined, HOLD, 1, true]);
    expect(p.build!.program).toEqual({ hex: OK.hex, sourceSha256: createHash("sha256").update(HOLD).digest("hex") });
    expect(p.build!.behaviour).toMatchObject({ ok: true, findings: [{ code: "S006", severity: "warning" }] });
    expect(p.build!.codeHistory).toHaveLength(4);
  });

  it("still hands off when the only program that compiled crashed", async () => {
    const { llm } = fakeLlm(LED_BUTTON, [good]);
    const crash = { code: "S001", severity: "error" as const, message: "stops" };
    const p = await createProject(deps(llm, tools({ behaviour: async () => ({ ...FINE, findings: [crash] }) })), IDEA, UNO_R3.id);
    expect(p.state).toBe("HANDOFF");
  });

  it("puts the LED on the pin the idea names when the plan forgot it (U10e)", async () => {
    const { llm } = fakeLlm([{ kind: "led", purpose: "light", color: "red" }], [{ ...good, code: "void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(9, HIGH);\n  delay(500);\n  digitalWrite(9, LOW);\n  delay(500);\n}\n" }]);
    const p = await createProject(deps(llm, tools()), "Blink an LED on pin 9", UNO_R3.id);
    expect([p.state, p.build!.blocks.map((b) => b.gpio)]).toEqual(["READY", ["D9"]]);
  });

  it("never compiles a sketch with #include, assembly or joined lines, however it's written", async () => {
    const bad = ["#include <Servo.h>", '#include "/etc/passwd"', "  #  include <x>", "/* a */ #include <x>", "*/ #include <x>", "%:include <x>", "#/**/include <x>", "#\\", "#import <x>", "#pragma GCC x", 'asm(".incbin \\"x\\"");', "__asm__ volatile(\"nop\");", "#define J(a,b) a##b", "int a = 1; \\"];
    for (const l of bad) expect(forbiddenInSketch(`int x;\n${l}\n`).map((i) => i.line), l).toEqual([2]);
    for (const l of ["#include <Arduino.h>", "#define LED 3", "#ifdef LED", "int n = 5; // pin #3", 'Serial.println("# of presses");']) expect(forbiddenInSketch(l), l).toEqual([]);

    const { llm } = fakeLlm(LED_BUTTON, [{ ...good, code: `#include "/etc/passwd"\n${HOLD}` }, good]);
    const compiled: string[] = [];
    const p = await createProject(deps(llm, tools({ compile: async (c) => (compiled.push(c), OK) })), IDEA, UNO_R3.id);
    expect(p.state).toBe("READY");
    expect(compiled).toEqual([HOLD]);
  });

  it("starts nothing without a working compiler, and says why", async () => {
    const { llm, codeCalls } = fakeLlm(LED_BUTTON, [good]);
    await expect(createProject(deps(llm), IDEA, UNO_R3.id)).rejects.toMatchObject({ status: 503, message: "The Arduino compiler isn't installed with this copy of BreadPilot." });
    await expect(createProject(deps(llm, tools({ blocked: async () => "this Mac needs Rosetta 2" })), IDEA, UNO_R3.id)).rejects.toMatchObject({ status: 503, message: "this Mac needs Rosetta 2" });
    expect(codeCalls).toHaveLength(0);
    // The compiler goes missing between the plan and the code: the project waits and can be continued.
    let checks = 0;
    const d = deps(llm, tools({ blocked: async () => (++checks === 2 ? "no compiler right now" : null) }));
    const p = await createProject(d, IDEA, UNO_R3.id);
    expect([p.state, p.failure]).toEqual(["FAILED", "no compiler right now"]);
    expect((await retryProject(d, p.id)).state).toBe("READY");
    // The Pico needs none of it.
    expect((await createProject(deps(llm), "blink an LED").catch((e: Error) => e)) instanceof Error).toBe(false);
  });
});

describe("LEDs go on the Uno's pins that can dim", () => {
  const pwm = UNO_R3.pins.filter((p) => p.functions?.includes("PWM")).map((p) => p.name);
  it("takes PWM pins in order, keeps asked-for pins, and leaves the rest to the layout", () => {
    const pins = (r: Parameters<typeof dimmableLeds>[0]) => dimmableLeds(r, UNO_R3).map((x) => x.pin);
    expect(pins([{ kind: "led" }, { kind: "button" }, { kind: "led" }])).toEqual(["D3", undefined, "D5"]);
    expect(pins([{ kind: "led" }, { kind: "button", pin: "D3" }, { kind: "led", pin: "D2" }])).toEqual(["D5", "D3", "D2"]);
    const eight = pins(Array.from({ length: 8 }, () => ({ kind: "led" as const })));
    expect(eight.slice(0, 6).sort()).toEqual([...pwm].sort());
    expect(eight.slice(6)).toEqual([undefined, undefined]);
  });

  it("lays out every mix of up to six LEDs, buttons and knobs with them, and the knob project says the LED can dim", async () => {
    const { llm, codeCalls } = fakeLlm([{ kind: "led", purpose: "light" }, { kind: "pot", purpose: "dims it" }], [{ code: "void setup() {\n  pinMode(3, OUTPUT);\n}\n\nvoid loop() {\n  analogWrite(3, map(analogRead(A0), 0, 1023, 0, 255));\n  delay(10);\n}\n", explanation: "x" }]);
    const p = await createProject(deps(llm, tools()), "a knob dims an LED", UNO_R3.id);
    expect(p.state).toBe("READY");
    expect(p.build!.blocks.map((b) => b.gpio)).toEqual(["D3", "A0"]);
    expect(text(codeCalls[0]!)).toContain("analogRead(A0) gives 0..1023");
    const { layoutProject } = await import("@breadpilot/circuit-core");
    for (let led = 1; led <= 4; led++) for (let button = 0; button <= 2; button++) for (let pot = 0; pot <= 1; pot++) {
      const r = [...Array(led).fill({ kind: "led" }), ...Array(button).fill({ kind: "button" }), ...Array(pot).fill({ kind: "pot" })];
      const l = layoutProject(dimmableLeds(r, UNO_R3), UNO_R3);
      expect(l.blocks.filter((b) => b.kind === "led").every((b) => pwm.includes(b.gpio))).toBe(true);
    }
  });
});

const tc = findToolchain();
describe.skipIf(!tc)(`with the real compiler and the emulated Uno${tc ? "" : " (skipped: no toolchain, npm run arduino:fetch)"}`, () => {
  it("repairs a compile error and a false claim, and ends with a .hex that rebuilds byte for byte", async () => {
    const claim = (then: string) => [{ when: "BTN1 pressed", then }];
    const { llm, codeCalls } = fakeLlm(LED_BUTTON, [
      { ...good, code: HOLD.replace("digitalWrite(LED_PIN, LOW)", "digitalWrite(LED_PNI, LOW)"), claims: claim("LED1 on") },
      { ...good, claims: claim("LED1 off") },
      { ...good, claims: claim("LED1 on") },
    ]);
    const p = await createProject(deps(llm, { ...arduinoTools(), behaviour: unoBehaviourCheck }), IDEA, UNO_R3.id);
    expect([p.state, p.failure, p.handoffReason]).toEqual(["READY", undefined, undefined]);
    expect(codeCalls).toHaveLength(3);
    expect(codeCalls[1]!.at(-1)!.content).toMatch(/Line 13: "LED_PNI" isn't known here.*\n\s+Your line 13:/);
    expect(codeCalls[2]!.at(-1)!.content).toMatch(/LED1 off/);
    expect(p.build!.behaviour).toMatchObject({ ok: true, claims: [{ when: "BTN1 pressed", then: "LED1 on", held: true }] });
    expect((await compile(p.build!.code!)).hex).toBe(p.build!.program!.hex);
  }, 120_000);

  it("dims the LED with the knob on the emulated chip", async () => {
    const code = "void setup() {\n  pinMode(3, OUTPUT);\n}\n\nvoid loop() {\n  analogWrite(3, map(analogRead(A0), 0, 1023, 0, 255));\n  delay(10);\n}\n";
    const { llm } = fakeLlm([{ kind: "led", purpose: "light" }, { kind: "pot", purpose: "dims it" }], [{ code, explanation: "x", claims: [{ when: "POT1 turned up", then: "LED1 brighter" }] }]);
    const p = await createProject(deps(llm, { ...arduinoTools(), behaviour: unoBehaviourCheck }), "a knob dims an LED", UNO_R3.id);
    expect(p.state).toBe("READY");
    expect(p.build!.behaviour!.claims).toEqual([{ when: "POT1 turned up", then: "LED1 brighter", held: true }]);
  }, 120_000);
});
