// The licence texts of every npm package built into the page. Minifying removes the notices from the
// code, and MIT and ISC ask for them to ship, so the build writes them to third-party-licenses.txt
// beside index.html (Help → Licenses shows it). Settings → Credits shows that and every other licence
// text the app ships, from licenses.json, which the build writes too. A package without a licence text stops the build.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/** Packages published without their licence file: the text their author publishes. */
const FROM_REPOSITORY: Record<string, string> = {
  "@micropython/micropython-webassembly-pyscript": "micropython.txt",
  "@react-three/fiber": "react-three-fiber.txt",
  "abstract-logging": "abstract-logging.txt",
};
const TEXTS = fileURLToPath(new URL("../licenses/", import.meta.url));

/** The folder of the npm package a module file is in (the innermost one), or null for our own code. */
export function packageFolder(module: string): string | null {
  const file = module.replace(/^\0+/, "").split("?")[0]!.replaceAll("\\", "/");
  const m = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file);
  return m ? m[1]! : null;
}

export function licenseOf(folder: string): { name: string; version: string; license: string; text: string } {
  const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { name: string; version: string; license?: string };
  const own = readdirSync(folder).filter((f) => /^(licen[cs]e|copying)/i.test(f)).sort();
  const files = own.length ? own.map((f) => join(folder, f)) : FROM_REPOSITORY[pkg.name] ? [join(TEXTS, FROM_REPOSITORY[pkg.name]!)] : [];
  if (!files.length || !files.every((f) => existsSync(f))) throw new Error(`${pkg.name} ships with the app but has no licence text: add it to apps/web/licenses (tools/page-licenses.ts).`);
  return { name: pkg.name, version: pkg.version, license: pkg.license ?? "see below", text: files.map((f) => readFileSync(f, "utf8").trim()).join("\n\n") };
}

export function licensesText(folders: Iterable<string>, intro = "Software built into BreadPilot's page, each with its own license."): string {
  const all = [...new Set(folders)].map(licenseOf).sort((a, b) => a.name.localeCompare(b.name, "en"));
  const line = "=".repeat(78);
  return `${intro}\n\n${all.map((p) => `${p.name} ${p.version} (${p.license})`).join("\n")}\n\n${all.map((p) => `${line}\n${p.name} ${p.version} (${p.license})\n${line}\n\n${p.text}\n`).join("\n")}`;
}

/** The folders of the npm packages the app's engine runs: the API's dependencies and all of theirs. */
export function enginePackages(repo: string): string[] {
  const seen = new Set<string>();
  const add = (name: string, from: string, optional: boolean) => {
    for (let dir = from; ; dir = dirname(dir)) {
      const folder = join(dir, "node_modules", name);
      if (existsSync(join(folder, "package.json"))) {
        if (seen.has(folder)) return;
        seen.add(folder);
        const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
        for (const d of Object.keys(pkg.dependencies ?? {})) add(d, folder, false);
        return;
      }
      if (dir === dirname(dir)) break;
    }
    if (!optional) throw new Error(`${name} isn't installed (npm install).`);
  };
  const api = join(repo, "apps/api");
  for (const d of Object.keys((JSON.parse(readFileSync(join(api, "package.json"), "utf8")) as { dependencies: Record<string, string> }).dependencies)) if (!d.startsWith("@breadpilot/")) add(d, api, false);
  return [...seen];
}

/** Every licence text the app ships, for Settings → Credits: [{ title, text }]. */
export function allTexts(page: string): { title: string; text: string }[] {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const read = (f: string) => readFileSync(join(repo, f), "utf8");
  const compiler = "tools/arduino/licenses";
  return [
    { title: "BreadPilot (Apache-2.0)", text: read("LICENSE") },
    { title: "BreadPilot's NOTICE", text: read("NOTICE") },
    { title: "Third-party notices", text: read("THIRD_PARTY_NOTICES.md") },
    { title: "Packages built into the page", text: page },
    { title: "Packages the engine runs", text: licensesText(enginePackages(repo), "Software BreadPilot's engine runs, each with its own license.") },
    ...readdirSync(join(repo, compiler)).filter((f) => f.endsWith(".txt")).sort().map((f) => ({ title: `Arduino compiler: ${f.replace(/\.txt$/, "")}`, text: read(`${compiler}/${f}`) })),
  ];
}

/** `page` goes into the build's plugins, `worker` into its worker plugins: workers are bundled on their own. */
export function pageLicenses(): { page: Plugin; worker: () => Plugin } {
  const folders = new Set<string>();
  const collect = (bundle: Record<string, { type: string; modules?: Record<string, { renderedLength: number }>; originalFileNames?: string[] }>) => {
    for (const out of Object.values(bundle)) {
      const used = [...Object.entries(out.modules ?? {}).flatMap(([id, m]) => (m.renderedLength > 0 ? [id] : [])), ...(out.originalFileNames ?? []).map((f) => `/${f}`)];
      for (const id of used) {
        const folder = packageFolder(id);
        if (folder && existsSync(join(folder, "package.json"))) folders.add(folder);
      }
    }
  };
  return {
    page: {
      name: "page-licenses",
      apply: "build",
      generateBundle(_, bundle) {
        collect(bundle as never);
        const page = licensesText(folders);
        this.emitFile({ type: "asset", fileName: "third-party-licenses.txt", source: page });
        this.emitFile({ type: "asset", fileName: "licenses.json", source: JSON.stringify(allTexts(page)) });
      },
    },
    worker: () => ({ name: "page-licenses-worker", apply: "build", generateBundle: (_, bundle) => collect(bundle as never) }),
  };
}
