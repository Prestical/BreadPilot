import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import * as z from "zod/v4";
import { buildApp } from "../src/app";
import { handoffMarkdown } from "../src/agent/handoff";
import { createLlm, dropNulls, LlmError, REASONING_HEADROOM, strictSchema, type ChatMessage, type LlmClient } from "../src/agent/llm";
import { behaviourCheck } from "../src/agent/behaviour";
import { claimWords } from "@breadpilot/sim";
import { layoutProject } from "@breadpilot/circuit-core";
import { approvePlan, cancelChange, createProject, restoreProjectVersion, retryProject, reviseProject, setPower, stopProject, STOPPED_MESSAGE, type AgentDeps } from "../src/agent/pipeline";
import { addVersion } from "../src/agent/versions";
import { changeTable, keptParts, runChangeCase } from "../src/agent/change-eval";
import { memoryStore } from "../src/agent/project";
import { codeSchemaFor, CodeSchema, IntakeSchema, PlanSchema, type Intake, type Plan } from "../src/agent/schemas";

type Stage = "intake" | "plan" | "code";
type Reply = unknown | ((messages: ChatMessage[]) => unknown);

/** Scripted LLM: each stage pops its next reply (the last one repeats). Errors are thrown. */
function fakeLlm(script: Partial<Record<Stage, Reply[]>>) {
  const calls: { stage: Stage; messages: ChatMessage[] }[] = [];
  const stageOf = (schema: unknown): Stage =>
    schema === IntakeSchema ? "intake" : schema === PlanSchema ? "plan" : schema === CodeSchema || "code" in ((schema as { shape?: object }).shape ?? {}) ? "code" : (() => { throw new Error("unknown schema"); })();
  const llm: LlmClient = {
    model: "fake",
    async json<T>(schema: z.ZodType<T>, messages: ChatMessage[]) {
      const stage = stageOf(schema);
      calls.push({ stage, messages });
      const queue = script[stage] ?? [];
      const n = calls.filter((c) => c.stage === stage).length;
      const reply = queue[Math.min(n, queue.length) - 1];
      if (reply === undefined) throw new LlmError(`no scripted reply for ${stage}`);
      const value = typeof reply === "function" ? (reply as (m: ChatMessage[]) => unknown)(messages) : reply;
      if (value instanceof Error) throw value;
      return { data: schema.parse(value), ms: 5, attempts: 1, usage: { input: 100, output: 20, reasoning: 0 } };
    },
  };
  return { llm, calls };
}

const intake = (clarity: Intake["clarity"], extra: Partial<Intake> = {}): Intake => ({
  clarity,
  title: "Button LED",
  goal: "Light an LED while a button is pressed.",
  behaviors: ["Pressing the button lights the LED."],
  missing: [],
  unsupportedParts: [],
  ...extra,
});
const plan = (parts: Plan["parts"], extra: Partial<Plan> = {}): Plan => ({
  title: "Button LED",
  goal: "Light an LED while a button is pressed.",
  behavior: ["Pressing the button lights the LED."],
  parts,
  questions: [],
  ...extra,
});
const LED_BUTTON = plan([
  { kind: "led", purpose: "light", color: "green" },
  { kind: "button", purpose: "switch" },
]);
const GOOD_CODE = {
  code: "from machine import Pin\nimport time\n\n# LED on GP16\nled = Pin(16, Pin.OUT)\n# button on GP18\nbutton = Pin(18, Pin.IN, Pin.PULL_UP)\n\nwhile True:\n    led.value(1 if button.value() == 0 else 0)\n    time.sleep(0.01)\n",
  explanation: "The LED is on while you hold the button.",
};

const deps = (llm: LlmClient, extra: Partial<AgentDeps> = {}): AgentDeps => ({
  llm,
  store: memoryStore(),
  newId: () => "11111111-1111-4111-8111-111111111111",
  now: () => new Date("2026-10-18T10:00:00Z"),
  ...extra,
});

describe("clear idea → READY", () => {
  it("runs intake, plan, design, steps and code", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const search = vi.fn(async () => [
      { content: "GPIO is fixed at 3.3 V.", citation: "Datasheet, p.14" },
      { content: "Another chunk of the same section.", citation: "Datasheet, p.14" },
    ]);
    const p = await createProject(deps(llm, { search }), "LED on while I hold a button");

    expect(p.state).toBe("READY");
    expect(calls.map((c) => c.stage)).toEqual(["intake", "plan", "code"]);
    expect(p.plans).toHaveLength(1);
    expect(p.plans[0]!.approved).toBe(true);
    expect(p.build!.blocks.map((b) => [b.kind, b.gpio, b.mode])).toEqual([
      ["led", "GP16", "out"],
      ["button", "GP18", "in_pullup"], // GP17 is skipped: its row is next to GP16's wire
    ]);
    expect(p.build!.build.parts.find((x) => x.ref === "LED1")!.props).toEqual({ color: "green" });
    expect(p.build!.steps.find((x) => x.dsl === "#32j(BTN1.2b) -> #RR-(GND)")!.why).toMatch(/^When BTN1 is pressed, it connects its pin to ground/);
    expect(p.build!.codeCheck!.ok).toBe(true);
    expect(p.build!.codeAttempts).toBe(1);
    expect(p.build!.citations).toEqual(["Datasheet, p.14"]); // duplicates removed
    expect(p.events.map((e) => `${e.stage}:${e.status}`)).toEqual(["intake:ok", "plan:ok", "design:ok", "steps:ok", "code:ok"]);
  });

  it("gives the code stage an exact pin table and the documentation references", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    await createProject(deps(llm, { search: async () => [{ content: "GPIO is fixed at 3.3 V.", citation: "Datasheet, p.14" }] }), "x LED button");
    const prompt = calls.find((c) => c.stage === "code")!.messages[1]!.content;
    expect(prompt).toContain("green LED LED1 on GP16: Pin(16, Pin.OUT)");
    expect(prompt).toContain("push button BTN1 on GP18: Pin(18, Pin.IN, Pin.PULL_UP)");
    expect(prompt).toContain("[Datasheet, p.14]");
    const system = calls.find((c) => c.stage === "code")!.messages[0]!.content;
    expect(system).toContain("Only use modules built into MicroPython on the Pico 2 W");
    // Not a network idea: no Wi-Fi recipe (it leaked WIFI_SSID constants into unrelated code).
    expect(system).not.toContain("WIFI_SSID");
    expect(system).toContain("This project doesn't use Wi-Fi");
  });

  it("adds the Wi-Fi recipe and the no-ping note only for network ideas", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    await createProject(deps(llm), "Turn on an LED from my phone over Wi-Fi when I press a button");
    const system = calls.find((c) => c.stage === "code")!.messages[0]!.content;
    expect(system).toContain("WIFI_SSID");
    expect(system).toContain("MicroPython has NO ping");
    // General API facts: the interface is always created; scan() needs no connection; the tuple layout.
    expect(system).toContain("wlan = network.WLAN(network.STA_IF) and wlan.active(True): every other wlan call needs these two lines first");
    expect(system).toMatch(/wlan\.scan\(\) only listens: .*without joining a network/);
    expect(system).toContain("(ssid, bssid, channel, rssi, security, hidden)");
  });

  it("respects a pin the user asked for", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [plan([{ kind: "led", purpose: "light", pin: "GP15" }])], code: [{ code: "from machine import Pin\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n", explanation: "Blinks." }] });
    const p = await createProject(deps(llm), "blink an LED on GP15");
    expect(p.build!.blocks[0]!.gpio).toBe("GP15");
    expect(p.state).toBe("READY");
  });
});

describe("OLED display (Milestone 6)", () => {
  const OLED_PLAN = plan([{ kind: "oled", purpose: "show the count" }, { kind: "button", purpose: "count presses" }], { title: "Press counter" });
  const OLED_CODE = {
    code: "from machine import Pin, I2C\nfrom sh1106 import SH1106_I2C\nimport time\n\n# Set up the parts\ni2c = I2C(0, sda=Pin(16), scl=Pin(17), freq=400000)\noled = SH1106_I2C(128, 64, i2c)\nbutton = Pin(18, Pin.IN, Pin.PULL_UP)\ncount = 0\n\nwhile True:\n    if button.value() == 0:\n        count += 1\n        time.sleep(0.2)\n    oled.fill(0)\n    oled.text(\"Count: \" + str(count), 0, 0)\n    oled.show()\n    time.sleep(0.05)\n",
    explanation: "Counts button presses and shows the number on the screen.",
  };

  it("builds an OLED project: I2C pair wired, driver API in the prompt, code checked", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [OLED_PLAN], code: [OLED_CODE] });
    const p = await createProject(deps(llm), "Count button presses and show the number on an OLED");
    expect(p.state).toBe("READY");
    expect(p.build!.build.gpioModes).toEqual({ GP16: "i2c0_sda", GP17: "i2c0_scl", GP18: "in_pullup" });
    expect(p.build!.codeCheck!.ok).toBe(true);
    const prompt = calls.find((c) => c.stage === "code")!.messages[1]!.content;
    expect(prompt).toContain("i2c = I2C(0, sda=Pin(16), scl=Pin(17), freq=400000) and oled = SH1106_I2C(128, 64, i2c)");
    expect(prompt).toContain("Not ssd1306");
    // Facts about the display itself (any OLED project), not tips for a particular project.
    expect(prompt).toContain("8 text rows at y = 0, 8, 16, 24, 32, 40, 48, 56");
    expect(prompt).toContain("only plain ASCII characters");
    const md = handoffMarkdown(p);
    expect(md).toContain("| GP16 | 21 | OLED1 SDA | i2c0_sda | `I2C(0, sda=Pin(16), scl=Pin(17), freq=400000)` |");
    expect(md).toContain("## Driver file: sh1106.py");
    expect(md).toContain("class SH1106_I2C(framebuf.FrameBuffer):");
  });

  it("code that uses the SSD1306 driver is sent back with the SH1106 fix", async () => {
    const wrong = { ...OLED_CODE, code: OLED_CODE.code.replace("from sh1106 import SH1106_I2C", "from ssd1306 import SSD1306_I2C").replace("SH1106_I2C(128", "SSD1306_I2C(128") };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [OLED_PLAN], code: [wrong, OLED_CODE] });
    const p = await createProject(deps(llm), "Count button presses and show the number on an OLED");
    expect(p.state).toBe("READY");
    const repair = calls.filter((c) => c.stage === "code")[1]!.messages.at(-1)!.content;
    expect(repair).toMatch(/uses the SH1106 chip: use `from sh1106 import SH1106_I2C`/);
  });

  it("three displays are refused before any repair loop", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")] });
    const p = await createProject(deps(llm), "Show three numbers on three OLED displays");
    expect(p.state).toBe("HANDOFF");
    expect(p.handoffReason).toMatch(/at least 3 displays.*same I2C address/);
    expect(calls.map((c) => c.stage)).toEqual(["intake"]);
  });
});

