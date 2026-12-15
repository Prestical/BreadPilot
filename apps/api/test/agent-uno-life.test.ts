// M22 U10c: an Arduino Uno R3 project after its first build: the power switch, changes, versions, the handoff
// bundle, and saving to a file and opening it again. A scripted model answers; the rest is the real code
// (the compiler is scripted: its "program" names the sketch it was made from).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as z from "zod/v4";
import { LayoutError, layoutProject, UNO_R3 } from "@breadpilot/circuit-core";
import { handoffMarkdown } from "../src/agent/handoff";
import { type ChatMessage, type LlmClient } from "../src/agent/llm";
import { approvePlan, createProject, restoreProjectVersion, reviseProject, setPower, type AgentDeps } from "../src/agent/pipeline";
import { memoryStore, type Project } from "../src/agent/project";
import { analyzeIdea, boardLimits } from "../src/agent/requirements";
import { IntakeSchema, PlanSchema, type Plan } from "../src/agent/schemas";
import { layoutForBuild } from "../src/agent/sketch";
import { exportFile, importProject } from "../src/agent/transfer";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const hexOf = (code: string) => `:${sha(code)}\n:00000001FF\n`;

function world(plans: Plan["parts"][], codes: string[]) {
  const seen: ChatMessage[][] = [];
  let plan = 0;
  let code = 0;
  const next = <T,>(list: T[], i: number) => list[Math.min(i, list.length - 1)]!;
  const llm: LlmClient = {
    model: "fake",
    async json<T>(schema: z.ZodType<T>, messages: ChatMessage[]) {
      const which = schema as unknown;
      let reply: unknown;
      if (which === IntakeSchema) reply = { clarity: "clear", title: "Uno light", goal: "Shine.", behaviors: ["It shines."], missing: [], unsupportedParts: [] };
      else if (which === PlanSchema) reply = { title: "Uno light", goal: "Shine.", behavior: ["It shines."], parts: next(plans, plan++), questions: [] };
      else {
        seen.push(messages);
        reply = { code: next(codes, code++), explanation: "It blinks." };
      }
      return { data: schema.parse(reply), ms: 1, attempts: 1, usage: { input: 1, output: 1, reasoning: 0 } };
    },
  };
  let blocked: string | null = null;
  const deps: AgentDeps = { llm, store: memoryStore(), arduino: { blocked: async () => blocked, compile: async (c) => ({ ok: true, hex: hexOf(c), problems: [], ms: 1 }) } };
  return { deps, seen, block: (why: string | null) => (blocked = why) };
}
const blink = (pin: number, ms = 500) => `void setup() {\n  pinMode(${pin}, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(${pin}, HIGH);\n  delay(${ms});\n  digitalWrite(${pin}, LOW);\n  delay(${ms});\n}\n`;
const LED: Plan["parts"] = [{ kind: "led", purpose: "light", color: "red" }];
const LED2: Plan["parts"] = [...LED, { kind: "led", purpose: "second", color: "green" }];
const ready = async (w: ReturnType<typeof world>, opts = {}) => {
  const p = await createProject(w.deps, "blink an LED", UNO_R3.id, opts);
  expect([p.state, p.failure, p.handoffReason]).toEqual(["READY", undefined, undefined]);
  return p;
};

describe("power wiring on the Uno", () => {
  it("is always the rails: a remembered 'direct' choice isn't used, and the switch is refused in words", async () => {
    const w = world([LED], [blink(3)]);
    const p = await ready(w, { power: "direct" });
    expect(p.power).toBe("rails");
    const saved = structuredClone(await w.deps.store.get(p.id));
    await expect(setPower(w.deps, p.id, "direct")).rejects.toMatchObject({ status: 400, message: "The Arduino Uno R3 is wired with the breadboard rails only, so there is no other power wiring to switch to." });
    expect(await w.deps.store.get(p.id)).toEqual(saved);
    expect((await setPower(w.deps, p.id, "rails")).build!.program).toEqual(saved!.build!.program);
  });
});

