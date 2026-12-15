// M22 U10a: Build mode plans Arduino Uno R3 projects. A scripted model answers; the rules and the layout engine
// are the real ones. The AI is told about the Uno (its parts, 5 V, its "L" LED, no Wi-Fi), pins are named the
// Uno's way, what the Uno can't do ends early with the board that can, and a plan that strays is sent back.
// Its code stage (Arduino C++) is in agent-uno-code.test.ts.
import { describe, expect, it } from "vitest";
import * as z from "zod/v4";
import { UNO_R3 } from "@breadpilot/circuit-core";
import { LlmError, type ChatMessage, type LlmClient } from "../src/agent/llm";
import { agentOf } from "../src/agent/packText";
import { approvePlan, createProject, type AgentDeps } from "../src/agent/pipeline";
import { memoryStore } from "../src/agent/project";
import { analyzeIdea } from "../src/agent/requirements";
import { IntakeSchema, PlanSchema, type Intake, type Plan } from "../src/agent/schemas";

type Stage = "intake" | "plan" | "code";
/** Scripted model: each stage takes its next reply (the last one repeats); every call is kept. */
function fakeLlm(script: Partial<Record<Stage, unknown[]>>) {
  const calls: { stage: Stage; messages: ChatMessage[] }[] = [];
  const llm: LlmClient = {
    model: "fake",
    async json<T>(schema: z.ZodType<T>, messages: ChatMessage[]) {
      const which = schema as unknown;
      const stage: Stage = which === IntakeSchema ? "intake" : which === PlanSchema ? "plan" : "code";
      calls.push({ stage, messages });
      const queue = script[stage] ?? (stage === "code" ? [CODE] : []);
      const reply = queue[Math.min(calls.filter((c) => c.stage === stage).length, queue.length) - 1];
      if (reply === undefined) throw new LlmError(`no scripted reply for ${stage}`);
      return { data: schema.parse(reply), ms: 5, attempts: 1, usage: { input: 100, output: 20, reasoning: 0 } };
    },
  };
  return { llm, calls };
}

const intake = (clarity: Intake["clarity"] = "clear"): Intake => ({ clarity, title: "Uno project", goal: "Do it.", behaviors: ["It works."], missing: [], unsupportedParts: [] });
const plan = (parts: Plan["parts"]): Plan => ({ title: "Uno project", goal: "Do it.", behavior: ["It works."], parts, questions: [] });
/** A sketch every plan here can end with: the compiler is scripted, so only the Arduino checker reads it. */
const CODE = { code: "void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);\n}\n", explanation: "It blinks the board's LED." };
const deps = (llm: LlmClient): AgentDeps => ({ llm, arduino: { blocked: async () => null, compile: async () => ({ ok: true, hex: ":00000001FF\n", problems: [], ms: 1 }) }, store: memoryStore(), newId: () => "22222222-2222-4222-8222-222222222222", now: () => new Date("2026-12-14T10:00:00Z") });
const text = (m: ChatMessage[]) => m.map((x) => x.content).join("\n");