describe("vague idea → approval flow", () => {
  it("waits for approval, revises with feedback, then builds", async () => {
    const { llm, calls } = fakeLlm({
      intake: [intake("vague", { missing: ["What should light up?"] })],
      plan: [plan([{ kind: "led", purpose: "light", color: "red" }], { questions: ["Which color?"] }), LED_BUTTON],
            code: [GOOD_CODE],
    });
    const d = deps(llm);
    let p = await createProject(d, "something with lights");
    expect(p.state).toBe("AWAIT_APPROVAL");
    expect(p.plans[0]!.approved).toBe(false);

    p = await approvePlan(d, p.id, "add a button too");
    expect(p.state).toBe("AWAIT_APPROVAL");
    expect(p.plans).toHaveLength(2);
    expect(p.plans[1]!.feedback).toBe("add a button too");
    expect(calls.at(-1)!.messages[1]!.content).toContain("The user wants these changes: add a button too");

    p = await approvePlan(d, p.id);
    expect(p.state).toBe("READY");
    expect(p.plans[1]!.approved).toBe(true);
    expect(p.build!.blocks).toHaveLength(2);
  });

  it("refuses to approve a project that isn't waiting", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const d = deps(llm);
    const p = await createProject(d, "LED and button");
    await expect(approvePlan(d, p.id)).rejects.toMatchObject({ status: 409 });
  });
});

describe("unsupported ideas", () => {
  it("a component name the rules know stops before planning (HANDOFF)", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear", { title: "Robot car" })] });
    const p = await createProject(deps(llm), "A robot car with two motors");
    expect(p.state).toBe("HANDOFF");
    expect(calls).toHaveLength(1);
    expect(p.intake!.unsupportedParts).toEqual(["motors or servos"]);
    const md = handoffMarkdown(p);
    expect(md).toContain("**Parts the local builder can't wire yet:** motors or servos");
    expect(md).toContain("Design this project");
  });

  it("when only the model says unsupported, the user is asked instead of blocked", async () => {
    const { llm } = fakeLlm({ intake: [intake("unsupported", { unsupportedParts: ["DC motors"] })], plan: [LED_BUTTON] });
    const p = await createProject(deps(llm), "build a robot car");
    expect(p.state).toBe("AWAIT_APPROVAL");
    expect(p.plans[0]!.questions[0]).toBe("This might need DC motors. Can it be done with the 29 parts BreadPilot supports instead (LEDs, buttons, sensors, displays, buzzers and more: see Supported parts)? If not, ask for the handoff bundle.");
  });
});

describe("rules that ask instead of guessing", () => {
  it("an unclear pin number makes the project wait with a question", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON] });
    const p = await createProject(deps(llm), "LED on pin 20 that I switch with a button");
    expect(p.state).toBe("AWAIT_APPROVAL");
    expect(p.plans[0]!.questions[0]).toMatch(/^You wrote "pin 20"\. Do you mean physical pin 20 \(GP15\)/);
  });

  it("a very short idea waits for approval even if the model calls it clear", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [plan([{ kind: "led", purpose: "light" }])] });
    expect((await createProject(deps(llm), "LEDs")).state).toBe("AWAIT_APPROVAL");
  });

  it("pins the model invents are dropped; pins the user wrote are kept", async () => {
    const invented = plan([{ kind: "led", purpose: "a", pin: "GP3" }, { kind: "button", purpose: "b", pin: "GP9" }]);
    const code = { code: "from machine import Pin\nimport time\na = Pin(16, Pin.OUT)\nb = Pin(9, Pin.IN, Pin.PULL_UP)\nwhile True:\n    a.value(not b.value())\n    time.sleep(0.01)\n", explanation: "x" };
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [invented], code: [code] });
    const p = await createProject(deps(llm), "An LED and a button on GP9");
    expect(p.plans[0]!.parts.map((x) => x.pin)).toEqual([undefined, "GP9"]);
    expect(p.build!.blocks.map((b) => b.gpio)).toEqual(["GP16", "GP9"]);
  });
});

describe("impossible requests are caught early (no repair loop)", () => {
  it.each([
    ["Twenty LEDs in a row", "20 LEDs"], // 12 fit on the two halves of the breadboard
    ["four knobs to mix colors on four LEDs", "4 LEDs, 4 knobs"],
  ])("%s", async (idea, text) => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")] });
    const p = await createProject(deps(llm), idea);
    expect(p.state).toBe("HANDOFF");
    expect(p.handoffReason).toContain(`This needs at least ${text}`);
    expect(calls.map((c) => c.stage)).toEqual(["intake"]);
  });
});

describe("on-board LED projects", () => {
  it("build with no external parts", async () => {
    const code = { code: 'from machine import Pin\nimport time\nled = Pin("LED", Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(0.5)\n', explanation: "Blinks the on-board LED." };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [plan([])], code: [code] });
    const p = await createProject(deps(llm), "Blink the on-board LED every half second");
    expect(p.state).toBe("READY");
    expect(p.build!.build.parts).toEqual([]);
    expect(p.build!.steps.map((s) => s.kind)).toEqual(["intro", "place-pico", "usb"]);
    expect(calls.find((c) => c.stage === "code")!.messages[1]!.content).toContain('Use only the Pico 2 W\'s on-board LED: Pin("LED", Pin.OUT). (It is NOT GP25');
  });

  it("an empty plan for a normal idea is sent back for repair", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [plan([]), plan([{ kind: "led", purpose: "x" }])], code: [{ code: "from machine import Pin\nimport time\nled = Pin(16, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(1)\n", explanation: "x" }] });
    const p = await createProject(deps(llm), "make a game with lights");
    expect(calls.filter((c) => c.stage === "plan")[1]!.messages[1]!.content).toContain("The plan has no parts.");
    expect(p.state).toBe("READY");
  });
});

describe("feedback overrides the idea", () => {
  it("removing a part the idea asked for is respected", async () => {
    const withButton = plan([{ kind: "led", purpose: "light" }, { kind: "button", purpose: "switch" }]);
    const ledOnly = plan([{ kind: "led", purpose: "light" }]);
    const code = { code: "from machine import Pin\nimport time\nled = Pin(16, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(1)\n", explanation: "x" };
    const { llm } = fakeLlm({ intake: [intake("vague")], plan: [withButton, ledOnly], code: [code] });
    const d = deps(llm);
    let p = await createProject(d, "An LED I switch with a button, maybe");
    p = await approvePlan(d, p.id, "remove the button, just blink the LED");
    p = await approvePlan(d, p.id);
    expect(p.state).toBe("READY");
    expect(p.build!.blocks.map((b) => b.kind)).toEqual(["led"]); // the idea's button is not forced back in
  });
});

describe("loops and time budget", () => {
  it("the design repair loop is bounded", async () => {
    const stubborn = plan([{ kind: "led", purpose: "x" }]);
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [stubborn] });
    const p = await createProject(deps(llm), "Use a knob to set an LED's brightness");
    expect(p.state).toBe("HANDOFF");
    expect(calls.filter((c) => c.stage === "plan")).toHaveLength(1 + 3);
    expect(p.handoffReason).toMatch(/couldn't be turned into a breadboard layout/);
  });

  it("stops with FAILED when the time budget runs out, and can resume", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const d = deps(llm, { budgetMs: 0 });
    const p = await createProject(d, "LED and button");
    expect(p.state).toBe("FAILED");
    expect(p.failure).toMatch(/took longer than 0 s/);
    expect(p.resumeFrom).toBe("intake");
    const resumed = await retryProject({ ...d, budgetMs: 60_000 }, p.id);
    expect(resumed.state).toBe("READY");
  });

  it("refuses a second request for a project that's still running", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { llm } = fakeLlm({ intake: [intake("vague")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const slow: LlmClient = { model: "slow", json: async (s, m, o) => (await gate, llm.json(s, m, o)) };
    const d = deps(llm);
    const p = await createProject(d, "LED and button");
    const first = approvePlan({ ...d, llm: slow }, p.id);
    await expect(approvePlan(d, p.id)).rejects.toMatchObject({ status: 409 });
    release();
    expect((await first).state).toBe("READY");
  });
});

