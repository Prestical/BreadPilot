// M22 U10c: the Pico's handoff bundle, byte for byte, as it was before the bundle learned the Arduino Uno R3
// (golden file written first; PICO_HANDOFF_WRITE=1 rewrites it, only for a change meant for the Pico).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSteps, checkCode, layoutProject, PICO_2_W } from "@breadpilot/circuit-core";
import { handoffMarkdown } from "../src/agent/handoff";
import type { Project } from "../src/agent/project";

const GOLDEN = new URL("./fixtures/pico-handoff.json", import.meta.url);
const at = "2026-12-15T10:00:00Z";

function bundles(): string[] {
  const l = layoutProject([{ kind: "led" }, { kind: "button" }, { kind: "pot" }, { kind: "oled" }], PICO_2_W);
  const base: Project = { id: "x", idea: "a light\nwith a knob", board: PICO_2_W.id, title: "Light", state: "HANDOFF", plans: [], events: [], createdAt: at, updatedAt: at };
  const plan = { title: "Light", goal: "Shine.", behavior: ["It shines."], parts: [], questions: [], version: 1, approved: true };
  const build = (code?: string) => ({ build: l.build, blocks: l.blocks, steps: buildSteps(l.build), codeAttempts: 4, citations: ["doc p. 1"], ...(code ? { code, codeCheck: checkCode(code, l.build, PICO_2_W) } : {}) });
  return [
    base,
    { ...base, intake: { clarity: "unsupported" as const, title: "Light", goal: "Shine.", behaviors: ["It shines."], missing: [], unsupportedParts: ["a motor"] }, handoffReason: "It needs a motor." },
    { ...base, plans: [plan], build: build("from machine import Pin\nled = Pin(2, Pin.OUT)\n") },
    { ...base, plans: [plan], build: { ...build("x"), codeCheck: { ok: true, issues: [], used: {} } } },
    { ...base, plans: [plan], build: build() },
  ].map((p) => handoffMarkdown(p as Project));
}

describe("the Pico's handoff bundle", () => {
  it("is byte for byte the one from before the Uno", () => {
    const now = JSON.stringify(bundles(), null, 1);
    if (process.env.PICO_HANDOFF_WRITE === "1" || !existsSync(GOLDEN)) writeFileSync(GOLDEN, `${now}\n`);
    expect(now).toBe(readFileSync(GOLDEN, "utf8").trimEnd());
  });
});