describe("changing an Uno project", () => {
  it("changes only the sketch when the parts stay, and recompiles it", async () => {
    const w = world([LED], [blink(3), blink(3, 100)]);
    const p = await ready(w);
    const wiring = structuredClone(p.build!.build);
    const q = await reviseProject(w.deps, p.id, "make it blink faster");
    expect([q.state, q.changeError, q.versions!.length]).toEqual(["READY", undefined, 2]);
    expect(q.build!.build).toEqual(wiring);
    expect(q.build!.program).toEqual({ hex: hexOf(blink(3, 100)), sourceSha256: sha(blink(3, 100)) });
    const prompt = w.seen[1]!.map((m) => m.content).join("\n");
    expect(prompt).toContain("You write Arduino C++");
    expect(prompt).toContain("make it blink faster");
    expect(prompt).not.toMatch(/MicroPython|Pico/);
    // Going back brings the old sketch with its own program.
    const back = await restoreProjectVersion(w.deps, p.id, 1);
    expect(back.build!.program!.sourceSha256).toBe(sha(blink(3)));
    expect(back.build!.code).toBe(blink(3));
  });

  it("adds a part next to the ones that stay where they are", async () => {
    const both = blink(3).replace("pinMode(3, OUTPUT);", "pinMode(3, OUTPUT);\n  pinMode(5, OUTPUT);\n  digitalWrite(5, HIGH);");
    const w = world([LED, LED2], [blink(3), both]);
    const p = await ready(w);
    const first = structuredClone(p.build!.build.parts);
    let q = await reviseProject(w.deps, p.id, "add a green LED that stays on");
    expect(q.state).toBe("AWAIT_APPROVAL");
    q = await approvePlan(w.deps, p.id);
    expect([q.state, q.changeError]).toEqual(["READY", undefined]);
    expect(q.build!.blocks.map((b) => b.gpio)).toEqual(["D3", "D5"]);
    for (const part of first) expect(q.build!.build.parts).toContainEqual(part);
    expect(q.build!.changeSteps!.length).toBeGreaterThan(0);
  });

  it("refuses a change the Uno can't do, or one no compiler can build, and leaves the project alone", async () => {
    const w = world([LED], [blink(3)]);
    const p = await ready(w);
    const saved = structuredClone(await w.deps.store.get(p.id));
    await expect(reviseProject(w.deps, p.id, "add a buzzer that beeps")).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/buzzer.*can't do on the Arduino Uno R3 yet/) });
    await expect(reviseProject(w.deps, p.id, "control it over Wi-Fi")).rejects.toMatchObject({ status: 400 });
    w.block("this Mac needs Rosetta 2");
    await expect(reviseProject(w.deps, p.id, "make it blink faster")).rejects.toMatchObject({ status: 503, message: "this Mac needs Rosetta 2" });
    expect(await w.deps.store.get(p.id)).toEqual(saved);
    expect(w.seen).toHaveLength(1);
  });

  it("keeps the working sketch and its program when a change can't be made", async () => {
    const w = world([LED], [blink(3), blink(7)]); // the changed sketch uses a pin with nothing on it
    const p = await ready(w);
    const program = structuredClone(p.build!.program);
    const q = await reviseProject(w.deps, p.id, "make it blink faster");
    expect(q.state).toBe("READY");
    expect(q.changeError!.message).toMatch(/left as it was/);
    expect([q.build!.code, q.build!.program]).toEqual([blink(3), program]);
  });
});

describe("what the Uno is refused for", () => {
  const limits = (idea: string) => boardLimits(idea, analyzeIdea(idea, UNO_R3), UNO_R3);
  it("needs a network that's really asked for", () => {
    for (const idea of ["send it to my phone", "a web server that switches an LED", "log the button to the internet", "blink when Bluetooth connects"]) expect(limits(idea), idea).toHaveLength(1);
    for (const idea of ["an LED that flashes like a phone ringing", "blink an LED, no Wi-Fi needed", "a button and an LED without Wi-Fi or Bluetooth", "an on-air sign with an LED for my online class"]) expect(limits(idea), idea).toEqual([]);
  });

  it("includes projects too big to wire cleanly, as before the LEDs got dimmable pins", () => {
    const many = [...Array(7).fill({ kind: "led" }), ...Array(3).fill({ kind: "button" }), ...Array(3).fill({ kind: "pot" })];
    expect(() => layoutProject(many, UNO_R3)).toThrow(LayoutError);
    expect(() => layoutForBuild(many, UNO_R3, {})).toThrow(LayoutError);
    expect(layoutForBuild([{ kind: "led" }, { kind: "pot" }], UNO_R3, {}).blocks.map((b) => b.gpio)).toEqual(["D3", "A0"]);
  });
});