describe("design repair loop", () => {
  it("sends the layout error back to the model and uses the fixed plan", async () => {
    // Satisfies the idea's requirements (knobs + an LED) but needs 4 ADC pins: only the layout can say no.
    const tooMany = plan([...Array.from({ length: 4 }, () => ({ kind: "pot" as const, purpose: "knob" })), { kind: "led", purpose: "light", color: "red" }]);
    const fixed = plan([{ kind: "pot", purpose: "knob" }, { kind: "led", purpose: "light", color: "red" }]);
    const code = { code: "from machine import Pin, ADC, PWM\nimport time\nknob = ADC(26)\nled = PWM(Pin(16))\nwhile True:\n    led.duty_u16(knob.read_u16())\n    time.sleep(0.02)\n", explanation: "Dims." };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [tooMany, fixed], code: [code] });
    const p = await createProject(deps(llm), "knobs that dim an LED");
    expect(p.state).toBe("READY");
    expect(calls.filter((c) => c.stage === "plan")[1]!.messages[1]!.content).toContain("can't be built: No ADC pins left");
    expect(p.plans.map((x) => x.version)).toEqual([1, 2]);
    expect(p.plans[1]!.autoFix).toMatch(/^No ADC pins left/);
    expect(p.plans[1]!.feedback).toBeUndefined();
    expect(p.events.filter((e) => e.stage === "design").map((e) => e.status)).toEqual(["retry", "ok"]);
  });

});

describe("live-eval regressions (run 1)", () => {
  it("catches unsupported parts in code even when the model calls the idea clear", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear", { title: "Coffee thermometer" })], plan: [LED_BUTTON] });
    const p = await createProject(deps(llm), "Measure my coffee's temperature and show it on an OLED screen");
    expect(p.state).toBe("HANDOFF");
    expect(p.intake!.clarity).toBe("unsupported");
    // The OLED is supported since Milestone 6 and the DHT11 since M15, but the DHT11 measures air only.
    expect(p.intake!.unsupportedParts).toEqual(["a waterproof temperature probe (the DS18B20 and thermistor here are bare parts that must stay dry)"]);
    expect(p.handoffReason).toMatch(/^This project needs a waterproof temperature probe .*, which the builder can't wire yet/);
    expect(calls.map((c) => c.stage)).toEqual(["intake"]); // no plan, no substituted parts
    expect(p.build).toBeUndefined();
  });

  it("reports a missing part with correct grammar", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [plan([{ kind: "pot", purpose: "k" }]), plan([{ kind: "pot", purpose: "k" }, { kind: "led", purpose: "l" }])], code: [{ code: "from machine import Pin, ADC\nled = Pin(16, Pin.OUT)\nk = ADC(26)\n", explanation: "x" }] });
    await createProject(deps(llm), "knobs that dim an LED");
    expect(calls.filter((c) => c.stage === "plan")[1]!.messages[1]!.content).toContain("The request mentions an LED, but the plan has none.");
  });

  it("sends a plan that dropped a requested part back for repair", async () => {
    const ledOnly = plan([{ kind: "led", purpose: "light", color: "red" }]);
    const withKnob = plan([{ kind: "pot", purpose: "brightness" }, { kind: "led", purpose: "light", color: "red" }]);
    const code = { code: "from machine import Pin, ADC, PWM\nimport time\nknob = ADC(26)\nled = PWM(Pin(16))\nwhile True:\n    led.duty_u16(knob.read_u16())\n    time.sleep(0.02)\n", explanation: "Dims." };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [ledOnly, withKnob], code: [code] });
    const p = await createProject(deps(llm), "Use a knob to control how bright an LED is");
    expect(p.state).toBe("READY");
    expect(calls.filter((c) => c.stage === "plan")[1]!.messages[1]!.content).toContain('The request mentions a knob (potentiometer), but the plan has none. Add 1 part(s) of kind "pot".');
    expect(p.build!.blocks.map((b) => b.kind)).toEqual(["pot", "led"]);
  });

  it("refuses feedback that asks for an unsupported part", async () => {
    const { llm } = fakeLlm({ intake: [intake("vague")], plan: [LED_BUTTON] });
    const d = deps(llm);
    const p = await createProject(d, "something with lights");
    await expect(approvePlan(d, p.id, "add a speaker that says hello")).rejects.toMatchObject({ status: 400, message: expect.stringContaining("a speaker or headphones") });
  });

  it("normalizes over-long text and drops invalid pins instead of failing", async () => {
    const long = plan([{ kind: "led", purpose: "light", pin: "pin 15" }], { title: "A".repeat(90), behavior: Array.from({ length: 14 }, (_, i) => `step ${i}`) });
    const { llm } = fakeLlm({ intake: [intake("clear", { unsupportedParts: ["a", "b", "c", "d", "e", "f", "g"] })], plan: [long], code: [{ code: "from machine import Pin\nled = Pin(16, Pin.OUT)\nwhile True:\n    led.toggle()\n", explanation: "Blinks." }] });
    const p = await createProject(deps(llm), "blink an LED");
    expect(p.state).toBe("READY");
    expect(p.plans[0]!.title).toHaveLength(60);
    expect(p.plans[0]!.behavior).toHaveLength(10);
    expect(p.plans[0]!.parts[0]!.pin).toBeUndefined();
    expect(p.intake!.unsupportedParts).toHaveLength(5);
  });

  it("allows 7 parts (dice: six LEDs + a button)", async () => {
    const dice = plan([...Array.from({ length: 6 }, () => ({ kind: "led" as const, purpose: "pip", color: "red" as const })), { kind: "button", purpose: "roll" }]);
    const code = { code: "from machine import Pin\nimport random\nPINS = [16, 18, 20, 15, 13, 11]\nleds = [Pin(p, Pin.OUT) for p in PINS]\nbtn = Pin(22, Pin.IN, Pin.PULL_UP)\nwhile True:\n    if btn.value() == 0:\n        n = random.randint(1, 6)\n        for i, led in enumerate(leds):\n            led.value(1 if i < n else 0)\n", explanation: "Rolls." };
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [dice], code: [code] });
    const p = await createProject(deps(llm), "Electronic dice: press a button and show a random number from 1 to 6 with six LEDs");
    expect(p.build!.blocks).toHaveLength(7);
    expect(p.build!.codeCheck!.issues.map((i) => i.code)).toEqual(["C009"]); // loop without sleep: a warning only
    expect(p.state).toBe("READY");
  });
});

describe("code repair loop", () => {
  it("feeds checker problems back and accepts the corrected code", async () => {
    const wrongPin = { ...GOOD_CODE, code: GOOD_CODE.code.replace("Pin(16, Pin.OUT)", "Pin(5, Pin.OUT)") };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [wrongPin, GOOD_CODE] });
    const p = await createProject(deps(llm), "LED and button");
    expect(p.state).toBe("READY");
    expect(p.build!.codeAttempts).toBe(2);
    const repair = calls.filter((c) => c.stage === "code")[1]!.messages.at(-1)!.content;
    expect(repair).toContain("The code uses GP5 (pin 7), but nothing is wired to it in this build.");
    expect(repair).toContain("The build wires GP16 as an output, but the code never uses it.");
  });

  it("hands off with the validated wiring when the code never passes", async () => {
    const wrongPin = { ...GOOD_CODE, code: GOOD_CODE.code.replace("Pin(16, Pin.OUT)", "Pin(5, Pin.OUT)") };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [wrongPin] });
    const p = await createProject(deps(llm), "LED and button");
    expect(p.state).toBe("HANDOFF");
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(4);
    expect(p.build!.steps.length).toBeGreaterThan(5);
    const md = handoffMarkdown(p);
    expect(md).toContain("| GP16 | 21 | LED1 + R1 | out |");
    expect(md).toContain("#21(GP16) -> #24j(R1.a)");
    expect(md).toContain("don't change it");
    expect(md).toContain("C004:");
    expect(md).toContain("Use exactly the GPIOs and modes in the pin assignment table");
  });
});

describe("behaviour simulator in the code stage (M18 18.7f)", () => {
  // Passes the wiring checker, but crashes the moment the button is pressed.
  const CRASHES = { ...GOOD_CODE, code: GOOD_CODE.code.replace("    time.sleep(0.01)\n", "    if button.value() == 0:\n        print(\"pressed \" + 1)\n    time.sleep(0.01)\n") };
  const crash = { code: "S001", severity: "error" as const, message: "The program stops with TypeError on line 10.", line: 10 };
  const fine = { findings: [], notes: [], seconds: 9.4, ended: "time limit" };

  it("a crash goes back to the model like a checker error, and the fixed code is READY", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [CRASHES, GOOD_CODE] });
    const behaviour = vi.fn(async (code: string) => (code.includes('"pressed " + 1') ? { ...fine, findings: [crash] } : fine));
    const p = await createProject(deps(llm, { behaviour }), "LED and button");
    expect(p.state).toBe("READY");
    expect(p.build!.codeAttempts).toBe(2);
    expect(behaviour).toHaveBeenCalledTimes(2);
    expect(calls.filter((c) => c.stage === "code")[1]!.messages.at(-1)!.content).toContain("The program stops with TypeError on line 10.");
    expect(p.build!.behaviour).toEqual({ ...fine, ok: true });
    expect(p.build!.codeHistory!.map((h) => h.behaviour?.ok)).toEqual([false, true]);
    // 26/11/2026: the simulator has its own stage, so each code call is one "code ok" (the eval counts
    // them as AI calls) and the simulator's finding isn't reported as the checker's.
    expect(p.events.filter((e) => e.stage === "code" || e.stage === "simulate").map((e) => `${e.stage}:${e.status}`)).toEqual(["code:ok", "simulate:retry", "code:ok", "simulate:ok"]);
  });

  it("hands off, saying so, when the code keeps crashing", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [CRASHES] });
    const p = await createProject(deps(llm, { behaviour: async () => ({ ...fine, findings: [crash] }) }), "LED and button");
    expect(p.state).toBe("HANDOFF");
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(4);
    expect(p.handoffReason).toMatch(/still crashed in the simulator after 4 tries/);
    expect(p.build!.behaviour!.ok).toBe(false);
  });

  it("warnings don't hold the project back; they are kept for the Code view", async () => {
    const warn = { code: "S004", severity: "warning" as const, message: "BTN1 is never read while the test uses it.", ref: "BTN1" };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const p = await createProject(deps(llm, { behaviour: async () => ({ ...fine, findings: [warn] }) }), "LED and button");
    expect(p.state).toBe("READY");
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(1);
    expect(p.build!.behaviour!.findings).toEqual([warn]);
  });

  it("a simulator that fails itself never blocks the project: a note says the code wasn't tested", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const p = await createProject(deps(llm, { behaviour: async () => { throw new Error("worker exited"); } }), "LED and button");
    expect(p.state).toBe("READY");
    expect(p.build!.behaviour).toMatchObject({ ok: true, ended: "not run", notes: [expect.stringMatching(/couldn't run this code \(worker exited\)/)] });
  });

  it("with the real simulator: the crash is found at its line, and the good code runs clean", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [CRASHES, GOOD_CODE] });
    const p = await createProject(deps(llm, { behaviour: behaviourCheck }), "LED and button");
    expect(p.state).toBe("READY");
    const first = p.build!.codeHistory![0]!.behaviour!;
    expect(first.findings.map((f) => [f.code, f.line])).toEqual([["S001", 12]]);
    expect(first.findings[0]!.message).toMatch(/TypeError.*while BTN1 pressed briefly/);
    expect(p.build!.behaviour).toMatchObject({ ok: true, findings: [] });
  }, 30_000);
});

