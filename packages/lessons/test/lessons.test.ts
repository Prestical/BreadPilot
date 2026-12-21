import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatWire, layoutProject, PICO_2_W } from "@breadpilot/circuit-core";
import { circuitBuild, fillText, lintCourse, lintLesson, LESSON_FORMAT, markupProblems, parseCourse, parseLesson, sameConnections, type Circuit, type LintDeps } from "../src/index";
import { readCourseFolder, SIM_DEPS } from "../src/files";

// LED + 330 Ω on GP16 (pin 21, row 20), cathode to GND (pin 33).
const LED: Circuit = {
  parts: [
    { ref: "R1", type: "resistor", legs: { a: "26h", b: "30h" }, props: { ohms: 330 } },
    { ref: "LED1", type: "led-5mm", legs: { anode: "30g", cathode: "31g" } },
  ],
  wires: ["#21(GP16) -> #26j(R1.a)", "#33(GND) -> #31j(LED1.cathode)"],
  gpioModes: { GP16: "out" },
};
// The same circuit one row further down the board.
const LED_MOVED: Circuit = {
  parts: [
    { ref: "R1", type: "resistor", legs: { a: "27h", b: "32h" }, props: { ohms: 330 } },
    { ref: "LED1", type: "led-5mm", legs: { anode: "32g", cathode: "33g" } },
  ],
  wires: ["#21(GP16) -> #27j(R1.a)", "#33(GND) -> #33j(LED1.cathode)"],
  gpioModes: { GP16: "out" },
};
// No resistor: the LED straight on the pin (E004).
const NO_RESISTOR: Circuit = {
  parts: [{ ref: "LED1", type: "led-5mm", legs: { anode: "30g", cathode: "31g" } }],
  wires: ["#21(GP16) -> #30j(LED1.anode)", "#33(GND) -> #31j(LED1.cathode)"],
  gpioModes: { GP16: "out" },
};
const BLINK = "from machine import Pin\nimport time\n\nled = Pin(16, Pin.OUT)\nwhile True:\n    led.value(1)\n    time.sleep(0.5)\n    led.value(0)\n    time.sleep(0.5)\n";

const COURSE = { format: 1, id: "test-course", version: "1.0.0", title: "Test", summary: "A test course.", board: "pico-2-w", language: "en", licence: "CC-BY-4.0", authors: ["Tests"], lessons: ["01-led"] };
const lesson = (pages: unknown[], extra: Record<string, unknown> = {}) => ({ id: "01-led", title: "LED", summary: "An LED.", minutes: 15, goals: { explain: ["Why the LED needs a resistor."], do: ["Wire an LED."] }, circuits: { c1: LED }, pages, ...extra });
const read = (over: Record<string, unknown> = {}) => ({ kind: "read", title: "A loop", points: ["A circuit is a **closed loop**.", "The resistor limits the current."], ...over });

async function lint(pages: unknown[], extra: Record<string, unknown> = {}, deps: LintDeps = {}, images = new Set<string>()) {
  return lintCourse({ course: COURSE, lessons: { "01-led": lesson(pages, extra) }, images }, deps);
}
const errors = (r: { issues: { severity: string; message: string }[] }) => r.issues.filter((i) => i.severity === "error").map((i) => i.message);
const warnings = (r: { issues: { severity: string; message: string }[] }) => r.issues.filter((i) => i.severity === "warning").map((i) => i.message);