describe("the Uno's handoff bundle", () => {
  it("speaks Arduino: the board's limits, pins by name, a C++ sketch, no Pico", async () => {
    const parts: Plan["parts"] = [...LED, { kind: "button", purpose: "x" }, { kind: "pot", purpose: "y" }];
    const w = world([parts], [blink(7)]);
    const p = await createProject(w.deps, "an LED with a button and a knob", UNO_R3.id);
    expect(p.state).toBe("HANDOFF");
    const md = handoffMarkdown(p);
    expect(md).toContain("**Board:** Arduino Uno R3, Arduino C++, 5 V logic. Never put more than 5 V or less than 0 V on a pin; at most 20 mA per pin.");
    expect(md).toContain("| Pin | Part | Mode | Arduino C++ |");
    expect(md).toMatch(/\| D3 \| .*LED1.* \| .* \| `pinMode\(3, OUTPUT\); digitalWrite\(3, HIGH\)` \|/);
    expect(md).toMatch(/\| D2 \| .*BTN1.*INPUT_PULLUP/);
    expect(md).toMatch(/\| A0 \| .*POT1.*analogRead\(A0\)/);
    expect(md).toContain("```cpp");
    expect(md).toContain("Write a complete Arduino C++ sketch for the Arduino Uno R3");
    expect(md).not.toMatch(/Pico|MicroPython|3\.3 V logic|GPIO|\{\w+\}|python/);
  });

  it("describes an idea the Uno was refused for, with what it doesn't have", async () => {
    const w = world([LED], [blink(3)]);
    const p = await createProject(w.deps, "show a message on a 16x2 LCD", UNO_R3.id);
    expect(p.handoffReason).toMatch(/^This project needs a display, which BreadPilot can't do on the Arduino Uno R3 yet/);
    expect(handoffMarkdown(p)).toMatch(/write the Arduino C\+\+ sketch.*has neither, so say which board/);
  });
});

describe("an Uno project in a file", () => {
  const opts = { id: "44444444-4444-4444-8444-444444444444", now: "2026-12-15T12:00:00Z" };
  const derived = ({ id: _i, updatedAt: _u, ...p }: Project) => p;

  it("comes back unchanged, without the compiled program in the file", async () => {
    const w = world([LED], [blink(3), blink(3, 100)]);
    const p0 = await ready(w);
    const p = await reviseProject(w.deps, p0.id, "make it blink faster");
    const file = JSON.stringify(exportFile(p, opts.now, "0.6.0"));
    expect(file).not.toContain(":00000001FF");
    expect(p.build!.program).toBeDefined(); // the project itself keeps it
    const q = importProject(JSON.parse(file), opts);
    const { program: _p, ...build } = p.build!;
    expect(derived(q)).toEqual(JSON.parse(JSON.stringify(derived({ ...p, build, versions: p.versions!.map(({ build: b, ...v }) => { const { program: _x, ...rest } = b!; return { ...v, build: rest }; }) }))));
    expect(q.build!.codeCheck!.ok).toBe(true);
  });

  it("never takes a program from a file, checks the sketch again, and keeps the rails", async () => {
    const p = await ready(world([LED], [blink(3)]));
    const file = JSON.parse(JSON.stringify(exportFile(p, opts.now)));
    file.project.build.program = { hex: ":evil", sourceSha256: sha(blink(3)) };
    file.project.versions[0].build.program = file.project.build.program;
    file.project.build.code = blink(7);
    file.project.build.codeCheck = { ok: true, issues: [], used: {} };
    file.project.power = "direct";
    const q = importProject(file, opts);
    expect(JSON.stringify(q)).not.toContain(":evil");
    expect(q.power).toBe("rails");
    expect(q.build!.codeCheck!.ok).toBe(false);
    expect(q.build!.codeCheck!.issues.map((i) => i.code)).toContain("A001");
  });
});