describe("behaviour claims in the code stage (M18 18.7g)", () => {
  const CLAIM = { when: "BTN1 pressed", then: "LED1 on" };
  const RIGHT = { ...GOOD_CODE, claims: [CLAIM] };
  // Valid code on the right pins, but the LED is lit while the button is NOT pressed.
  const INVERTED = { ...RIGHT, code: GOOD_CODE.code.replace("led.value(1 if button.value() == 0 else 0)", "led.value(button.value())") };

  it("asks for claims in the circuit's own phrases, only when there is a simulator", async () => {
    const withSim = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [RIGHT] });
    await createProject(deps(withSim.llm, { behaviour: behaviourCheck }), "LED and button");
    const prompt = withSim.calls.find((c) => c.stage === "code")!.messages[1]!.content;
    expect(prompt).toContain('when: "BTN1 pressed"');
    expect(prompt).toContain('then: "LED1 on", "LED1 off", "LED1 blinks", "LED1 brighter", "LED1 dimmer"');
    const without = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [RIGHT] });
    await createProject(deps(without.llm), "LED and button");
    expect(without.calls.find((c) => c.stage === "code")!.messages[1]!.content).not.toContain("Claims:");
  });

  it("the inverted button: its claim fails in the simulator, the model gets why, the fixed code is READY", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [INVERTED, RIGHT] });
    const p = await createProject(deps(llm, { behaviour: behaviourCheck }), "LED and button");
    expect(p.state).toBe("READY");
    expect(p.build!.codeAttempts).toBe(2);
    const first = p.build!.codeHistory![0]!.behaviour!;
    expect(first.findings.map((f) => f.code)).toEqual(["S006"]);
    expect(first.claims).toEqual([{ ...CLAIM, held: false }]);
    const repair = calls.filter((c) => c.stage === "code")[1]!.messages;
    expect(repair.at(-2)!.content).toContain('"claims":[{"when":"BTN1 pressed","then":"LED1 on"}]');
    expect(repair.at(-1)!.content).toMatch(/says "when BTN1 pressed, LED1 on", but in the simulator LED1 was on \d+% of the time while BTN1 pressed/);
    expect(p.build!.behaviour).toMatchObject({ ok: true, findings: [], claims: [{ ...CLAIM, held: true }] });
  }, 30_000);

  it("18.7i: the claims are the circuit's own phrases (enums), and a free sentence isn't accepted", () => {
    const words = claimWords(layoutProject([{ kind: "led" }, { kind: "button" }]).build);
    const schema = codeSchemaFor(words);
    const json = z.toJSONSchema(schema) as any;
    expect(json.required).toEqual(["code", "explanation", "claims"]);
    expect(json.properties.claims.items.properties.when.enum).toEqual(["BTN1 pressed"]);
    expect(json.properties.claims.items.properties.then.enum).toContain("LED1 on");
    expect(schema.safeParse({ code: "x", explanation: "y", claims: [{ when: "The user presses the button", then: "LED1 on" }] }).success).toBe(false);
    expect(schema.parse({ code: "x", explanation: "y" }).claims).toEqual([]);
  });

  it("18.7i: a circuit with no phrases has no claims field, and claims written anyway are dropped", async () => {
    const schema = codeSchemaFor(claimWords(layoutProject([{ kind: "led" }]).build));
    expect((z.toJSONSchema(schema) as any).properties.claims).toBeUndefined();
    const blink = { code: "from machine import Pin\nimport time\nled = Pin(16, Pin.OUT)\nwhile True:\n    led.toggle()\n    time.sleep(0.5)\n", explanation: "Blinks.", claims: [{ when: "The program runs", then: "The LED blinks" }] };
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [plan([{ kind: "led", purpose: "blink" }])], code: [blink] });
    const behaviour = vi.fn(async (_code: string, _build: unknown, _claims: unknown[]) => ({ findings: [], notes: [], seconds: 5, ended: "time limit" }));
    const p = await createProject(deps(llm, { behaviour }), "blink an LED");
    expect(p.state).toBe("READY");
    expect(behaviour.mock.calls[0]![2]).toEqual([]);
  });

  it("a claim that still fails after one fix never hands off: the code is kept, the claim shown as a warning (26/11/2026)", async () => {
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [INVERTED] });
    const p = await createProject(deps(llm, { behaviour: behaviourCheck }), "LED and button");
    expect(p.state).toBe("READY");
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(2); // one fix, not four tries
    expect(p.build!.behaviour!.ok).toBe(true);
    expect(p.build!.behaviour!.findings.map((f) => [f.code, f.severity])).toEqual([["S006", "warning"]]);
    expect(p.events.at(-1)).toMatchObject({ stage: "simulate", status: "ok", detail: expect.stringMatching(/^kept after a fix, with 1 claim\(s\) not confirmed/) });
  }, 30_000);

  it("a crash still gets every repair and hands off when it never stops crashing", async () => {
    const crashes = { ...RIGHT, code: GOOD_CODE.code.replace("    time.sleep(0.01)\n", "    if button.value() == 0:\n        print(\"pressed \" + 1)\n    time.sleep(0.01)\n") };
    const { llm, calls } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [crashes] });
    const p = await createProject(deps(llm, { behaviour: behaviourCheck }), "LED and button");
    expect(p.state).toBe("HANDOFF");
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(4);
    expect(p.handoffReason).toMatch(/still crashed in the simulator after 4 tries/);
  }, 30_000);
});

describe("failures and retry", () => {
  it("goes to FAILED when the model is unreachable, then resumes from that stage", async () => {
    let down = true;
    const { llm, calls } = fakeLlm({
      intake: [intake("clear")],
      plan: [() => (down ? new LlmError("Can't reach the language model") : LED_BUTTON)],
            code: [GOOD_CODE],
    });
    const d = deps(llm);
    let p = await createProject(d, "LED and button");
    expect(p.state).toBe("FAILED");
    expect(p.resumeFrom).toBe("plan");
    expect(p.failure).toContain("Can't reach");

    down = false;
    p = await retryProject(d, p.id);
    expect(p.state).toBe("READY");
    expect(p.failure).toBeUndefined();
    expect(calls.filter((c) => c.stage === "intake")).toHaveLength(1); // intake was not repeated
  });

  it("rejects empty ideas and unknown boards", async () => {
    const { llm } = fakeLlm({});
    await expect(createProject(deps(llm), "  ")).rejects.toMatchObject({ status: 400 });
    await expect(createProject(deps(llm), "blink", "arduino-uno")).rejects.toMatchObject({ status: 400 });
  });

  // M22 U10a: Build mode plans Uno projects now (test/agent-uno.test.ts); a board BreadPilot doesn't know is still refused.
  it("makes no project for an unknown board, and never asks the AI", async () => {
    const { llm, calls } = fakeLlm({});
    await expect(createProject(deps(llm), "blink an LED", "esp32-devkit")).rejects.toMatchObject({ status: 400, message: 'Unknown board "esp32-devkit".' });
    expect(calls.length).toBe(0);
  });
});

