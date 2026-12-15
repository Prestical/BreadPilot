// M22 U10d: Build mode on the Arduino Uno R3 in the page: new ideas go to the picked board, a project keeps its
// own, and the 3D table, steps, shopping list and texts follow that board. The Pico's stay as they were.
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSteps, layoutProject, PICO_2_W, resolveBuild, UNO_R3 } from "@breadpilot/circuit-core";
import { startProject } from "../src/projects/api";
import { partsNeeded } from "../src/projects/parts";
import { describeEvent } from "../src/projects/progress";
import { emptyResolved } from "../src/projects/view";
import { BOARD } from "../src/scene/coords";
import { buildScene, popupAnchor } from "../src/scene/model";
import { unoPos, unoSocketPos, UNO_SIZE } from "../src/scene/uno";
import { checkDraft, insertIndent } from "../src/steps/codeEdits";
import { endText } from "../src/steps/tryControls";
import { shownBoard } from "../src/store";

const uno = layoutProject([{ kind: "led", pin: "D3" }, { kind: "button" }], UNO_R3).build;
const steps = buildSteps(uno);
const resolved = resolveBuild(uno).resolved!;

describe("which board Build works with", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("sends the picked board with a new idea", async () => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ id: "x" }), { status: 202, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", f);
    await startProject("blink an LED", "rails", "local", UNO_R3.id);
    expect(JSON.parse(String(f.mock.calls[0]![1].body))).toEqual({ idea: "blink an LED", power: "rails", llm: "local", board: "arduino-uno-r3" });
  });

  it("shows an open project's own board, an example's Pico, else the picked one", () => {
    const agent = { project: { id: "p1", board: UNO_R3.id } } as never;
    expect(shownBoard({ source: { kind: "agent", id: "p1" }, agent }, PICO_2_W.id)).toBe(UNO_R3.id);
    expect(shownBoard({ source: { kind: "agent", id: "" }, agent }, PICO_2_W.id)).toBe(PICO_2_W.id);
    expect(shownBoard({ source: { kind: "demo", id: "x" }, agent }, UNO_R3.id)).toBe(PICO_2_W.id);
  });
});

describe("the build table with the Uno", () => {
  it("draws the Uno, and lights the socket a wire step is about", () => {
    expect(buildScene(emptyResolved(UNO_R3.id), [], [], 0).board).toBe(UNO_R3.id);
    const step = steps.find((s) => s.kind === "wire" && /D3/.test(s.text))!;
    const scene = buildScene(resolved, uno.wires, steps, step.index);
    const d3 = UNO_R3.pins.find((p) => p.name === "D3")!.phys;
    expect(scene.board).toBe(UNO_R3.id);
    expect(scene.highlights).toContain(`pin:${d3}`);
    expect(scene.focus).toContainEqual(unoSocketPos(d3));
    // The step that lays the Uno down looks at it.
    const place = steps.find((s) => s.kind === "place-pico")!;
    expect(buildScene(resolved, uno.wires, steps, place.index).focus!.length).toBeGreaterThan(0);
  });

  it("puts the step card past the Uno, and leaves the Pico's scene and card where they were", () => {
    const right = Math.max(unoPos(0, 0)[0], unoPos(0, UNO_SIZE.across)[0]);
    expect(popupAnchor([[0, 0, 0]], UNO_R3.id)![0]).toBeGreaterThan(right);
    expect(popupAnchor([[0, 0, 0]])![0]).toBe(BOARD.maxX + 3);
    const pico = layoutProject([{ kind: "led" }]).build;
    expect("board" in buildScene(resolveBuild(pico).resolved!, pico.wires, buildSteps(pico), 3)).toBe(false);
    expect("board" in buildScene(emptyResolved(), [], [], 0)).toBe(false);
  });
});

