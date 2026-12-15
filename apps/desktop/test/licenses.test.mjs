// M22 U8: Help → Licenses shows BreadPilot's license, the notices and every license text the
// compiler ships with, as escaped plain text in a page that runs nothing.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { licenseFiles, licensesHtml } from "../src/licenses.mjs";

const REPO = resolve(import.meta.dirname, "../../..");

describe("the Licenses window", () => {
  const files = licenseFiles(REPO, resolve(REPO, "tools/arduino/licenses"));

  it("lists the license, the notices and each compiler license text, in that order", () => {
    expect(files.map(([title]) => title)).toEqual(["BreadPilot license (Apache-2.0)", "NOTICE", "Third-party notices", "GCC-exception-3.1", "GPL-3.0", "LGPL-2.1", "LGPL-3.0", "avr-libc", "mingw-w64-runtime", "mingw-w64-winpthreads"]);
  });

  it("shows each file in full as text, with no scripts and nothing loaded from outside", () => {
    const html = licensesHtml(files);
    expect(html).toContain("GNU GENERAL PUBLIC LICENSE");
    expect(html).toContain("GNU LESSER GENERAL PUBLIC LICENSE");
    expect(html).toContain("GCC RUNTIME LIBRARY EXCEPTION");
    expect(html).toContain("Copyright (c) 2019-2025 Uri Shaked"); // avr8js, inside the third-party notices
    expect(html).toContain("not affiliated with");
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
    expect(html).not.toMatch(/<script|<img|<link|src=/i);
    // The GPL's "<https://www.gnu.org/licenses/>" is shown as text, not markup.
    expect(html).toContain("&lt;https://www.gnu.org/licenses/&gt;");
  });

  it("shows the licenses of the packages built into the page, after the notices", async () => {
    const web = await mkdtemp(join(tmpdir(), "breadpilot-web-"));
    await writeFile(join(web, "third-party-licenses.txt"), "react 19 (MIT)");
    expect(licenseFiles(REPO, resolve(REPO, "no/such/folder"), web).map(([t]) => t).at(-1)).toBe("Packages built into the page");
    await rm(web, { recursive: true });
  });

  it("leaves out what isn't there (a development copy without the compiler's folder)", () => {
    expect(licenseFiles(REPO, resolve(REPO, "no/such/folder")).map(([t]) => t)).toEqual(["BreadPilot license (Apache-2.0)", "NOTICE", "Third-party notices"]);
  });
});