describe("Build mode plans Arduino Uno R3 projects", () => {
  it("tells the AI about the Uno, lays the plan out beside the breadboard and makes its steps", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake()], plan: [plan([{ kind: "led", purpose: "light", color: "green" }, { kind: "button", purpose: "switch" }])] });
    const p = await createProject(deps(llm), "turn on an LED while I hold a button", UNO_R3.id);
    expect(p.board).toBe(UNO_R3.id);
    for (const stage of ["intake", "plan"] as const) {
      const prompt = text(calls.find((c) => c.stage === stage)!.messages);
      expect(prompt).toContain("with an Arduino Uno R3 on a breadboard");
      expect(prompt).toContain("works at 5 V");
      expect(prompt).toMatch(/no Wi-Fi, no Bluetooth/);
      expect(prompt).not.toMatch(/Pico/);
      // Only the parts checked on the Uno's 5 V are offered.
      expect(prompt).toContain('- "led":');
      expect(prompt).toContain('- "pot":');
      expect(prompt).not.toContain('- "buzzer":');
    }
    expect(p.build!.build.boardId).toBe(UNO_R3.id);
    expect(p.build!.blocks.map((b) => [b.kind, b.gpio])).toEqual([
      ["led", "D3"], // a pin with PWM, so the code may dim it
      ["button", "D2"],
    ]);
    expect(p.build!.steps.length).toBeGreaterThan(3);
    expect(p.state).toBe("READY");
  });

  it("reads pins the Uno's way: D5, digital pin 7, a bare pin number, A2; 'a 5 mm LED' is no pin", () => {
    const pins = (idea: string) => analyzeIdea(idea, UNO_R3).pins.sort();
    expect(pins("blink an LED on D5")).toEqual(["D5"]);
    expect(pins("an LED on digital pin 7 and a button on pin 4")).toEqual(["D4", "D7"]);
    expect(pins("a knob on A2 dims the LED")).toEqual(["A2"]);
    expect(pins("a 5 mm LED and a 3 mm LED")).toEqual([]);
    expect(analyzeIdea("an LED on pin 20", UNO_R3).ambiguous[0]).toMatch(/D0-D13 .* A0-A5/);
  });

  it("keeps a pin the user asked for, on the part the plan puts on it", async () => {
    const { llm } = fakeLlm({ intake: [intake()], plan: [plan([{ kind: "led", purpose: "light", pin: "D5" }])] });
    const p = await createProject(deps(llm), "blink an LED on D5", UNO_R3.id);
    expect(p.build!.blocks.map((b) => b.gpio)).toEqual(["D5"]);
  });

  it("knows the Uno's own L LED: a plan with no parts is right for it", async () => {
    expect(analyzeIdea("blink the Uno's built-in LED", UNO_R3).onboard).toBe(true);
    expect(analyzeIdea("blink the L LED", UNO_R3).onboard).toBe(true);
    const { llm } = fakeLlm({ intake: [intake()], plan: [plan([])] });
    const p = await createProject(deps(llm), "blink the L LED every second", UNO_R3.id);
    expect(p.build!.blocks).toEqual([]);
    expect(p.plans).toHaveLength(1);
  });

  it.each([
    ["beep a buzzer when I press the button", agentOf("buzzer").names.label[0]],
    ["show the room temperature on an OLED", agentOf("oled").names.label[0]],
    ["send the button presses to my phone over Wi-Fi", "Wi-Fi or a network"],
    ["blink an LED when my phone connects over Bluetooth", "Bluetooth"],
  ])("ends '%s' early, naming what the Uno lacks and the board that has it", async (idea, lacking) => {
    const { llm, calls } = fakeLlm({ intake: [intake()], plan: [plan([])] });
    const p = await createProject(deps(llm), idea, UNO_R3.id);
    expect(p.state).toBe("HANDOFF");
    expect(p.handoffReason).toContain(lacking);
    expect(p.handoffReason).toMatch(/can't do on the Arduino Uno R3 yet.*LEDs.*buttons.*knobs.*Raspberry Pi Pico 2 W can do more/s);
    expect(calls.some((c) => c.stage === "plan")).toBe(false);
  });

  it("names the Uno's parts for a part BreadPilot doesn't know at all", async () => {
    const { llm } = fakeLlm({ intake: [intake()], plan: [plan([])] });
    const p = await createProject(deps(llm), "show a message on a 16x2 LCD", UNO_R3.id);
    expect(p.state).toBe("HANDOFF");
    expect(p.handoffReason).toMatch(/on the Arduino Uno R3 it builds with LEDs, push buttons and potentiometers \(knobs\), the parts checked at 5 V/);
    expect(p.handoffReason).not.toMatch(/Pico's own/);
  });

  it("sends back a plan with a part the Uno can't use, and builds the fixed one", async () => {
    const { llm, calls } = fakeLlm({
      intake: [intake()],
      plan: [plan([{ kind: "led", purpose: "light" }, { kind: "buzzer", purpose: "beep" }]), plan([{ kind: "led", purpose: "light" }, { kind: "button", purpose: "press" }])],
    });
    const p = await createProject(deps(llm), "something fun to press", UNO_R3.id);
    expect(p.plans).toHaveLength(2);
    expect(p.plans[1]!.autoFix).toMatch(/can't use part kind "buzzer".*"led", "button" or "pot"/);
    expect(text(calls.filter((c) => c.stage === "plan")[1]!.messages)).toContain('can\'t use part kind "buzzer"');
    expect(p.build!.blocks.map((b) => b.kind)).toEqual(["led", "button"]);
  });

  it("asks about a vague idea in the Uno's words, and plans the approved answer", async () => {
    const { llm } = fakeLlm({ intake: [intake("vague")], plan: [plan([{ kind: "led", purpose: "light" }])] });
    const d = deps(llm);
    let p = await createProject(d, "something cool", UNO_R3.id);
    expect(p.state).toBe("AWAIT_APPROVAL");
    p = await approvePlan(d, p.id);
    expect(p.build!.build.boardId).toBe(UNO_R3.id);
  });
});
