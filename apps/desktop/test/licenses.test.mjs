// M22 U8: Help → Licenses shows BreadPilot's license, the notices and every license text the
// compiler ships with, as escaped plain text in a page that runs nothing.
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { licenseFiles, licensesHtml } from "../src/licenses.mjs";

const REPO = resolve(import.meta.dirname, "../../..");

describe("the Licenses window", () => {
  const files = licenseFiles(REPO, resolve(REPO, "tools/arduino/licenses"));

  it("lists the license, the notices and each compiler license text, in that order", () => {
    expect(files.map(([title]) => title)).toEqual(["BreadPilot license (Apache-2.0)", "NOTICE", "Third-party notices", "GCC-exception-3.1", "GPL-3.0", "LGPL-2.1", "LGPL-3.0", "avr-libc"]);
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

  it("leaves out what isn't there (a development copy without the compiler's folder)", () => {
    expect(licenseFiles(REPO, resolve(REPO, "no/such/folder")).map(([t]) => t)).toEqual(["BreadPilot license (Apache-2.0)", "NOTICE", "Third-party notices"]);
  });
});