describe("LLM client", () => {
  const ok = (content: string) => new Response(JSON.stringify({ message: { content } }));

  it("calls Ollama /api/chat with the JSON schema and num_ctx", async () => {
    const f = vi.fn(async () => ok(JSON.stringify({ code: "x", explanation: "y" })));
    const llm = createLlm({ api: "ollama", baseUrl: "http://host:11434/v1", model: "qwen", numCtx: 16384, temperature: 0.2, timeoutMs: 1000, fetchImpl: f as never });
    const r = await llm.json(CodeSchema, [{ role: "user", content: "hi" }]);
    expect(r.data).toEqual({ code: "x", explanation: "y", claims: [] }); // 18.7g: a left-out claims list is []
    const [url, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("http://host:11434/api/chat");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: "qwen", stream: false, options: { num_ctx: 16384, temperature: 0.2 } });
    expect(body.options.num_predict).toBeUndefined();
    await llm.json(CodeSchema, [], { maxTokens: 2500 });
    expect(JSON.parse(String((f.mock.calls[1]! as unknown as [string, RequestInit])[1].body)).options.num_predict).toBe(2500);
    expect(body.format.required).toEqual(["code", "explanation", "claims"]);
    // Upper bounds are left out of the grammar; lower bounds stay (no empty strings).
    expect(JSON.stringify(body.format)).not.toMatch(/maxLength|\$schema/);
    expect(body.format.properties.code.minLength).toBe(1);
  });

  it("keeps enums and structure in the grammar schema", async () => {
    const f = vi.fn(async () => ok(JSON.stringify({ title: "t", goal: "g", behavior: ["b"], parts: [{ kind: "led", purpose: "p" }], questions: [] })));
    const llm = createLlm({ api: "ollama", baseUrl: "http://h", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, fetchImpl: f as never });
    await llm.json(PlanSchema, []);
    const format = JSON.parse(String((f.mock.calls[0]! as unknown as [string, RequestInit])[1].body)).format;
    expect(format.properties.parts.items.properties.kind.enum).toEqual([
      "led", "button", "slide-switch", "tilt", "reed", "touch", "hall", "pot", "ldr", "bh1750", "ntc", "water-level", "soil", "oled", "oled-small",
      "dht11", "dht22", "ds18b20", "obstacle", "bme280", "flame", "sound-sensor", "vibration", "line", "buzzer", "active-buzzer", "vibration-motor", "rtc", "imu",
    ]);
    expect(format.properties.parts.items.required).toEqual(["kind", "purpose"]);
    expect(JSON.stringify(format)).not.toMatch(/maxItems|pattern/);
    expect(format.properties.behavior.minItems).toBe(1);
  });

  it("retries once with the validation error, then succeeds", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok('{"code": "x"}')).mockResolvedValueOnce(ok('{"code":"x","explanation":"y"}'));
    const llm = createLlm({ api: "ollama", baseUrl: "http://h/v1", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, fetchImpl: f as never });
    const r = await llm.json(CodeSchema, []);
    expect(r.attempts).toBe(2);
    const second = JSON.parse(String((f.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(second.messages.at(-1).content).toMatch(/didn't match the schema/);
  });

  it("uses response_format json_schema in OpenAI mode", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"code":"x","explanation":"y"}' } }] })));
    const llm = createLlm({ api: "openai", baseUrl: "http://h/v1", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, fetchImpl: f as never });
    await llm.json(CodeSchema, []);
    const [url, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("http://h/v1/chat/completions");
    expect(JSON.parse(String(init.body)).response_format.type).toBe("json_schema");
  });

  it("talks to OpenAI's reasoning models: key, reasoning_effort, room for thinking, strict schema, no temperature", async () => {
    const reply = { title: "t", goal: "g", behavior: ["b"], parts: [{ kind: "led", purpose: "p", color: null, pin: null }], questions: [] };
    const f = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] })));
    const llm = createLlm({ api: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-6-luna", numCtx: 1, temperature: 0.2, timeoutMs: 1000, apiKey: "sk-test", reasoningEffort: "low", fetchImpl: f as never });
    const r = await llm.json(PlanSchema, [], { maxTokens: 1200 });
    // The nulls standing in for "left out" are dropped before zod.
    expect(r.data.parts[0]).toEqual({ kind: "led", purpose: "p" });
    const [url, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: "gpt-6-luna", reasoning_effort: "low", max_completion_tokens: 1200 + REASONING_HEADROOM });
    expect(body.temperature).toBeUndefined();
    expect(body.max_tokens).toBeUndefined();
    const part = body.response_format.json_schema.schema.properties.parts.items;
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(part.required).toEqual(["kind", "purpose", "color", "pin"]);
    expect(part.properties.color).toMatchObject({ type: ["string", "null"], enum: ["red", "green", "yellow", "blue", "white", null] });
    expect(part.additionalProperties).toBe(false);
    expect(JSON.stringify(body.response_format)).not.toMatch(/minLength/);
  });

  it("the strict schema drops 'default' (not an OpenAI keyword); the claims list stays required", () => {
    const s = strictSchema(z.toJSONSchema(CodeSchema)) as Record<string, any>;
    expect(s.required).toEqual(["code", "explanation", "claims"]);
    expect(JSON.stringify(s)).not.toMatch(/"default"/);
    expect(s.properties.claims.items).toMatchObject({ required: ["when", "then"], additionalProperties: false });
  });

  it("strict schema and null dropping leave required fields and arrays alone", () => {
    const s = strictSchema({ type: "object", properties: { a: { type: "string", minLength: 1 }, b: { type: "array", items: { type: "string" }, minItems: 1 } }, required: ["a", "b"] }) as Record<string, any>;
    expect(s).toEqual({ type: "object", properties: { a: { type: "string" }, b: { type: "array", items: { type: "string" }, minItems: 1 } }, required: ["a", "b"], additionalProperties: false });
    expect(dropNulls({ a: null, b: [{ c: null, d: 1 }], e: "x" })).toEqual({ b: [{ d: 1 }], e: "x" });
  });

  it("explains OpenAI key and credit errors", async () => {
    const make = (status: number) => createLlm({ api: "openai", baseUrl: "https://x/v1", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, apiKey: "sk", reasoningEffort: "low", fetchImpl: (async () => new Response("nope", { status })) as never });
    await expect(make(401).json(CodeSchema, [])).rejects.toThrow(/rejected the API key.*Settings/);
    await expect(make(429).json(CodeSchema, [])).rejects.toThrow(/out of credit or over its rate limit/);
  });

  it("turns HTTP and network failures into LlmError", async () => {
    const http = createLlm({ api: "ollama", baseUrl: "http://h", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, fetchImpl: (async () => new Response("model not found", { status: 404 })) as never });
    await expect(http.json(CodeSchema, [])).rejects.toThrow(/HTTP 404: model not found/);
    const net = createLlm({ api: "ollama", baseUrl: "http://h", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, fetchImpl: (async () => { throw new Error("ECONNREFUSED"); }) as never });
    await expect(net.json(CodeSchema, [])).rejects.toBeInstanceOf(LlmError);
  });
});

describe("token usage and Stop", () => {
  it("adds every model call's tokens to the project", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const p = await createProject(deps(llm), "LED and button");
    expect(p.usage).toEqual({ input: 300, output: 60, reasoning: 0, calls: 3 });
  });

  it("reads tokens from Ollama and OpenAI replies, summed over the JSON retry", async () => {
    const ollama = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{}" }, prompt_eval_count: 50, eval_count: 7 }))).mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: '{"code":"x","explanation":"y"}' }, prompt_eval_count: 60, eval_count: 9 })));
    const a = await createLlm({ api: "ollama", baseUrl: "http://h", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, fetchImpl: ollama as never }).json(CodeSchema, []);
    expect(a.usage).toEqual({ input: 110, output: 16, reasoning: 0 });
    const openai = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"code":"x","explanation":"y"}' } }], usage: { prompt_tokens: 900, completion_tokens: 400, completion_tokens_details: { reasoning_tokens: 250 } } })));
    const b = await createLlm({ api: "openai", baseUrl: "http://h/v1", model: "m", numCtx: 1, temperature: 0, timeoutMs: 1000, apiKey: "k", reasoningEffort: "low", fetchImpl: openai as never }).json(CodeSchema, []);
    expect(b.usage).toEqual({ input: 900, output: 400, reasoning: 250 });
  });

  it("Stop cancels the running model call; the project fails with a retry point and keeps its tokens", async () => {
    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    const llm: LlmClient = {
      model: "slow",
      async json(_schema, _m, opts) {
        started();
        await new Promise((_, reject) => opts?.signal?.addEventListener("abort", () => reject(Object.assign(new LlmError("aborted"), { usage: { input: 40, output: 0, reasoning: 0 } }))));
        throw new Error("unreachable");
      },
    };
    const d = deps(llm);
    const accepted = await createProject(d, "LED and button", undefined, { background: true });
    await running;
    await stopProject(d, accepted.id);
    await vi.waitFor(async () => expect((await d.store.get(accepted.id))?.failure).toBe(STOPPED_MESSAGE));
    const p = (await d.store.get(accepted.id))!;
    expect(p).toMatchObject({ state: "FAILED", resumeFrom: "intake", usage: { input: 40, calls: 1 } });
    await expect(stopProject(d, accepted.id)).rejects.toThrow(/isn't running/);
    await expect(stopProject(d, "missing")).rejects.toThrow(/not found/);
  });
});

describe("choosing the model per project", () => {
  it("uses the local model by default and OpenAI's for projects that chose it", async () => {
    const local = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const cloud = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const d = deps(local.llm, { cloudLlm: cloud.llm });
    const a = await createProject(d, "LED and button");
    expect(a.llm).toBe("local");
    expect([local.calls.length, cloud.calls.length]).toEqual([3, 0]);
    const b = await createProject({ ...d, newId: () => "22222222-2222-4222-8222-222222222222" }, "LED and button", undefined, { llm: "openai" });
    expect(b).toMatchObject({ llm: "openai", state: "READY" });
    expect([local.calls.length, cloud.calls.length]).toEqual([3, 3]);
  });

  it("refuses OpenAI without a key, before storing anything", async () => {
    const d = deps(fakeLlm({}).llm);
    await expect(createProject(d, "LED and button", undefined, { llm: "openai" })).rejects.toThrow(/key in Settings/);
    expect(await d.store.list()).toEqual([]);
  });

  it("an OpenAI project whose key was removed fails clearly on retry", async () => {
    const cloud = fakeLlm({ intake: [() => { throw new LlmError("down"); }] });
    const store = memoryStore();
    const failed = await createProject(deps(fakeLlm({}).llm, { cloudLlm: cloud.llm, store }), "LED and button", undefined, { llm: "openai" });
    expect(failed.state).toBe("FAILED");
    const retried = await retryProject(deps(fakeLlm({}).llm, { store }), failed.id);
    expect(retried.failure).toMatch(/key in Settings/);
  });
});

