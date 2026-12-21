# Contributing to BreadPilot

Thank you for helping. Bug reports, hardware reports, new part packs, documentation and fixes are all
welcome. Please read the [Code of Conduct](CODE_OF_CONDUCT.md) first.

## Ways to help

- **Report a bug.** Open an [issue](https://github.com/Prestical/BreadPilot/issues) with what you did,
  what you expected and what happened. Add the app version (shown next to the logo), your operating
  system and, if you can, the project file (**Export** in the app) or a screenshot.
- **Report a real build.** Built a project on a real board? The
  [hardware report](https://github.com/Prestical/BreadPilot/issues/new?template=hardware-report.yml)
  tells us which parts and circuits work for real. For the Pico, the app opens it for you after
  **Build for Pico**.
- **Add a part.** A new part is usually one folder in `parts/`. See
  [Adding a new part](README.md#adding-a-new-part) and the full format in [`parts/README.md`](parts/README.md).
- **Improve the docs.** Fixes to the README, the part format or the lesson format are welcome.
- **Found a security problem?** Don't open a public issue: see [SECURITY.md](SECURITY.md).

## The safety rules

BreadPilot shows beginners how to wire real hardware, so a few rules are not negotiable:

1. **Electrical facts come from documents.** Every pin, voltage, current and limit cites its source
   (a datasheet page, an official pinout). Facts from memory, forum posts or an AI are not accepted.
2. **Safety is decided by code, never by an AI.** The validator in `packages/circuit-core` checks every
   circuit before it is shown. A change to a safety rule needs a test that fails without it.
3. **Part packs are reviewed by a person.** A pack stays `draft` until someone has checked every fact
   against its sources.

## Setting up

You need [Node.js](https://nodejs.org) 22 or newer. Ollama is only needed for **Build** with a local AI.

```bash
npm install
node node_modules/electron/install.js     # once: downloads Electron
npm run dev:desktop                       # the whole desktop app
```

For working on the page with hot reload, run `npm run dev:api` and `npm run dev:web` side by side.
More in [Development](README.md#development).

## Before you open a pull request

```bash
npm run typecheck
npm test
```

- Keep each pull request about one thing, and say why it is needed.
- Add or update tests for what you change. Every validator rule and every part pack has tests.
- For a change you can see in the app, add a screenshot.
- Don't commit secrets, keys, personal projects or files from `.local/`.
- New dependencies need a license that fits Apache-2.0. Name the package and its license in the
  pull request.
- CI runs the type checks and all tests on Linux, macOS and Windows, and fails on any high or
  critical `npm audit` finding.

## Lessons

The built-in courses ship inside the desktop app and are not in this repository. The lesson format is
open: [`data/lessons/README.md`](data/lessons/README.md) explains how to write your own course, and
`npm run check:lessons -- path/to/your-course` checks it. Fixes to the format, the linter and the
player are welcome here.

## License

By contributing, you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE), like the rest of BreadPilot.
