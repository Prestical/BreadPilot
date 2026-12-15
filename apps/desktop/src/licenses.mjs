// Help → Licenses: BreadPilot's license, its NOTICE, the third-party notices and the full text of
// every license the bundled compiler and the page's packages need, shown inside the app (offline). Built from the files
// themselves, so what the window shows is what ships.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The files to show, in order: [title, path]. `base` is the app folder; `licenses` the folder of license texts; `web` the built page. */
export function licenseFiles(base, licenses, web) {
  const files = [
    ["BreadPilot license (Apache-2.0)", join(base, "LICENSE")],
    ["NOTICE", join(base, "NOTICE")],
    ["Third-party notices", join(base, "THIRD_PARTY_NOTICES.md")],
    // Written by the page's build (apps/web/tools/page-licenses.ts).
    ...(web ? [["Packages built into the page", join(web, "third-party-licenses.txt")]] : []),
  ];
  if (existsSync(licenses)) {
    for (const name of readdirSync(licenses).filter((n) => n.endsWith(".txt")).sort()) files.push([name.replace(/\.txt$/, ""), join(licenses, name)]);
  }
  return files.filter(([, path]) => existsSync(path));
}

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** The window's page: a list of contents, then each file as plain text. No scripts, no outside requests. */
export function licensesHtml(files) {
  const parts = files.map(([title, path], i) => ({ id: `f${i}`, title, text: readFileSync(path, "utf8") }));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Licenses</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; margin: 0; padding: 20px 28px; color: #1d1d1f; background: #fff; }
  @media (prefers-color-scheme: dark) { body { color: #e8e8ea; background: #1e1e20; } a { color: #8ab4ff; } }
  h1 { font-size: 20px; margin: 0 0 8px; }
  h2 { font-size: 16px; margin: 28px 0 8px; }
  pre { white-space: pre-wrap; font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace; }
  ul { padding-left: 20px; }
</style></head><body>
<h1>Licenses</h1>
<p>BreadPilot is open source under the Apache License 2.0. It includes other people's software under their own licenses, shown here in full.</p>
<ul>${parts.map((p) => `<li><a href="#${p.id}">${escape(p.title)}</a></li>`).join("")}</ul>
${parts.map((p) => `<h2 id="${p.id}">${escape(p.title)}</h2>\n<pre>${escape(p.text)}</pre>`).join("\n")}
</body></html>
`;
}
