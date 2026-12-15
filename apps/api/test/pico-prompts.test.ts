// M22 U10: the Pico's AI prompts and rule texts, byte for byte, so teaching the pipeline the Arduino Uno R3
// changes nothing the Pico's projects see. The golden file was written before U10a's changes
// (PICO_PROMPTS_WRITE=1 rewrites it: only for a change meant for the Pico).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layoutProject, PICO_2_W } from "@breadpilot/circuit-core";
import { codeMessages, importBlock, intakeMessages, pinTable, planMessages } from "../src/agent/prompts";
import { analyzeIdea, planProblems, unsupportedMessage } from "../src/agent/requirements";
import { normalizePlan, type Intake, type Plan } from "../src/agent/schemas";

const GOLDEN = new URL("./fixtures/pico-prompts.json", import.meta.url);

const intake: Intake = { clarity: "clear", title: "Button LED", goal: "Light an LED while a button is pressed.", behaviors: ["Pressed: on."], missing: [], unsupportedParts: [] };
const plan: Plan = { title: "Button LED", goal: "Light an LED while a button is pressed.", behavior: ["Pressed: on."], parts: [{ kind: "led", purpose: "light", color: "red" }, { kind: "button", purpose: "input", pin: "GP15" }], questions: [] };

function outputs(): Record<string, unknown> {
  const layout = layoutProject([{ kind: "led" }, { kind: "button" }, { kind: "pot" }], PICO_2_W);
  const pins = pinTable(layout.blocks, { LED1: "red" });
  const ideas = ["blink an LED on GP15 every second", "a knob dims the LED, pin 21", "use the onboard LED of the Pico", "make a weather station with an LCD"];
  return {
    intake: intakeMessages("make an LED blink when I press a button"),
    plan: planMessages("led and button", intake),
    planFix: planMessages("led and button", intake, { previous: plan, fixError: "too many LEDs", feedback: "use a green LED" }),
    pins,
    noPins: pinTable([], {}),
    imports: importBlock(layout.blocks, true),
    code: codeMessages(plan, pins, "[ref]\ntext", { code: "x", problems: ["p"] }, true, importBlock(layout.blocks), { code: "y", request: "faster", rewired: true }, { when: ["BTN1 pressed"], then: ["LED1 on"] }),
    requirements: ideas.map((i) => analyzeIdea(i, PICO_2_W)),
    normalized: normalizePlan(plan, ["GP15"]),
    problems: planProblems({ ...plan, parts: [] }, analyzeIdea("two LEDs and a button", PICO_2_W)),
    unsupported: unsupportedMessage(["an LCD"]),
  };
}

describe("the Pico's prompts and rule texts", () => {
  it("are byte for byte the ones from before the Uno came to Build mode", () => {
    const now = JSON.stringify(outputs(), null, 1);
    if (process.env.PICO_PROMPTS_WRITE === "1" || !existsSync(GOLDEN)) {
      mkdirSync(new URL("./fixtures/", import.meta.url), { recursive: true });
      writeFileSync(GOLDEN, `${now}\n`);
    }
    expect(now).toBe(readFileSync(GOLDEN, "utf8").trimEnd());
  });
});
