// M22 U9a: an Arduino Uno R3 course through the linter. The fixture (test/fixtures/uno-course, written for
// these tests only) passes; each planted mistake is found: a missing or out-of-date precompiled program, code
// the C++ checker refuses, a claim the AVR simulator doesn't see, Pico names on the Uno. The fixture's .hex is
// rebuilt byte for byte when the toolchain is installed.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkManifest, findToolchain } from "@breadpilot/arduino";
import { readCourseFolder, SIM_DEPS } from "../src/files";
import { lintCourse, type CourseFiles } from "../src/lint";

const DIR = fileURLToPath(new URL("./fixtures/uno-course/", import.meta.url));
const fresh = (): CourseFiles => structuredClone(readCourseFolder(DIR));
type Raw = { code: Record<string, { source: string; claims?: unknown[] }>; pages: Record<string, unknown>[] };
const lessonOf = (f: CourseFiles) => f.lessons.press as Raw;
const errors = async (f: CourseFiles) => (await lintCourse(f, SIM_DEPS)).issues.filter((i) => i.severity === "error").map((i) => `${i.where}: ${i.message}`);

describe("an Arduino Uno R3 course in the linter", () => {
  it("passes when its circuit, C++ code, precompiled program and claims all agree", async () => {
    const r = await lintCourse(fresh(), SIM_DEPS);
    expect(r.issues).toEqual([]);
    expect(r.lessons).toHaveLength(1);
  }, 60_000);

  it("fails without the precompiled program, and when the code changed after it was made", async () => {
    const none = fresh();
    delete (none.hex as Record<string, string>)["press--press.hex"];
    expect(await errors(none)).toEqual(["press › code press: no precompiled program hex/press--press.hex (run npm run gen:lesson-hex -- <course folder>)"]);

    const changed = fresh();
    lessonOf(changed).code.press!.source = lessonOf(changed).code.press!.source.replace("digitalWrite(LED, HIGH);", "digitalWrite(LED, HIGH); // on");
    expect(await errors(changed)).toEqual(["press › code press: hex/press--press.hex was made from older code (run npm run gen:lesson-hex -- <course folder>)"]);

    const swapped = fresh();
    (swapped.hex as Record<string, string>)["press--press.hex"] = ":00000001FF\n";
    expect(await errors(swapped)).toEqual(["press › code press: hex/press--press.hex isn't the file the manifest lists (run npm run gen:lesson-hex -- <course folder>)"]);
  });

  it("checks the code with the Arduino C++ checker, not the MicroPython one", async () => {
    const f = fresh();
    // D7 has nothing wired to it: the checker's pin rule, before any program is looked for.
    lessonOf(f).code.press!.source = lessonOf(f).code.press!.source.replace("const int LED = 2;", "const int LED = 7;");
    const e = await errors(f);
    expect(e).toHaveLength(2);
    expect(e[0]).toMatch(/^press › code press: A001 line 5: Line 5 uses D7, but nothing is wired to D7/);
    // The code changed, so its precompiled program is out of date too.
    expect(e[1]).toBe("press › code press: hex/press--press.hex was made from older code (run npm run gen:lesson-hex -- <course folder>)");
  });

  it("runs the program in the AVR simulator: a claim it doesn't do fails", async () => {
    const f = fresh();
    lessonOf(f).code.press!.claims = [{ when: "BTN1 pressed", then: "LED1 off" }];
    const e = await errors(f);
    // The simulator says what it saw (finding S006, as on the Pico), and the claim fails.
    expect(e[0]).toMatch(/^press › code press: simulator S006: .*LED1 was on 100% of the time while BTN1 pressed/);
    expect(e[1]).toBe('press › code press: claim "when BTN1 pressed, LED1 off" doesn\'t hold in the simulator');
    expect(e).toHaveLength(2);
  }, 60_000);

  it("knows the Uno's pin names and refuses the Pico's", async () => {
    const f = fresh();
    lessonOf(f).pages[0]!.show = ["D3", "A0", "GP16", "BTN1"];
    expect(await errors(f)).toEqual(['press › page 1: "GP16" is a Raspberry Pi Pico pin name; the Arduino Uno R3\'s pins are D0-D13 and A0-A5']);
  }, 60_000);

  it("warns about a program in hex/ that no lesson has", async () => {
    const f = fresh();
    (f.hex as Record<string, string>)["old--blink.hex"] = ":00000001FF\n";
    const r = await lintCourse(f, SIM_DEPS);
    expect(r.issues).toEqual([{ severity: "warning", where: "hex/old--blink.hex", message: "belongs to no lesson's code (npm run gen:lesson-hex removes it)" }]);
  }, 60_000);

  const tc = findToolchain();
  it.skipIf(!tc)(`its .hex rebuilds byte for byte from the sketch and the pinned core${tc ? "" : " (skipped: no toolchain, npm run arduino:fetch)"}`, async () => {
    expect(existsSync(`${DIR}hex/hex-manifest.json`)).toBe(true);
    expect(await checkManifest(`${DIR}hex`, tc!)).toEqual([]);
  }, 120_000);
});