describe("the texts around an Uno project", () => {
  it("lists the Uno and its cable to buy", () => {
    const names = partsNeeded(uno).map((n) => n.name);
    expect(names[0]).toBe("Arduino Uno R3");
    expect(names.at(-1)).toMatch(/^USB data cable for the Uno/);
    expect(names.join(" ")).not.toMatch(/Pico/);
  });

  it("says Arduino C++ while it works, and names the Uno when a run ends", () => {
    const at = "2026-12-15T10:00:00Z";
    expect(describeEvent({ type: "stage", stage: "code", status: "start", at }, true).text).toBe("Writing Arduino C++…");
    expect(describeEvent({ type: "stage", stage: "code", status: "start", at }).text).toBe("Writing MicroPython…");
    expect(endText({ ended: "error", error: { type: "E", message: "m" } }, "Uno")).toMatch(/On the Uno it stops/);
  });

  it("checks an edited sketch with the Arduino checker, and Tab gives two spaces", () => {
    expect(checkDraft("void setup() {\n  pinMode(3, OUTPUT);\n  pinMode(2, INPUT_PULLUP);\n}\n\nvoid loop() {\n  digitalWrite(3, digitalRead(2) == LOW);\n}\n", uno).ok).toBe(true);
    expect(checkDraft("void setup() {\n  pinMode(7, OUTPUT);\n}\nvoid loop() {\n}\n", uno).issues.map((i) => i.code)).toContain("A001");
    expect(insertIndent("ab", 1, 1, 2)).toEqual({ text: "a  b", cursor: 3 });
  });
});

// Owner, 15/12/2026: "when entering build mode show the popup first"; the choice has its own button for all modes.
describe("entering Build and picking a board there", async () => {
  const { useApp } = await import("../src/store");
  const { useBoardChoice } = await import("../src/boardChoice");
  const app = useApp.getState;
  const choice = useBoardChoice.getState;
  const reset = (over: object = {}) => {
    useBoardChoice.setState({ board: PICO_2_W.id, pickerOpen: false });
    useApp.setState({ mode: "learn", source: { kind: "agent", id: "" }, agent: { ...app().agent, project: null, busy: false }, ...over });
  };
  const open = (board: string) => ({ source: { kind: "agent" as const, id: "p1" }, agent: { ...app().agent, project: { id: "p1", board } as never, busy: false } });

  it("asks for the board first each time, also from New project, but not while the AI works", () => {
    for (let i = 0; i < 2; i++) {
      reset();
      app().enterBuild();
      expect([app().mode, choice().pickerOpen]).toEqual(["build", true]);
    }
    reset();
    app().newProject();
    expect([app().mode, choice().pickerOpen]).toEqual(["build", true]);
    choice().closePicker();
    app().newProject(); // already in Build: the board has its own button
    expect(choice().pickerOpen).toBe(false);
    reset({ agent: { ...app().agent, busy: true } });
    app().enterBuild();
    expect(choice().pickerOpen).toBe(false);
    useApp.setState({ agent: { ...app().agent, busy: false } });
  });

  it("never changes a project's board: the same board keeps it open, the other one starts a new project", () => {
    reset({ mode: "build", ...open(PICO_2_W.id) });
    app().chooseBoard(PICO_2_W.id);
    expect(app().source).toEqual({ kind: "agent", id: "p1" });
    app().chooseBoard(UNO_R3.id);
    expect([app().source, app().agent.project, choice().board]).toEqual([{ kind: "agent", id: "" }, null, UNO_R3.id]);
    // In the Playground picking a board leaves Build's open project alone.
    reset({ mode: "playground", ...open(PICO_2_W.id) });
    app().chooseBoard(UNO_R3.id);
    expect(app().source).toEqual({ kind: "agent", id: "p1" });
  });
});

describe("the microcontroller button", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ModeSwitch } = await import("../src/ui/ModeSwitch");
  const { useBoardChoice } = await import("../src/boardChoice");
  const { useApp } = await import("../src/store");
  it("is left of the modes", () => {
    const html = renderToStaticMarkup(createElement(ModeSwitch));
    expect(html.indexOf("Microcontroller:")).toBeGreaterThan(-1);
    expect(html.indexOf("Microcontroller:")).toBeLessThan(html.indexOf("Learn"));
  });
  it("picks the board for every mode at once", () => {
    useApp.setState({ mode: "learn", source: { kind: "agent", id: "" }, agent: { ...useApp.getState().agent, project: null, busy: false } });
    useApp.getState().chooseBoard(UNO_R3.id);
    expect([useBoardChoice.getState().board, shownBoard(useApp.getState(), useBoardChoice.getState().board)]).toEqual([UNO_R3.id, UNO_R3.id]);
    useApp.getState().chooseBoard(PICO_2_W.id);
  });
});