describe("project API routes", () => {
  let app: FastifyInstance;
  afterEach(async () => {
    await app?.close();
  });
  const make = (llm: LlmClient) =>
    (app = buildApp({ agent: deps(llm), health: { checkDb: async () => ({ status: "ok", detail: "" }), listModels: async () => [], llmModel: "m", embedModel: "e" } }));

  it("POST /stop answers 409 when nothing runs", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    make(llm);
    const id = (await app.inject({ method: "POST", url: "/api/projects", payload: { idea: "LED and button" } })).json().id;
    expect((await app.inject({ method: "POST", url: `/api/projects/${id}/stop` })).statusCode).toBe(409);
  });

  it("lists the models a new project can use", async () => {
    make(fakeLlm({}).llm);
    // A model that isn't in the model list is named by its tag.
    expect((await app.inject({ method: "GET", url: "/api/llm-options" })).json()).toEqual({ local: { model: "fake", name: "fake" }, openai: { available: false } });
    await app.close();
    app = buildApp({ agent: deps(fakeLlm({}).llm, { cloudLlm: { ...fakeLlm({}).llm, model: "gpt-6-luna" } }), health: { checkDb: async () => ({ status: "ok", detail: "" }), listModels: async () => [], llmModel: "m", embedModel: "e" } });
    expect((await app.inject({ method: "GET", url: "/api/llm-options" })).json().openai).toEqual({ available: true, model: "gpt-6-luna" });
  });

  it("names a local model from the model list for the prompt bar", async () => {
    make({ ...fakeLlm({}).llm, model: "qwen3:4b-instruct-2507-q4_K_M" });
    expect((await app.inject({ method: "GET", url: "/api/llm-options" })).json().local).toEqual({ model: "qwen3:4b-instruct-2507-q4_K_M", name: "Qwen3 4B Instruct" });
  });

  it("creates, lists, fetches and exports a project", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    make(llm);
    const created = await app.inject({ method: "POST", url: "/api/projects", payload: { idea: "LED and button" } });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    expect((await app.inject({ method: "GET", url: "/api/projects" })).json()).toEqual([expect.objectContaining({ id, state: "READY", title: "Button LED" })]);
    expect((await app.inject({ method: "GET", url: `/api/projects/${id}` })).json().build.codeCheck.ok).toBe(true);
    const handoff = await app.inject({ method: "GET", url: `/api/projects/${id}/handoff` });
    expect(handoff.headers["content-type"]).toContain("text/markdown");
    expect(handoff.body).toContain("# Project handoff: Button LED");
  });

  it("returns 400, 404 and 409 with the standard error shape", async () => {
    const { llm } = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    make(llm);
    expect((await app.inject({ method: "POST", url: "/api/projects", payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/projects", payload: { idea: "x" } })).json()).toMatchObject({ code: "BAD_REQUEST" });
    expect((await app.inject({ method: "GET", url: "/api/projects/nope" })).statusCode).toBe(404);
    const id = (await app.inject({ method: "POST", url: "/api/projects", payload: { idea: "LED and button" } })).json().id;
    expect((await app.inject({ method: "POST", url: `/api/projects/${id}/approve`, payload: {} })).json()).toMatchObject({ code: "CONFLICT" });
  });
});

describe("project versions (M9 9.1)", () => {
  const ready = async () => {
    const d = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] }).llm);
    return { d, p: await createProject(d, "LED on while I hold a button") };
  };
  /** A second version as a change (9.3) will make it: other code, a new plan, saved as version 2. */
  const changed = async (d: AgentDeps, id: string) => {
    const p = (await d.store.get(id))!;
    p.plans.push({ ...p.plans.at(-1)!, version: p.plans.length + 1, title: "Blinking button LED", feedback: "blink faster" });
    p.title = "Blinking button LED";
    p.build!.code = GOOD_CODE.code.replace("time.sleep(0.01)", "time.sleep(0.1)");
    addVersion(p, "2026-10-18T11:00:00Z", { request: "blink faster", model: "fake" });
    await d.store.save(p);
    return p;
  };

  it("a project's first finished build becomes version 1 (without the repair history)", async () => {
    const { p } = await ready();
    expect(p.versions).toHaveLength(1);
    const { build, ...v } = p.versions![0]!;
    expect(v).toEqual({ n: 1, llm: "local", model: "fake", planVersion: 1, state: "READY", createdAt: "2026-10-18T10:00:00.000Z" });
    const { codeHistory, ...current } = p.build!;
    expect(codeHistory).toHaveLength(1);
    expect(build).toEqual(current);
  });

  it("a plan waiting for approval has no version yet; it gets version 1 when it's built", async () => {
    const d = deps(fakeLlm({ intake: [intake("vague")], plan: [LED_BUTTON], code: [GOOD_CODE] }).llm);
    const p = await createProject(d, "something with a light");
    expect(p.state).toBe("AWAIT_APPROVAL");
    expect(p.versions).toBeUndefined();
    const built = await approvePlan(d, p.id);
    expect(built.versions!.map((v) => v.n)).toEqual([1]);
  });

  it("restore makes an old version current again: no new version, its full steps; nothing is deleted", async () => {
    const { d, p } = await ready();
    await changed(d, p.id);
    const r = await restoreProjectVersion(d, p.id, 1);
    expect(r.versions!.map((v) => [v.n, v.request ?? null])).toEqual([
      [1, null],
      [2, "blink faster"],
    ]);
    expect(r.currentVersion).toBe(1);
    expect(r.build!.code).toBe(GOOD_CODE.code); // version 1's code is current again
    expect(r.build!.changeSteps).toBeUndefined(); // its own full steps, not "remove version 2's parts"
    expect(r.title).toBe("Button LED");
    expect(r.plans.map((x) => x.version)).toEqual([1, 2, 3]); // the old plan comes back as the newest plan
    expect(r.plans.at(-1)!.title).toBe("Button LED");
    expect((await d.store.get(p.id))!.currentVersion).toBe(1); // saved
    // and back to version 2 the same way
    const again = await restoreProjectVersion(d, p.id, 2);
    expect([again.currentVersion, again.versions!.length, again.build!.code]).toEqual([2, 2, GOOD_CODE.code.replace("time.sleep(0.01)", "time.sleep(0.1)")]);
  });

  it("restore refuses the current version, a missing one, and an unfinished project", async () => {
    const { d, p } = await ready();
    await expect(restoreProjectVersion(d, p.id, 1)).rejects.toMatchObject({ status: 409, message: "Version 1 is already the current one." });
    await changed(d, p.id);
    await restoreProjectVersion(d, p.id, 1);
    await expect(restoreProjectVersion(d, p.id, 1)).rejects.toMatchObject({ status: 409, message: "Version 1 is already the current one." });
    await expect(restoreProjectVersion(d, p.id, 9)).rejects.toMatchObject({ status: 404, message: "This project has no version 9." });
    const vague = deps(fakeLlm({ intake: [intake("vague")], plan: [LED_BUTTON] }).llm);
    const waiting = await createProject(vague, "something with a light");
    await expect(restoreProjectVersion(vague, waiting.id, 1)).rejects.toMatchObject({ status: 409 });
  });

  it("switching the power wiring updates the current version (it's the same version, wired differently)", async () => {
    const { d, p } = await ready();
    const after = await setPower(d, p.id, "direct");
    expect(after.versions).toHaveLength(1);
    expect(after.versions![0]!.build!.build).toEqual(after.build!.build);
    expect(after.versions![0]!.build!.build).not.toEqual(p.build!.build);
  });

  it("projects made before versions get version 1 when they're read (API) and keep it when saved", async () => {
    const d = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] }).llm);
    const p = await createProject(d, "LED on while I hold a button");
    const old = (await d.store.get(p.id))!;
    delete old.versions; // as stored before M9
    await d.store.save(old);
    const app = buildApp({ agent: d, health: { checkDb: async () => ({ status: "ok", detail: "" }), listModels: async () => [], llmModel: "m", embedModel: "e" } });
    const got = (await app.inject({ method: "GET", url: `/api/projects/${p.id}` })).json();
    expect(got.versions.map((v: { n: number; state: string }) => [v.n, v.state])).toEqual([[1, "READY"]]);
    // The restore route: 400 for a bad number, 409 when there's nothing older
    expect((await app.inject({ method: "POST", url: `/api/projects/${p.id}/versions/abc/restore` })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: `/api/projects/${p.id}/versions/1/restore` })).statusCode).toBe(409);
    await app.close();
  });
});