describe("reading the files strictly", () => {
  it("reads a good course and lesson", () => {
    expect(parseCourse(COURSE).lessons).toEqual(["01-led"]);
    const l = parseLesson(lesson([read(), { kind: "build", circuit: "c1" }]));
    expect(l.pages.map((p) => p.kind)).toEqual(["read", "build"]);
  });

  it("names the place of an unknown field (a typo is an error, not ignored)", () => {
    expect(() => parseLesson(lesson([read({ pionts: [] })]))).toThrow(/pages\[0\]\.pionts: unknown field/);
    expect(() => parseCourse({ ...COURSE, licence: undefined })).toThrow(/course.json.licence: is missing/);
    const credit = { title: "A Book", by: "An Author", licence: "CC BY 4.0", url: "https://example.org/book" };
    expect(parseCourse({ ...COURSE, credits: [credit] }).credits).toEqual([credit]);
    expect(() => parseCourse({ ...COURSE, credits: [{ ...credit, url: "javascript:alert(1)" }] })).toThrow(/credits/);
  });

  it("refuses a newer format instead of guessing", () => {
    expect(() => parseCourse({ ...COURSE, format: LESSON_FORMAT + 1 })).toThrow(/needs a newer BreadPilot/);
  });

  it("checks page shapes: answer in range, stage needs, measure probes", () => {
    expect(() => parseLesson(lesson([{ kind: "predict", question: "?", choices: ["a", "b"], answer: 2 }]))).toThrow(/answer: must be between 0 and 1/);
    expect(() => parseLesson(lesson([{ kind: "code", code: "blink", stage: "make", task: "Make it." }]))).toThrow(/make stage needs checks/);
    expect(() => parseLesson(lesson([{ kind: "measure", circuit: "c1", quantity: "current", probes: ["30g", "31g"] }]))).toThrow(/current needs `through`/);
    expect(() => parseLesson(lesson([{ kind: "yourTurn", circuit: "c1", goal: "Wire it.", hints: ["x"], checks: {} }]))).toThrow(/give at least one check/);
    expect(() => parseLesson(lesson([{ kind: "unknown" }]))).toThrow(/unknown page kind/);
  });

  it("allows only image files by name, no paths", () => {
    expect(() => parseLesson(lesson([read({ image: { image: "../secret.png", alt: "x" } })]))).toThrow(/doesn't have the right form/);
    expect(() => parseLesson(lesson([read({ image: { image: "led.gif", alt: "x" } })]))).toThrow(/doesn't have the right form/);
  });
});

describe("the lesson linter", () => {
  it("passes a clean lesson and lists the empty image slot", async () => {
    const r = await lint([read({ image: { image: "led-legs.png", alt: "LED legs" } }), { kind: "build", circuit: "c1" }]);
    expect(errors(r)).toEqual([]);
    expect(r.emptyImages).toEqual(["01-led: led-legs.png"]);
    const drawn = await lint([read({ image: { image: "led-legs.png", alt: "LED legs" } })], {}, {}, new Set(["led-legs.png"]));
    expect(drawn.emptyImages).toEqual([]);
  });

  it("stops an unsafe circuit, and accepts it only when marked broken with the right code", async () => {
    expect(errors(await lint([read()], { circuits: { c1: LED, bad: NO_RESISTOR } })).join()).toMatch(/circuit bad.*E004|E004/);
    expect(errors(await lint([read()], { circuits: { c1: LED, bad: { ...NO_RESISTOR, broken: "E004" } } }))).toEqual([]);
    expect(errors(await lint([read()], { circuits: { c1: LED, bad: { ...NO_RESISTOR, broken: "E001" } } })).join()).toMatch(/marked broken with E001.*finds E004/);
  });

  it("a \"what's wrong here?\" circuit may fail with a warning, and a read page shows it on the table", async () => {
    // The LED turned round: safe, but dark (W009, a warning).
    const BACKWARDS: Circuit = { ...LED, parts: [LED.parts[0]!, { ref: "LED1", type: "led-5mm", legs: { anode: "31g", cathode: "30g" } }], wires: ["#21(GP16) -> #26j(R1.a)", "#33(GND) -> #31j(LED1.anode)"] };
    const page = read({ where: "table", circuit: "bad", show: ["LED1"] });
    expect(parseLesson(lesson([page], { circuits: { c1: LED, bad: { ...BACKWARDS, broken: "W009" } } })).pages[0]).toMatchObject({ circuit: "bad", where: "table" });
    expect(errors(await lint([page], { circuits: { c1: LED, bad: { ...BACKWARDS, broken: "W009" } } }))).toEqual([]);
    expect(errors(await lint([page], { circuits: { c1: LED, bad: { ...BACKWARDS, broken: "W003" } } })).join()).toMatch(/marked broken with W003.*finds W009/);
    expect(errors(await lint([read({ circuit: "nope" })])).join()).toMatch(/no circuit "nope"/);
  });

  it("reads troubleshooting lines on a real page and checks their text", async () => {
    const real = (troubleshoot: string[]) => ({ kind: "real", circuit: "c1", expect: ["The LED lights."], troubleshoot });
    expect(parseLesson(lesson([real(["Dark? Turn the LED round."])])).pages[0]).toMatchObject({ troubleshoot: ["Dark? Turn the LED round."] });
    expect(errors(await lint([real(["Check **this"])])).join()).toMatch(/\*\*/);
  });

  it("warns when more than five reading pages follow each other", async () => {
    const meet = { kind: "meet", part: "led-5mm" };
    expect(warnings(await lint([read(), read(), meet, read(), read()]))).toEqual([]);
    expect(warnings(await lint([read(), read(), meet, read(), read(), read(), { kind: "build", circuit: "c1" }])).join()).toMatch(/6 reading pages in a row/);
    expect(warnings(await lint([read(), read(), read(), { kind: "build", circuit: "c1" }, read(), read(), read()]))).toEqual([]);
  });

  it("checks references between pages", async () => {
    const e = errors(
      await lint([
        { kind: "build", circuit: "nope" },
        { kind: "explain", predict: "q1", question: "Why?", choices: ["a", "b"], answer: 0 },
        { kind: "predict", id: "q1", question: "?", choices: ["a", "b"], answer: 0, shownBy: "q1" },
        { kind: "run", code: "nothing" },
      ]),
    );
    expect(e).toEqual(expect.arrayContaining(['no circuit "nope"', 'predict: page "q1" must come before this one', 'shownBy: page "q1" must come after the prediction', 'no code "nothing"']));
  });

  it("checks what a page lights up", async () => {
    const e = errors(await lint([read({ show: ["LED1.anode", "30c", "pin:21", "GP16", "RR-:5", "LED9", "pin:41", "GP99", "nonsense"] })]));
    expect(e).toEqual(['"LED9": no part LED9 in the circuit "c1"', "no Pico pin 41", "no GP99 on this board", expect.stringMatching(/"nonsense" isn't a hole/)]);
  });

  it("warns (doesn't fail) on unbalanced read pages", async () => {
    const r = await lint([read({ points: ["One.", "Two.", "Three.", "Four.", "Five."] }), read({ points: ["x".repeat(200), "ok"] })]);
    expect(errors(r)).toEqual([]);
    expect(warnings(r)).toEqual([expect.stringMatching(/5 key points/), expect.stringMatching(/point 1 is 200 characters/)]);
  });

  it("checks code with the code checker and the simulator", async () => {
    const good = await lint([{ kind: "run", code: "blink" }], { code: { blink: { circuit: "c1", source: BLINK } } }, SIM_DEPS);
    expect(errors(good)).toEqual([]);
    const crash = BLINK.replace("led.value(1)", "led.value(1)\n    print(1 / 0)");
    const r = await lint([{ kind: "run", code: "blink" }], { code: { blink: { circuit: "c1", source: crash } } }, SIM_DEPS);
    expect(errors(r).join()).toMatch(/simulator S001/);
    const noImport = await lint([{ kind: "run", code: "blink" }], { code: { blink: { circuit: "c1", source: BLINK.replace("import time\n", "") } } });
    expect(errors(noImport).join()).toMatch(/C002/);
  }, 60_000);

  it("runs a program with its parts' drivers (the OLED's sh1106.py), as Build for Pico would", async () => {
    const { build } = layoutProject([{ kind: "oled", pin: "GP16" }]);
    const oled = { parts: build.parts, wires: build.wires.map(formatWire), gpioModes: build.gpioModes };
    const src = 'from machine import Pin, I2C\nfrom sh1106 import SH1106_I2C\n\ni2c = I2C(0, sda=Pin(16), scl=Pin(17), freq=400000)\noled = SH1106_I2C(128, 64, i2c)\noled.fill(0)\noled.text("Hi", 0, 0)\noled.show()\n';
    const r = await lint([{ kind: "run", code: "hi" }], { circuits: { c1: oled }, code: { hi: { circuit: "c1", source: src } } }, SIM_DEPS);
    expect(errors(r)).toEqual([]);
  }, 60_000);

  it("reports claims that don't hold or couldn't be checked", async () => {
    const deps: LintDeps = { behaviour: async (_c, _b, claims) => ({ findings: [], claims: claims.map((c, i) => ({ ...c, held: i === 0 ? false : null })) }) };
    const r = await lint([{ kind: "run", code: "blink" }], { code: { blink: { circuit: "c1", source: BLINK, claims: [{ when: "BTN1 pressed", then: "LED1 on" }, { when: "x", then: "y" }] } } }, deps);
    expect(errors(r)).toEqual(['claim "when BTN1 pressed, LED1 on" doesn\'t hold in the simulator']);
    expect(warnings(r)).toEqual(['claim "when x, y" couldn\'t be checked']);
  });

  it("checks lesson text: markup and values", async () => {
    const e = errors(await lint([read({ points: ["**open bold", "<b>html</b>", "{volts:LED1}", "{ohms:R9} and {pin:GP99}"] })], {}, SIM_DEPS));
    expect(e).toEqual(["a **bold** isn't closed", "HTML isn't allowed in lesson text", expect.stringMatching(/unknown value "\{volts:LED1\}"/), '{ohms:R9}: no resistor "R9" in the circuit', '{pin:GP99}: no GPIO "GP99"']);
  });

  it("finds missing lesson files, a wrong id and unlisted lessons", async () => {
    const r = await lintCourse({ course: { ...COURSE, lessons: ["01-led", "02-blink"] }, lessons: { "01-led": { ...lesson([read()]), id: "01-ledx" }, extra: lesson([read()]) }, images: new Set() });
    expect(r.issues.map((i) => `${i.where}: ${i.message}`)).toEqual(["01-led.lesson.json: its id is \"01-ledx\"; it must match the file name (\"01-led\")", "02-blink.lesson.json: is listed in course.json but the file is missing", "extra.lesson.json: isn't listed in course.json, so it isn't shown"]);
  });

  it("refuses a teacher PDF page whose file is missing", async () => {
    const pdf = { kind: "pdf", file: "week3.pdf", pages: [1, 2] };
    const r = await lintCourse({ course: COURSE, lessons: { "01-led": lesson([pdf]) }, images: new Set(), files: new Set() });
    expect(errors(r)).toEqual(['the file "week3.pdf" isn\'t in the course\'s files/ folder']);
  });
});

describe("text values come from the app", () => {
  const { build } = circuitBuild(LED, PICO_2_W.id);
  const ctx = { board: PICO_2_W, circuits: { c1: build! }, circuit: "c1", ledCurrents: SIM_DEPS.ledCurrents! };

  it("fills pins, resistor values and the solver's LED current", () => {
    const r = fillText("{gpio:21} is {pin:GP16}; {ohms:R1} gives {current:LED1}.", ctx);
    expect(r.errors).toEqual([]);
    expect(r.text).toMatch(/^GP16 is pin 21; 330 Ω gives \d\.\d mA\.$/);
    const ma = Number(/(\d\.\d) mA/.exec(r.text)![1]);
    expect(ma).toBeGreaterThan(2);
    expect(ma).toBeLessThan(5);
  });

  it("knows only bold and code marks", () => {
    expect(markupProblems("A **bold** word and `Pin(16)`.")).toEqual([]);
    expect(markupProblems("`open")).toEqual(["a `code` mark isn't closed"]);
  });
});

describe("same connections, wherever they are on the board", () => {
  const b = (c: Circuit) => circuitBuild(c, PICO_2_W.id).build!;

  it("the same circuit moved down the board is the same", () => {
    expect(sameConnections(b(LED_MOVED), b(LED)).same).toBe(true);
  });

  it("a different circuit says what's missing and what's extra", () => {
    const r = sameConnections(b(NO_RESISTOR), b(LED));
    expect(r.same).toBe(false);
    expect(r.missing.join()).toMatch(/R1\.a/);
    expect(r.extra.join()).toMatch(/GP16 \(pin 21\) – LED1\.anode|LED1\.anode – GP16 \(pin 21\)/);
  });
});

describe("built-in courses (data/lessons)", () => {
  const root = fileURLToPath(new URL("../../../data/lessons/", import.meta.url));
  const courses = readdirSync(root).filter((d) => existsSync(join(root, d, "course.json")));

  // Course 1 isn't in the repository (it ships in the app only): its checks run where its files are.
  const hasCourse1 = courses.includes("course-1");

  it.skipIf(!hasCourse1)("has course 1 with its lessons in order, from Lesson 1", () => {
    const c = parseCourse(readCourseFolder(join(root, "course-1")).course);
    expect(c.lessons[0]).toBe("01-led");
  });

  it.skipIf(!courses.length).each(courses.length ? courses : ["none"])("%s passes the linter with no errors", async (dir) => {
    const r = await lintCourse(readCourseFolder(join(root, dir)), SIM_DEPS);
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
  }, 120_000);

});

describe("lintLesson on its own (as the app will use it)", () => {
  it("reports an unknown board", async () => {
    const r = await lintLesson(parseLesson(lesson([read()])), { board: "nano-9000" });
    expect(r.issues[0]!.message).toBe('unknown board "nano-9000"');
  });
});
