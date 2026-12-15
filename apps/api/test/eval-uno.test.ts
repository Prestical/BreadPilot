// M22 U10e: the Uno idea list is fair and checkable before any AI runs on it: the rules accept what should be
// built and refuse the rest, the parts fit, and every "must" is a sentence the simulator can decide on.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile, findToolchain } from "@breadpilot/arduino";
import { layoutProject, UNO_R3, type BlockRequest } from "@breadpilot/circuit-core";
import { runUnoProgram } from "@breadpilot/sim";
import { unoBehaviourCheck } from "../src/agent/behaviour";
import { codeMessages } from "../src/agent/prompts";
import { ledOrder, mustClaims, unoProblems, type UnoExpect } from "../src/agent/eval-uno";
import { analyzeIdea, boardLimits } from "../src/agent/requirements";
import { layoutForBuild, ledsInIdeaOrder, pinsAsAsked } from "../src/agent/sketch";

interface Case { idea: string; expect: { clarity: string; parts?: Record<string, number> } & UnoExpect }
const load = (file: string) => readFileSync(new URL(`../../../data/eval/${file}`, import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Case);
const main = load("agent-uno.jsonl");
const cases = [...main, ...load("agent-uno-holdout.jsonl")];
const refused = (idea: string) => {
  const r = analyzeIdea(idea, UNO_R3);
  return r.unsupported.length > 0 || boardLimits(idea, r, UNO_R3).length > 0;
};
const led = (color: string): BlockRequest => ({ kind: "led", props: { color } });
const buildOf = (c: Case) => {
  const named = c.expect.must?.flatMap((m) => [...`${m.when} ${m.then}`.matchAll(/\{(red|yellow|green|blue|white)\}/g)].map((x) => x[1]!)) ?? [];
  const colors = c.expect.leds ?? [...new Set(named)];
  const r = Object.entries(c.expect.parts ?? {}).flatMap(([kind, n]) => Array.from({ length: n }, (_, i) => (kind === "led" ? led(colors[i] ?? "red") : { kind })));
  return layoutForBuild(ledsInIdeaOrder(r, c.idea, UNO_R3), UNO_R3, {}).build;
};

describe("the Uno idea list", () => {
  it("has about 20 ideas to build and 5 to refuse, and the rules agree on which is which", () => {
    expect(main.filter((c) => c.expect.clarity !== "unsupported").length).toBeGreaterThanOrEqual(20);
    expect(main.filter((c) => c.expect.clarity === "unsupported")).toHaveLength(5);
    for (const c of cases) expect(refused(c.idea), c.idea).toBe(c.expect.clarity === "unsupported");
  });

  it("refuses warmth said without the word temperature, and nothing that only sounds like it", () => {
    for (const i of ["Light a red LED when the room is warmer than 25 degrees", "blink an LED when it gets too hot", "a green LED below 20 °C"]) expect(refused(i), i).toBe(true);
    for (const i of ["fade a warm white LED", "light an LED when the knob is turned 90 degrees", "an LED with a cool blue colour"]) expect(refused(i), i).toBe(false);
  });

  it("asks only for parts that fit, with the LEDs in the idea's order", () => {
    for (const c of cases.filter((x) => x.expect.parts)) {
      const build = buildOf(c);
      if (c.expect.leds) expect(ledOrder(build), c.idea).toEqual(c.expect.leds);
    }
  });

  const tc = findToolchain();
  it.skipIf(!tc)(`has only checks the simulator can decide, and a program that does nothing passes no idea${tc ? "" : " (skipped: no toolchain)"}`, async () => {
    const hex = (await compile("void setup() {}\nvoid loop() {}\n")).hex!;
    for (const c of cases.filter((x) => x.expect.must)) {
      const build = buildOf(c);
      const r = await unoBehaviourCheck(hex, "", build, mustClaims(c.expect.must!, build));
      expect(r.claims!.every((x) => x.held !== null), c.idea).toBe(true);
      expect(r.claims!.some((x) => x.held === false), c.idea).toBe(true);
    }
  }, 180_000);

  it.skipIf(!tc)("calls a right traffic light right, and names what a wrong one does", async () => {
    const c = cases.find((x) => /traffic light/.test(x.idea))!;
    const build = buildOf(c);
    const sketch = (yellow: number) => `void setup() {\n  pinMode(3, OUTPUT);\n  pinMode(5, OUTPUT);\n  pinMode(6, OUTPUT);\n}\nvoid on(int p, int ms) {\n  digitalWrite(p, HIGH);\n  delay(ms);\n  digitalWrite(p, LOW);\n}\nvoid loop() {\n  on(3, 5000);\n  on(6, 5000);\n  on(5, ${yellow});\n}\n`;
    const judge = async (src: string) => {
      const r = await unoBehaviourCheck((await compile(src)).hex!, src, build, mustClaims(c.expect.must!, build));
      return unoProblems(c.expect, build, ["D3", "D5", "D6"], { claims: r.claims!, findings: r.findings });
    };
    expect(await judge(sketch(2000))).toEqual([]);
    expect(await judge(sketch(1000))).toEqual(["doesn't do: when running, LED2 on for 2 s"]);
  }, 120_000);
});

describe("LEDs sit in the idea's order", () => {
  const colors = (idea: string, plan: string[], board = UNO_R3) => ledsInIdeaOrder(plan.map(led), idea, board).map((r) => r.props!.color);
  it("not in the order they light up (owner, 15/12/2026: a traffic light came out red, green, yellow)", () => {
    expect(colors("A traffic light with a red, a yellow and a green LED: red for 5 s, green for 5 s, yellow for 2 s", ["red", "green", "yellow"])).toEqual(["red", "yellow", "green"]);
    expect(colors("make a traffic light", ["green", "red", "yellow"])).toEqual(["red", "yellow", "green"]);
    expect(colors("blink a green LED and then a red one", ["red", "green"])).toEqual(["green", "red"]);
  });
  it("leaves what the idea doesn't name, the other parts and the Pico alone", async () => {
    expect(colors("two LEDs", ["red", "green"])).toEqual(["red", "green"]);
    const mixed: BlockRequest[] = [led("green"), { kind: "button" }, led("red")];
    expect(ledsInIdeaOrder(mixed, "red and green LEDs and a button", UNO_R3).map((r) => r.props?.color ?? r.kind)).toEqual(["red", "button", "green"]);
    const { PICO_2_W } = await import("@breadpilot/circuit-core");
    expect(colors("make a traffic light", ["green", "red", "yellow"], PICO_2_W)).toEqual(["green", "red", "yellow"]);
    expect(layoutProject([led("red")], UNO_R3).blocks).toHaveLength(1);
  });
});

describe("pins the idea names", () => {
  const kinds = (...k: string[]): BlockRequest[] => k.map((kind) => ({ kind }));
  const put = (idea: string, r: BlockRequest[]) => pinsAsAsked(r, idea, analyzeIdea(idea, UNO_R3).pins, UNO_R3).map((x) => x.pin ?? "-");
  it("are used when the plan left them out", () => {
    expect(put("An LED on pin 9 that blinks", kinds("led"))).toEqual(["D9"]);
    expect(put("a button on pin 7 and an LED on D10", kinds("led", "button"))).toEqual(["D10", "D7"]);
    expect(put("LEDs on pin 5 and pin 6", kinds("led", "led"))).toEqual(["D5", "D6"]);
    expect(put("dim an LED on pin 9 with a knob on A2", kinds("led", "pot"))).toEqual(["D9", "A2"]);
  });
  it("are left alone when refused, when they are the board's own LED, or when the plan set them", () => {
    expect(put("blink an LED but don't use pin 9", kinds("led"))).toEqual(["-"]);
    expect(put("blink the built-in LED on pin 13 and a red LED", kinds("led"))).toEqual(["-"]);
    expect(put("An LED on pin 9", [{ kind: "led", pin: "D9" }, { kind: "led" }])).toEqual(["D9", "-"]);
  });
});

describe("the published results (docs/results/arduino-uno-r3.md)", () => {
  it("give the same numbers as the published data", () => {
    const at = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
    const page = at("docs/results/arduino-uno-r3.md");
    const runs = (JSON.parse(at("data/eval/results/arduino-uno-r3.json")) as { runs: { results: { automaticPass: boolean; verdict: string }[] }[] }).runs;
    const rows = [...page.matchAll(/\| (\d+) of (\d+) \| \**(\d+) of (\d+)\** \|/g)].map((m) => m.slice(1).map(Number));
    expect(rows).toEqual(runs.map(({ results: r }) => [r.filter((x) => x.automaticPass).length, r.length, r.filter((x) => x.verdict === "right").length, r.length]));
  });
});

describe("one press counts once on a real button", () => {
  // Two presses whose contacts bounce: open and closed again several times within 5 ms, at the press and the release.
  const press = (at: number, until: number): [number, number][] => [[at, 1], [at + 1000, 0], [at + 2000, 1], [at + 3500, 0], [at + 5000, 1], [until, 0], [until + 1500, 1], [until + 3000, 0]];
  const count = async (body: string) => {
    const build = layoutProject([{ kind: "led", pin: "D3" }, { kind: "button", pin: "D2" }], UNO_R3).build;
    const src = `int last = HIGH;\nbool on = false;\nvoid setup() {\n  pinMode(3, OUTPUT);\n  pinMode(2, INPUT_PULLUP);\n}\nvoid loop() {\n  int now = digitalRead(2);\n${body}}\n`;
    const r = await runUnoProgram({ hex: (await compile(src)).hex!, circuit: build, scenario: { switches: { BTN1: [[0, 0], ...press(1_000_000, 1_200_000), ...press(2_000_000, 2_200_000)] }, pots: {}, sensors: {} }, virtualSeconds: 3 });
    return r.events.filter((e) => e.kind === "led" && e.a === "LED1" && e.t > 500_000).length;
  };
  const flip = "    if (now == LOW) {\n      on = !on;\n      digitalWrite(3, on ? HIGH : LOW);\n    }\n    last = now;\n";
  it.skipIf(!findToolchain())("with the wait the sketch rules ask for; without it the bounce counts too", async () => {
    expect(await count(`  if (now != last) {\n${flip}    delay(30);\n  }\n`)).toBe(2);
    expect(await count(`  if (now != last) {\n${flip}  }\n`)).toBeGreaterThan(2);
  }, 60_000);
  it("is in the sketch rules", () => {
    const plan = { title: "t", goal: "g", behavior: ["b"], parts: [], questions: [] };
    expect(codeMessages(plan, "pins", "", undefined, false, [], undefined, undefined, UNO_R3)[0]!.content).toMatch(/contacts bounce.*delay\(30\) after every change/);
  });
});