describe("changing a finished project (M9 9.3)", () => {
  const BLINK_PLAN = plan(LED_BUTTON.parts, { title: "Blinking button LED", behavior: ["Pressing the button makes the LED blink."] });
  const BLINK_CODE = { code: GOOD_CODE.code.replace("led.value(1 if button.value() == 0 else 0)", "if button.value() == 0:\n        led.toggle()").replace("time.sleep(0.01)", "time.sleep(0.2)"), explanation: "The LED blinks while you hold the button." };
  const KNOB_PLAN = plan([...LED_BUTTON.parts, { kind: "pot", purpose: "blink speed" }], { title: "Button LED with speed knob" });
  /** Code for whatever pins the prompt lists (the knob's GPIO comes from the stable layout). */
  const knobCode = (m: ChatMessage[]) => {
    const pot = /POT1 on GP(\d+)/.exec(m[1]!.content)![1];
    return { code: `from machine import Pin, ADC\nimport time\n\nled = Pin(16, Pin.OUT)\nbutton = Pin(18, Pin.IN, Pin.PULL_UP)\nknob = ADC(${pot})\n\nwhile True:\n    led.value(1 if button.value() == 0 else 0)\n    time.sleep(0.01 + knob.read_u16() / 65535)\n`, explanation: "The knob sets the speed." };
  };
  const wrongPin = { ...GOOD_CODE, code: GOOD_CODE.code.replace("Pin(16, Pin.OUT)", "Pin(5, Pin.OUT)") };
  const start = async (script: Partial<Record<Stage, Reply[]>>, extra: Partial<AgentDeps> = {}) => {
    const fake = fakeLlm({ intake: [intake("clear")], ...script });
    const d = deps(fake.llm, extra);
    const p = await createProject(d, "LED on while I hold a button");
    expect(p.state).toBe("READY");
    return { d, p, calls: fake.calls };
  };

  it("same parts: only the code changes, starting from the current program; a new version", async () => {
    const { d, p, calls } = await start({ plan: [LED_BUTTON, BLINK_PLAN], code: [GOOD_CODE, BLINK_CODE] });
    const r = await reviseProject(d, p.id, "make the LED blink while I hold the button");
    expect(r.state).toBe("READY");
    expect(r.build!.code).toBe(BLINK_CODE.code);
    expect(r.build!.blocks).toEqual(p.build!.blocks); // wiring untouched
    expect(r.build!.build).toEqual(p.build!.build);
    expect(r.build!.changeSteps).toEqual([]); // nothing to redo on the breadboard
    expect(p.build!.changeSteps).toBeUndefined(); // a first build has the full steps only
    expect(r.title).toBe("Blinking button LED");
    expect(r.plans.map((x) => [x.version, x.approved, x.feedback ?? null])).toEqual([[1, true, null], [2, true, "make the LED blink while I hold the button"]]);
    expect(r.versions!.map((v) => [v.n, v.request ?? null, v.planVersion])).toEqual([[1, null, 1], [2, "make the LED blink while I hold the button", 2]]);
    // The plan call saw the old plan and the request; the code call got the program as it is now.
    const planCall = calls.filter((c) => c.stage === "plan")[1]!.messages.at(-1)!.content;
    expect(planCall).toContain("The user wants these changes: make the LED blink while I hold the button");
    const code = calls.filter((c) => c.stage === "code")[1]!.messages;
    expect(code.at(-2)!.content).toContain(JSON.stringify(GOOD_CODE.code).slice(1, 40));
    expect(code.at(-1)!.content).toMatch(/^The user wants this change: make the LED blink while I hold the button\nChange the program above for it\. Keep everything that isn't part of the change the same/);
    expect(code.at(-1)!.content).not.toContain("The parts or pins changed");
    expect(r.events.some((e) => e.detail === "same parts and wiring: only the code changes")).toBe(true);
  });

  it("starts from the user's edited code when asked", async () => {
    const { d, p, calls } = await start({ plan: [LED_BUTTON, BLINK_PLAN], code: [GOOD_CODE, BLINK_CODE] });
    const edited = GOOD_CODE.code.replace("# LED on GP16", "# my own comment");
    await reviseProject(d, p.id, "make the LED blink", { baseCode: edited });
    expect(calls.filter((c) => c.stage === "code")[1]!.messages.at(-2)!.content).toContain("my own comment");
  });

  it("a code change that never passes the checks leaves the project exactly as it was", async () => {
    const { d, p, calls } = await start({ plan: [LED_BUTTON, BLINK_PLAN], code: [GOOD_CODE, wrongPin] });
    const before = (await d.store.get(p.id))!;
    const r = await reviseProject(d, p.id, "make the LED blink");
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(5); // 1 for the project + 4 tries
    expect(r.state).toBe("READY");
    expect(r.build).toEqual(before.build);
    expect(r.plans).toEqual(before.plans);
    expect(r.title).toBe(before.title);
    expect(r.versions!.map((v) => v.n)).toEqual([1]);
    expect(r.changeError).toEqual({ request: "make the LED blink", message: "BreadPilot couldn't write code for this change that passes the checks after 4 tries, so your project was left as it was.", at: expect.any(String) });
  });

  it("other parts: the new plan waits for approval; approving builds it on the old layout (kept parts don't move)", async () => {
    const { d, p, calls } = await start({ plan: [LED_BUTTON, KNOB_PLAN], code: [GOOD_CODE, knobCode] });
    const waiting = await reviseProject(d, p.id, "add a knob that sets the blink speed");
    expect(waiting.state).toBe("AWAIT_APPROVAL");
    expect(waiting.plans.at(-1)).toMatchObject({ version: 2, approved: false, feedback: "add a knob that sets the blink speed" });
    expect(waiting.pendingChange).toEqual({ request: "add a knob that sets the blink speed", planCount: 1, before: { state: "READY", title: "Button LED" } });
    expect(waiting.build).toEqual(p.build); // the old build is still shown until it's approved
    expect(waiting.versions!.map((v) => v.n)).toEqual([1]);
    expect(calls.filter((c) => c.stage === "code")).toHaveLength(1);

    const done = await approvePlan(d, p.id);
    expect(done.state).toBe("READY");
    expect(done.pendingChange).toBeUndefined();
    const kept = (ref: string) => done.build!.blocks.find((b) => b.ref === ref);
    expect(kept("LED1")).toEqual(p.build!.blocks.find((b) => b.ref === "LED1"));
    expect(kept("BTN1")).toEqual(p.build!.blocks.find((b) => b.ref === "BTN1"));
    expect(kept("POT1")!.mode).toBe("adc");
    // The kept parts' wires are exactly the old ones.
    const wiresOf = (build: typeof done.build, refs: string[]) => build!.build.wires.filter((w) => refs.some((r) => w.to.label?.startsWith(`${r}.`) || w.from.label?.startsWith(`${r}.`)));
    expect(wiresOf(done.build, ["LED1", "R1", "BTN1"])).toEqual(wiresOf(p.build, ["LED1", "R1", "BTN1"]));
    const code = calls.filter((c) => c.stage === "code")[1]!.messages.at(-1)!.content;
    expect(code).toContain("The parts or pins changed: use exactly the pins listed above");
    expect(done.versions!.map((v) => [v.n, v.request ?? null])).toEqual([[1, null], [2, "add a knob that sets the blink speed"]]);
    // Steps for the change: only the knob; the full list is still there.
    const steps = done.build!.changeSteps!;
    expect(steps[0]!.kind).toBe("unplug");
    expect(steps.filter((s) => s.kind === "place-part").map((s) => s.partRef)).toEqual(["POT1"]);
    expect(steps.some((s) => s.kind.startsWith("remove"))).toBe(false);
    expect(done.build!.steps.filter((s) => s.kind === "place-part").map((s) => s.partRef)).toEqual(["R1", "LED1", "BTN1", "POT1"]);
    expect(done.build!.changeFrom).toEqual(p.build!.build); // the 3D view can show what's taken out
    expect(done.versions![1]!.parent).toBe(1);
    // Back to version 1 (it becomes current, no new number), then a change again: version 3, made
    // from version 1, with steps from version 1's board (the user's report, 11/11/2026).
    const back = await restoreProjectVersion(d, p.id, 1);
    expect([back.currentVersion, back.versions!.length, back.build!.changeSteps]).toEqual([1, 2, undefined]);
    await reviseProject(d, p.id, "add a knob that sets the blink speed");
    const third = await approvePlan(d, p.id);
    expect(third.versions!.map((v) => [v.n, v.parent ?? null])).toEqual([[1, null], [2, 1], [3, 1]]);
    expect(third.currentVersion).toBe(3);
    expect(third.build!.changeSteps!.filter((s) => s.kind === "place-part").map((s) => s.partRef)).toEqual(["POT1"]);
    expect(third.build!.changeSteps!.some((s) => s.kind.startsWith("remove"))).toBe(false);
  });

  it("a waiting change can be adjusted with feedback, or cancelled: the project goes back to how it was", async () => {
    const { d, p } = await start({ plan: [LED_BUTTON, KNOB_PLAN, KNOB_PLAN], code: [GOOD_CODE] });
    await reviseProject(d, p.id, "add a knob");
    const adjusted = await approvePlan(d, p.id, "use a knob on the left");
    expect(adjusted.state).toBe("AWAIT_APPROVAL");
    expect(adjusted.plans).toHaveLength(3);
    const back = await cancelChange(d, p.id);
    expect(back.state).toBe("READY");
    expect(back.plans).toEqual(p.plans);
    expect(back.title).toBe(p.title);
    expect(back.pendingChange).toBeUndefined();
    await expect(cancelChange(d, p.id)).rejects.toMatchObject({ status: 409 });
  });

  it("refuses unsupported parts, unfinished projects and OpenAI without a key; the request is checked by the rules first", async () => {
    const { d, p, calls } = await start({ plan: [LED_BUTTON], code: [GOOD_CODE] });
    await expect(reviseProject(d, p.id, "add a servo motor")).rejects.toMatchObject({ status: 400 });
    await expect(reviseProject(d, p.id, "x")).rejects.toMatchObject({ status: 400 });
    await expect(reviseProject(d, p.id, "make it blink", { llm: "openai" })).rejects.toMatchObject({ status: 400 });
    expect(calls.filter((c) => c.stage === "plan")).toHaveLength(1); // no LLM call for refused requests
    const vague = deps(fakeLlm({ intake: [intake("vague")], plan: [LED_BUTTON] }).llm);
    const waiting = await createProject(vague, "something with a light");
    await expect(reviseProject(vague, waiting.id, "make it blink")).rejects.toMatchObject({ status: 409 });
  });

  it("the change uses the model chosen now (the prompt bar's), and its version records it", async () => {
    const local = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const cloud = fakeLlm({ plan: [BLINK_PLAN], code: [BLINK_CODE] });
    const d = deps(local.llm, { cloudLlm: { ...cloud.llm, model: "gpt-6-luna" } });
    const p = await createProject(d, "LED on while I hold a button");
    const r = await reviseProject(d, p.id, "make the LED blink", { llm: "openai" });
    expect(r.llm).toBe("openai");
    expect(cloud.calls.map((c) => c.stage)).toEqual(["plan", "code"]);
    expect(r.versions!.map((v) => [v.llm, v.model])).toEqual([["local", "fake"], ["openai", "gpt-6-luna"]]);
  });

  it("a change cut short (the model is unreachable) leaves the project as it was, with the reason", async () => {
    let down = false;
    const fake = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [GOOD_CODE] });
    const flaky: LlmClient = { model: "fake", json: async (s, m, o) => (down ? Promise.reject(new Error("Ollama isn't answering")) : fake.llm.json(s, m, o)) };
    const d = deps(flaky);
    const p = await createProject(d, "LED on while I hold a button");
    down = true;
    const r = await reviseProject(d, p.id, "make the LED blink");
    expect(r.state).toBe("READY");
    expect(r.build).toEqual(p.build);
    expect(r.changeError!.message).toBe("The change was stopped: Ollama isn't answering");
  });

  it("adjusting a waiting change when the model is unreachable goes back to how it was (not FAILED)", async () => {
    let down = false;
    const fake = fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON, KNOB_PLAN], code: [GOOD_CODE] });
    const flaky: LlmClient = { model: "fake", json: async (s, m, o) => (down ? Promise.reject(new Error("Ollama isn't answering")) : fake.llm.json(s, m, o)) };
    const d = deps(flaky);
    const p = await createProject(d, "LED on while I hold a button");
    await reviseProject(d, p.id, "add a knob");
    down = true;
    const r = await approvePlan(d, p.id, "put the knob on the left");
    expect(r.state).toBe("READY");
    expect(r.plans).toEqual(p.plans);
    expect(r.pendingChange).toBeUndefined();
    expect(r.changeError).toMatchObject({ request: "add a knob", message: "The change was stopped: Ollama isn't answering" });
  });

  it("routes: /revise checks the body and answers with the project; /revise/cancel with nothing waiting is 409", async () => {
    const { d, p } = await start({ plan: [LED_BUTTON, BLINK_PLAN], code: [GOOD_CODE, BLINK_CODE] });
    const app = buildApp({ agent: d, health: { checkDb: async () => ({ status: "ok", detail: "" }), listModels: async () => [], llmModel: "m", embedModel: "e" } });
    expect((await app.inject({ method: "POST", url: `/api/projects/${p.id}/revise`, payload: {} })).statusCode).toBe(400);
    const ok = await app.inject({ method: "POST", url: `/api/projects/${p.id}/revise`, payload: { request: "make the LED blink" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().versions).toHaveLength(2);
    expect((await app.inject({ method: "POST", url: `/api/projects/${p.id}/revise/cancel` })).statusCode).toBe(409);
    await app.close();
  });
});

