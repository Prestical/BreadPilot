// M20 20.4e: explain everything. Every part, wire, used Pico pin and code line of the courses has
// an answer, from the app's own data (build steps, board file, netlist).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COURSES, courseFrom, type CourseModel } from "../src/lessons/course";
import { codeLinks, explainLine, explainPart, explainPin, explainWire, linesOfPart } from "../src/tutorial/explain";

const dir = fileURLToPath(new URL("./fixtures/example-course/", import.meta.url));
const read = (f: string) => JSON.parse(readFileSync(dir + f, "utf8")) as unknown;
const EXAMPLE: CourseModel = courseFrom({ "x/course.json": read("course.json"), "x/01-every-page.lesson.json": read("01-every-page.lesson.json") });
// Course 1 where its files are (it ships in the app only), and the example course everywhere.
const courses = [...new Map([...COURSES, EXAMPLE].map((c) => [c.course.id, c])).values()];

describe.each(courses.map((c) => [c.course.id, c] as const))("%s: everything has an answer", (_, c) => {
  const lessons = c.lessons.map((l) => [l.lesson.id, l] as const);

  it.each(lessons)("%s: every part, wire and used pin", (_, lm) => {
    for (const [name, build] of Object.entries(lm.builds)) {
      if (lm.lesson.circuits?.[name]?.broken) continue;
      for (const p of build.parts) {
        const e = explainPart(build, p.ref);
        expect(e?.lines.length, `${name} ${p.ref}`).toBeGreaterThan(0);
        expect(e!.highlights.length).toBeGreaterThan(0);
      }
      build.wires.forEach((_, i) => expect(explainWire(build, i)?.lines.length, `${name} wire ${i}`).toBeGreaterThan(0));
      const pins = new Set(build.wires.flatMap((w) => [w.from, w.to]).flatMap((e) => (e.kind === "pico" ? [e.phys] : [])));
      expect(pins.size).toBeGreaterThan(0);
      for (const phys of pins) expect(explainPin(build, phys)?.lines.length, `${name} pin ${phys}`).toBeGreaterThan(0);
    }
  });

  it.each(lessons)("%s: every code line", (_, lm) => {
    for (const [name, code] of Object.entries(lm.lesson.code ?? {})) {
      const build = lm.builds[code.circuit]!;
      code.source.split("\n").forEach((text, i) => {
        if (!text.trim()) return;
        expect(explainLine(code.source, i + 1, build), `${name} line ${i + 1}: ${text}`).not.toBeNull();
      });
    }
  });
});

describe("code lines and parts point at each other", () => {
  const lm = EXAMPLE.lessons[0]!;
  const build = lm.builds.c1!;
  const blink = lm.lesson.code!.blink!.source;

  it("a line that names a pin, or a name made from it, controls the parts on that pin", () => {
    const links = codeLinks(blink, build);
    expect(links.get(4)).toEqual({ gpios: [16], parts: ["R1", "LED1"] });
    // `led.value(1)`: no pin number on the line, but `led` was made from Pin(16).
    expect(links.get(6)?.gpios).toEqual([16]);
    expect(links.has(7)).toBe(false); // time.sleep: no pin
  });

  it("clicking the LED finds its lines; a line lights its pin and the LED's holes", () => {
    expect(linesOfPart(blink, build, "LED1")).toEqual([4, 6, 8]);
    const e = explainLine(blink, 6, build)!;
    expect(e.lines.join(" ")).toMatch(/3\.3 V/);
    expect(e.lines.join(" ")).toMatch(/GP16 \(pin 21\): R1, LED1/);
    expect(e.highlights).toEqual(expect.arrayContaining(["pin:21", "30g", "31g"]));
  });

  it("a lesson's own note on a line comes first", () => {
    expect(explainLine(blink, 7, build, "Wait half a second.")!.lines).toEqual(["Wait half a second.", "Waits 0.5 seconds."]);
  });

  it("a part's answer is its build step's reason; a pin says its mode here and what is wired to it", () => {
    expect(explainPart(build, "LED1")!.lines[0]).toMatch(/only lets current flow one way/);
    // GND once, though the Pico has eight GND pins joined inside.
    expect(explainPart(build, "LED1")!.lines.at(-1)).toBe("Joined to GND.");
    expect(explainPart(build, "R1")!.lines.at(-1)).toBe("Joined to GP16 (pin 21).");
    const pin = explainPin(build, 21)!;
    expect(pin.title).toBe("Pin 21: GP16");
    expect(pin.lines.join(" ")).toMatch(/an output/);
    expect(pin.lines.join(" ")).toMatch(/Wired to R1, LED1/);
    expect(explainPin(build, 33)!.lines.join(" ")).toMatch(/LED1/);
  });

  it("nothing to say: a blank line, a line past the end, an unknown part", () => {
    expect(explainLine(blink, 3, build)).toBeNull();
    expect(explainLine(blink, 99, build)).toBeNull();
    expect(explainPart(build, "LED9")).toBeNull();
  });
});