describe("the change test (M9 9.6)", () => {
  const blinkPlan = plan(LED_BUTTON.parts, { title: "Blinking button LED" });
  const blinkCode = { code: GOOD_CODE.code.replace("time.sleep(0.01)", "time.sleep(0.2)"), explanation: "Blinks." };
  const knobPlan = plan([...LED_BUTTON.parts, { kind: "pot", purpose: "speed" }]);
  const knobCode = (m: ChatMessage[]) => {
    const pot = /POT1 on GP(\d+)/.exec(m[1]!.content)![1];
    return { code: `from machine import Pin, ADC\nimport time\n\nled = Pin(16, Pin.OUT)\nbutton = Pin(18, Pin.IN, Pin.PULL_UP)\nknob = ADC(${pot})\n\nwhile True:\n    led.value(1 if button.value() == 0 else 0)\n    time.sleep(0.01 + knob.read_u16() / 65535)\n`, explanation: "Knob." };
  };

  it("'Remove the green LED' (failed on both models): only the green LED, its resistor and wires come out", async () => {
    const twoLeds = plan([{ kind: "led", purpose: "red", color: "red" }, { kind: "led", purpose: "green", color: "green" }, { kind: "button", purpose: "stop" }], { title: "Two LEDs" });
    const redOnly = plan([{ kind: "led", purpose: "red", color: "red" }, { kind: "button", purpose: "stop" }], { title: "One LED" });
    const codeFor = (m: ChatMessage[]) => {
      const pin = (ref: string) => new RegExp(`${ref} on GP(\\d+)`).exec(m[1]!.content)?.[1];
      const leds = ["LED1", "LED2"].filter((r) => pin(r));
      return {
        code: `from machine import Pin\nimport time\n\n${leds.map((r) => `${r.toLowerCase()} = Pin(${pin(r)}, Pin.OUT)`).join("\n")}\nbutton = Pin(${pin("BTN1")}, Pin.IN, Pin.PULL_UP)\n\nwhile True:\n    if button.value() == 0:\n${leds.map((r) => `        ${r.toLowerCase()}.toggle()`).join("\n")}\n    time.sleep(0.3)\n`,
        explanation: "Blinks.",
      };
    };
    const d = deps(fakeLlm({ intake: [intake("clear")], plan: [twoLeds, redOnly], code: [codeFor] }).llm);
    const r = await runChangeCase(d, { idea: "A red LED and a green LED that blink one after the other, and a button that stops and starts the blinking", change: "Remove the green LED: only the red one should blink", expect: { kind: "wiring", parts: { led: 1, button: 1 } } });
    expect(r).toMatchObject({ kind: "wiring", made: true, partsMatch: true, moved: [], codeOk: true, correct: true });
    expect(r.changeSteps.filter((x) => x.startsWith("remove-part")).sort()).toEqual(["remove-part LED2", "remove-part R2"]);
    expect(r.changeSteps.some((x) => x.startsWith("place-part"))).toBe(false);
  });

  it("a code-only change: right kind, made, parts kept, code passes → correct", async () => {
    const d = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON, blinkPlan], code: [GOOD_CODE, blinkCode] }).llm);
    const r = await runChangeCase(d, { idea: "LED while I hold a button", change: "make it blink", expect: { kind: "code", parts: { led: 1, button: 1 } } });
    expect(r).toMatchObject({ built: true, kind: "code", made: true, partsMatch: true, kept: 2, moved: [], codeOk: true, correct: true, changeSteps: [] });
    expect(r.codeBefore).toBe(GOOD_CODE.code);
    expect(r.codeAfter).toBe(blinkCode.code);
    expect(r.llmCallsChange).toBe(2); // plan + code
  });

  it("a wiring change is approved as it is and measured; a wrong expected kind or part count isn't correct", async () => {
    const d = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON, knobPlan], code: [GOOD_CODE, knobCode] }).llm);
    const r = await runChangeCase(d, { idea: "LED while I hold a button", change: "add a knob", expect: { kind: "wiring", parts: { led: 1, button: 1, pot: 1 } } });
    expect(r).toMatchObject({ kind: "wiring", made: true, partsMatch: true, kept: 2, moved: [], codeOk: true, correct: true });
    expect(r.changeSteps).toContain("place-part POT1");
    const d2 = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON, knobPlan], code: [GOOD_CODE, knobCode] }).llm);
    const wrong = await runChangeCase(d2, { idea: "LED while I hold a button", change: "add a knob", expect: { kind: "code", parts: { led: 1, button: 1 } } });
    expect(wrong).toMatchObject({ made: true, partsMatch: false, correct: false });
  });

  it("a change that couldn't be made is reported with the reason; the idea not building is reported too", async () => {
    const bad = { ...GOOD_CODE, code: GOOD_CODE.code.replace("Pin(16, Pin.OUT)", "Pin(5, Pin.OUT)") };
    const d = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON, blinkPlan], code: [GOOD_CODE, bad] }).llm);
    const r = await runChangeCase(d, { idea: "LED while I hold a button", change: "make it blink", expect: { kind: "code", parts: { led: 1, button: 1 } } });
    expect(r).toMatchObject({ built: true, made: false, correct: false });
    expect(r.changeError).toMatch(/couldn't write code for this change/);
    const never = deps(fakeLlm({ intake: [intake("clear")], plan: [LED_BUTTON], code: [bad] }).llm);
    const n = await runChangeCase(never, { idea: "LED while I hold a button", change: "make it blink", expect: { kind: "code", parts: { led: 1, button: 1 } } });
    expect(n).toMatchObject({ built: false, correct: false });
    expect(n.note).toMatch(/^the project from the idea ended HANDOFF/);
  });

  it("keptParts finds a part that moved; the table sums it up", () => {
    const led = { kind: "led", ref: "LED1", refs: ["LED1", "R1"], gpio: "GP16", mode: "out", rows: [24, 27], side: "R" };
    const a = [led] as never[];
    const b = [{ ...led, gpio: "GP2" }] as never[];
    expect(keptParts(a, a)).toEqual({ kept: 1, moved: [] });
    expect(keptParts(a, b)).toEqual({ kept: 0, moved: ["LED1"] });
    const row = changeTable("m", [
      { built: true, kind: "code", expectedKind: "code", made: true, partsMatch: true, kept: 2, moved: [], codeOk: true, correct: true, secondsChange: 4 } as never,
      { built: true, kind: "wiring", expectedKind: "wiring", made: false, partsMatch: false, kept: 1, moved: ["LED1"], codeOk: false, correct: false, secondsChange: 6 } as never,
    ]).split("\n")[2];
    expect(row).toBe("| m | 50% | 100% | 100% | 50% | 50% | 3/4 | 50% | 5.0 |");
  });
});
