<p align="center">
  <img src="apps/desktop/build/icon.png" alt="" width="72">
</p>

<!-- A Markdown heading (not an HTML <h1>): tools such as the AppImage catalog read the app's name from it. -->
<div align="center">

# BreadPilot

</div>

<p align="center"><strong>Learn electronics in a 3D lab, build circuits by hand, or describe a project and build it step by step.</strong></p>

<p align="center">
  <a href="https://github.com/Prestical/BreadPilot/releases/latest"><img src="https://img.shields.io/github/v/release/Prestical/BreadPilot?label=latest" alt="Latest release"></a>
  <a href="https://github.com/Prestical/BreadPilot/releases/latest"><img src="https://img.shields.io/github/release-date/Prestical/BreadPilot?label=last%20release" alt="Date of the last release"></a>
  <a href="https://github.com/Prestical/BreadPilot/releases"><img src="https://img.shields.io/github/downloads/Prestical/BreadPilot/total?label=downloads" alt="Total downloads of all releases"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-5b5bd6" alt="Platforms: macOS, Windows, Linux">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Prestical/BreadPilot?color=4c9a2a" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/Prestical/BreadPilot/releases/latest"><img src="https://img.shields.io/badge/Download-Latest%20release-4c9a2a?style=for-the-badge&logo=github&logoColor=white" alt="Download the latest release"></a>
</p>

<p align="center">
  <a href="#quick-start">Install</a> ·
  <a href="#using-the-app">Usage</a> ·
  <a href="#supported-hardware">Supported hardware</a> ·
  <a href="#uninstalling">Uninstall</a>
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/4141d1e2-292a-452d-af97-f96f1ff2cd3a" alt="BreadPilot's 3D room switching between its three modes: Build, Learn at the whiteboard and the Playground table" width="640">
</p>

BreadPilot is a 3D electronics lab for the **Raspberry Pi Pico 2 W**. **Build** turns an idea like
*"blink an LED when I press a button"* into a checked circuit, numbered wiring steps and MicroPython
code. **Learn** teaches the basics in lessons at a whiteboard and a practice table, and the
**Playground** lets you wire a circuit by hand and run your own code on it. Every program runs live
on the 3D board before it becomes one file you drag onto the real Pico. It runs on your own
computer with a local AI model; the lessons and the Playground need no AI at all.


---

## What it does

| | |
|---|---|
| **Three modes, one 3D room** | **Build** (the AI builder, where the app opens), **Learn** (lessons) and **Playground** (build by hand). Switching turns the camera to the other table. |
| **Lessons** | Course 1: eight lessons from the first LED to a small weather station. Each one reads, predicts, builds step by step, runs the code, explains what happened and changes the code. The last lesson has no build steps: you build it yourself and BreadPilot checks it. Click any part, wire, pin or code line to see why it's there. |
| **Playground** (Beta) | Place parts from a tray, draw wires with two clicks, then write code and run it. The circuit is checked after every change, each problem links to the lesson that explains it, and nothing runs until the circuit and the code are safe. |
| **Idea → plan** | Type an idea. Clear ideas are planned at once; vague ones get a short plan for you to approve or change. |
| **Checked wiring** | Code picks the pins, places the parts and draws every wire, then a validator checks for shorts, missing resistors, 5 V on a GPIO and more. |
| **3D steps** | Each step pops up next to its part or wire, with a plain-English "why". Hover any hole to see what it's connected to. |
| **Checked code** | MicroPython is generated and cross-checked against your wiring before you see it. You can edit it; edits are re-checked live. |
| **Tested by running it** | Before a project is ready, its code runs on a simulated copy of the circuit (MicroPython 1.29, the Pico's own version) while each button is pressed, each knob turned and each sensor changed. A crash, or code that doesn't do what it says, goes back to the AI to fix. |
| **Run on the board** | Programs run live on the 3D board before flashing: LEDs glow, the OLED shows its picture and buzzers sound. Press buttons, flip switches and turn knobs on the 3D parts themselves, or with the keyboard; sensors get sliders. |
| **Build for Pico** | One `.uf2` file with MicroPython and your code. Drag it onto the Pico and it runs. |
| **Local first** | A desktop app for macOS, Windows and Linux, with a local AI model through [Ollama](https://ollama.com). Your projects are stored encrypted on your computer. An OpenAI model is optional, per project. Lessons and the Playground work offline with no AI. |

---

## Demo

A tour of BreadPilot v0.5.0: Build, Learn and the Playground.

https://github.com/user-attachments/assets/371369fc-5553-4180-867f-17fcc104cb1e

<sub>Music: "Origami" by Scott Buckley</sub>

---

## Quick start

1. **Download BreadPilot** for your computer from the
   [latest release](https://github.com/Prestical/BreadPilot/releases/latest). Versions marked
   **Pre-release** on the [Releases](https://github.com/Prestical/BreadPilot/releases) page are betas:
   the newest features, before the full release.
   Files:
   `BreadPilot-…-arm64.dmg` (Mac with Apple silicon), `BreadPilot-…-x64.dmg` (Intel Mac, not
   tested yet), `BreadPilot-…-Setup.exe` (Windows 10 and 11) or `BreadPilot-…-x86_64.AppImage` (Linux).
2. **Install [Ollama](https://ollama.com/download)** for the free local AI, or skip it and use an
   OpenAI key instead.
3. **Open BreadPilot.** A short setup checks Ollama, lets you pick and download a local AI model
   with one click (the default is 2.5 GB) and, if you like, takes an OpenAI key. A guided tour shows
   the rest.

BreadPilot isn't signed with a paid developer certificate yet, so the first start needs one extra
click:

| System | First start |
|---|---|
| **macOS** | Drag BreadPilot into Applications and open it. If macOS says it "could not verify" BreadPilot, click **Done**, then **System Settings → Privacy & Security → Open Anyway**. On macOS 14 and older: right-click the app → **Open**. |
| **Windows** | Run the setup (no administrator rights needed). If Windows says "Windows protected your PC", click **More info → Run anyway**. |
| **Linux** | Make the AppImage executable (`chmod +x BreadPilot-*.AppImage`) and run it. If it doesn't start, install FUSE (`sudo apt install libfuse2`, on Ubuntu 24.04 `libfuse2t64`). BreadPilot keeps its key in your keyring (GNOME Keyring or KWallet). |

Your projects are saved encrypted on your computer (see [Your data](#your-data)). The OpenAI key,
if you add one in **Settings**, is stored encrypted too and only ever sent to OpenAI.

<details>
<summary><strong>Run from the source code</strong> (developers)</summary>

You need [Node.js](https://nodejs.org) 22 or newer and Ollama.

```bash
npm install
node node_modules/electron/install.js     # once: downloads Electron (npm 11 skips its install step)
npm run dev:desktop
```

</details>

---

## Using the app

BreadPilot opens in **Build**. The mode switch at the top turns the camera to the other tables.

**Build: from an idea to a board**

1. **Type an idea** in the box at the bottom and press Enter, or open one of the three examples
   (easy, medium, hard), which come with their code.
2. **Watch the progress card**: reading the idea → plan → parts → safety check → code.
3. **Approve the plan** if asked, or type a change in the same box.
4. **Build step by step.** Use *Next / Back*, the step strip or the ← → keys. The first step lists
   what you need; power always goes in last.
5. **Open `</> Code`** to read, copy, edit or download `main.py`. **Run on the board** runs the code
   on the 3D board first: the screen, LEDs and buzzer react while you press the buttons and turn the
   knobs. Then press **Build for Pico**: hold BOOTSEL while plugging the Pico in, and drag the file
   onto the drive that appears.

The **Power** switch on the 3D view wires parts to the breadboard rails (default) or straight to the
Pico's pins; the code stays the same.

**Learn: lessons at the whiteboard**

Open **Lessons** in the sidebar and pick any lesson; none has to be done first. Reading and questions
happen at the whiteboard, building and running at the table. A lesson remembers where you stopped.

**Playground: build it yourself** (Beta)

Pick a part from the tray and click where it goes (an LED or a resistor leg by leg), choose **Wire**
and click both ends, or type a place such as `27g`, `GP16` or `RR-:30`. The check under the tray says
what's unsafe or won't work yet and which lesson explains it. **Code** opens `main.py`, which starts
with your wired pins set up; **Run on the board** works once the circuit and the code are safe.

BreadPilot follows your system's light or dark appearance.

---

## Choosing a local model

Pick the local AI in the first-run setup or later in **Settings → Local AI**. The dropdown groups
the models by size, and each one shows its download size, the memory it needs and a warning if it
won't fit your computer:

```
Small (model under 4 GB)
  Qwen3 4B Instruct · 2.5 GB · 4.9 GB memory (default, downloaded)
Large (model 10 GB and more)
  Gemma 4 31B · 20.4 GB · 18.7 GB+ memory · too big for this computer
```

- **Sizes** are Ollama's own numbers, built into BreadPilot. The app doesn't go online to get them.
- **Memory** is checked on your computer: after a download, BreadPilot loads the model once in your
  local Ollama and saves how much memory it really uses. Until then it shows the least it needs
  ("2.5 GB+"). Nothing leaves your computer.
- **Pick a downloaded model** and it's used at once; for others press **Download and use**. The
  model's name then shows on the button next to the idea box.
- **Which one?** Start with the default. Bigger models may write better code but are slower and need
  more memory; leave a few GB free for your system and the 3D view. Models with a warning may be very
  slow or not start.

---

## Supported hardware

Everything runs from the Pico's 3.3 V. Up to three analog parts (GP26-GP28) and two I2C parts per
project. Resistors and pull-ups are added for you.

**Board:** Raspberry Pi Pico 2 W / 2 WH (its own LED, temperature sensor and Wi-Fi included).

| Basic parts | Notes |
|---|---|
| LED (5 mm) | Red, green, yellow, blue or white |
| Push button (6 mm) | |
| Slide switch (IC206) | On/off |
| Ball tilt switch (SW-520D) | Tilt and shake |
| Reed switch | A magnet near |
| Potentiometer (10 kΩ) | Knob |
| Passive buzzer module (MH-FMD) | Tones and melodies |
| Active buzzer module | One fixed beep |
| Vibration motor module | Coin motor |

| Sensors | Notes |
|---|---|
| DHT11 | Temperature and humidity |
| DHT22 (AM2302) | Temperature and humidity, wider range |
| DS18B20 (TO-92) | Temperature (keep it dry) |
| NTC thermistor (10 kΩ) | Temperature |
| Photoresistor (GL5528) | Light |
| Touch sensor (TTP223) | Touch |
| Hall sensor (KY-024) | Magnet |
| IR obstacle sensor (FC-51) | Something in front |
| Line tracking sensor (TCRT5000) | Line or surface |
| Flame sensor | Flame |
| Sound sensor | Claps and loud sounds |
| Vibration sensor (SW-420) | Knocks and shaking |
| Water level sensor | Water depth |
| Capacitive soil moisture sensor (v1.2) | Soil moisture |

| I2C modules | Notes |
|---|---|
| 1.3" OLED (SH1106, 128x64) | Display |
| 0.96" OLED (SSD1306, 128x64) | Display |
| BME280 / BMP280 | Pressure, temperature, humidity |
| MPU-6050 (GY-521) | Tilt and motion |
| DS3231 (ZS-042) | Real-time clock |
| BH1750 (GY-302) | Light in lux |

---

## How it works

### From idea to a working board

```mermaid
flowchart LR
    A([Your idea]) --> B[AI: understand<br/>and plan]
    B -->|vague| C{You approve<br/>or change}
    C --> B
    B -->|clear| D[Layout engine<br/>picks pins and holes]
    D --> E{Safety<br/>validator}
    E -->|problem| B
    E -->|safe| F[Build steps<br/>in 3D]
    F --> G[AI: write<br/>MicroPython]
    G --> H{Code checker}
    H -->|problem| G
    H -->|passes| S{Simulated<br/>test run}
    S -->|crash or a claim<br/>that didn't hold| G
    S -->|passes| T[Run on the board<br/>live in 3D]
    T --> I([Build for Pico<br/>.uf2])
    H -->|still failing after 4 tries| J([Handoff bundle])
```

| Stage | Who does it |
|---|---|
| Understand the idea, write the plan, write the code | AI model (small, focused prompts with a fixed JSON format) |
| Pick pins, place parts, route wires, write the steps and their "why" | Code (`packages/circuit-core`) |
| Check the circuit (shorts, resistors, voltages, pin functions) | Code: the validator, in the API **and** again in your browser |
| Check the code against the wiring | Code: the MicroPython checker |
| Run the code on its circuit (crashes, what it says it does) | Code: the behaviour simulator (official MicroPython WebAssembly build) |

### What the checks don't cover

The circuit validator, the code checker and the simulated test run catch many beginner mistakes,
but passing them doesn't prove that a project works or is safe. They don't cover:

| Area | Not checked |
|---|---|
| The real board | The checks see the wiring BreadPilot drew, not the breadboard on your desk: a wire one hole off, a loose or broken jumper, a bent leg, a resistor of another value or a damaged part. Compare the board with the 3D view before plugging in USB. |
| What the code does | The behaviour simulator runs the program on a simulated copy of its circuit while a fixed test presses each button, turns each knob and changes each sensor. It catches crashes, and code that doesn't do what the AI says it does (such as a button that works the wrong way round). One test run isn't every situation: logic that only shows after many presses, at other sensor values or after a long time can pass. A claim the AI words loosely checks little: when working programs were broken on purpose, about 6 in 10 were caught, and fewer with the small local model. A claim that still doesn't hold after one fix is shown as a thing to check, not an error. Wi-Fi and the internet aren't simulated, a buzzer's sound plays but isn't checked, sensor readings are plausible values rather than measurements, and the simulator uses double-precision numbers where the Pico uses single. Code you edit is checked and can be run on the board, but it doesn't get the automatic test run. |
| Lessons and the Playground | A hand-built circuit gets the same validator and code checker, but no automatic test run: your program runs only when you run it. Without code, each wired pin is given the role its parts need (an LED's pin an output, a button's an input with pull-up). A "your turn" check compares the parts, their values and what is joined to what, not the code. |
| Part facts | Some parts are described from the usual values of the most common module, not from a datasheet. Modules with the same name can differ in pin order, voltage or active level: follow the labels on your board. |
| Currents | GPIO and resistor currents are counted through resistors and LEDs in series. Current a module takes through its signal pins isn't counted, module supply currents are typical values, and code that changes a pin's drive strength isn't checked. |
| Power | Projects run from the Pico's 3.3 V pin and USB. Batteries, external supplies, 5 V modules and mains are not supported, so they aren't checked. |
| Handoff bundles | Parts in a handoff bundle that BreadPilot doesn't support, and code another assistant writes from it, are not checked. |
| Code changed elsewhere | The code panel's Edit mode checks code as you type; code changed or copied outside BreadPilot isn't checked. |
| Many switches | With more than 8 switch contacts, shorts are still found in every combination, but the LED checks only look at none, one, two or all switches pressed. |

### System overview

```mermaid
flowchart TB
    subgraph Page["Page in the BreadPilot window"]
        UI[React app<br/>3D room · lessons · Playground · steps · code]
        CC1[circuit-core<br/>re-checks every build]
        TRY[Live runs<br/>simulator in a Web Worker]
    end
    subgraph App["Desktop app (Electron)"]
        API[api in a background process<br/>Fastify · agent pipeline · RAG · serves the page]
        SIM[behaviour simulator<br/>MicroPython WebAssembly]
        DB[(PGlite + pgvector in memory<br/>saved as one encrypted file)]
    end
    LLM[Ollama on your machine<br/>or OpenAI, optional]
    PARTS[[parts/<br/>one folder per part]]
    DOCS[[docs/hardware<br/>datasheets]]

    UI <-- launch token --> API
    UI --> TRY
    API --> SIM
    API <--> DB
    API <--> LLM
    PARTS -. built into .-> CC1
    PARTS -. built into .-> API
    DOCS -. indexed at start .-> DB
```

- **Part packs** (`parts/`) are built into the app: the AI gets their exact facts in its prompts,
  and the layout, validator and checker read the same data.
- **The behaviour simulator** (`packages/sim`) runs the program on MicroPython's official WebAssembly
  build with a simulated `machine` module, the circuit's electrical model and register-level copies of
  the I2C and 1-Wire chips, so the parts' real drivers run unchanged. The pipeline runs it on a
  virtual clock; **Run on the board** runs the same code live in the page, in real time, and the 3D
  board shows it.
- **Documentation search (RAG)** indexes the datasheets and the verified pinout when the API starts
  (hybrid vector + full-text search) and adds the most relevant paragraphs to the code prompt.
- **The database** is PGlite (Postgres compiled to WebAssembly) running inside the app. It is
  saved as one AES-256-GCM encrypted file; the key is protected by your operating system's secure
  storage (macOS Keychain, Windows DPAPI, Linux keyring).

---

## Project structure

```text
BreadPilot/
├── apps/
│   ├── desktop/          Electron: the window, the launch token, the database key
│   ├── web/              React + Vite + react-three-fiber: 3D workbench, steps, code panel
│   └── api/              Fastify: agent pipeline, documentation search, projects, PGlite database
├── packages/
│   ├── circuit-core/     Shared TypeScript: connection format, validator, layout, steps,
│                         code checker, part pack loader, UF2 builder
│   ├── sim/              Behaviour simulator: MicroPython WebAssembly, simulated circuit and
│                         chips, the automatic test run and its findings, live runs
│   └── lessons/          Lesson format: types, strict reader, linter (circuits, code and
│                         claims checked in the simulator)
├── parts/                Part packs: one folder per part
├── data/                 Verified board and breadboard data, lesson format, eval sets, firmware
├── docs/                 Datasheets and MicroPython source facts, test results
└── db/migrations/        SQL, applied when the API starts
```

---

## Adding a new part

Every part is **one folder** in `parts/`. The engine has no code for any particular part.

```text
parts/oled-sh1106-i2c/
├── pack.json       id, review status, plan name, driver, whether it was tried on a real Pico
├── part.json       legs, elements, specs: every fact with its source (datasheet page, …)
├── layout.json     how it sits on the breadboard and is wired
├── text.json       build-step texts and names in the app
├── view.json       3D look (from a small set of shapes)
├── code.json       code-checker rules
├── agent.json      what the AI needs: words, plan line, pin setup line
├── driver/         MicroPython driver, if any
├── tests/          good and bad wirings and programs
└── SOURCES.md      documents used and who reviewed them
```

Packs are **data only** and are **reviewed by a person**; a pack marked `draft` is left out. A part
that needs something the engine doesn't support yet (1-Wire, SPI, UART, servo pulses, a new 3D
shape) needs that added to the engine once. A part that talks over I2C or 1-Wire also needs a
simulated chip in `packages/sim/src/chips.mjs`, so the automatic test run and live runs can run its
driver. Full format: [`parts/README.md`](parts/README.md).

---

## Development

```bash
npm install
npm run dev:api                 # API on http://127.0.0.1:3000 (data in .local/data)
npm run dev:web                 # web on http://localhost:5173 (proxies /api), with hot reload
npm run dev:desktop             # or: the whole desktop app
```

```bash
npm run typecheck
npm test
```

- `npm test`, the dev servers, type checks and builds first run `npm run gen:parts`, which copies
  the part packs into a generated file (not committed). Run it by hand after changing a pack while a
  dev server is running.
- The driver test runs under `python3` when it's installed. One Pico build test also mounts the
  filesystem with littlefs-python when you set `LITTLEFS_PYTHON=<folder>`; otherwise it's skipped.
- After adding or changing a datasheet in `docs/hardware/`, restart the API: new or changed
  documents are indexed when it starts.
- Only one program can use a data folder at a time (it holds `data.lock`): stop `npm run dev:api`
  before running the command-line tools below.
- CI (`.github/workflows/ci.yml`) runs the type checks and all tests on Linux, macOS and Windows
  for every push to `main`, every pull request and every version tag, and fails on any high or
  critical `npm audit` finding.
- `npm run mutation -w @breadpilot/circuit-core` runs mutation testing (Stryker) on the validator,
  the netlist and the code checker; the report goes to `packages/circuit-core/reports/mutation/`.
- `npm run sim -w @breadpilot/sim -- "<project title>"` runs a saved project in the behaviour
  simulator (MicroPython 1.29 on a virtual copy of its circuit) and prints how it ended, what it
  printed, its LEDs and modules over time, and the display frames as text pictures. `--press
  BTN1@1-1.3` holds a button, `--knob POT1@2=0.8` turns a knob, `--sense DHT1.temperature@0=30` sets
  a sensor, `--list` lists the projects (from `.local/saved-projects.json`, or `--file` for a project
  the app exported). Without those options it runs the automatic test (each button pressed, held and
  pressed twice; each knob swept; each sensor changed) and lists the findings: S001 crash, S002 a loop
  that never gives time back, S003 nothing reacts to the inputs, S004 an input never read, S005 a
  display that never shows anything, S006 a claim in the AI's answer that didn't happen. `--all`
  runs every saved project and lists the findings of each.
- `npm run eval:mutants -w @breadpilot/sim -- <eval json>` breaks each claimed program of an agent
  eval run on purpose (the button test inverted, the knob reversed) and counts how many the claims
  catch.

<details>
<summary><strong>Building the installers</strong></summary>

```bash
npm run template -w @breadpilot/api         # ready-made database: needs Ollama with nomic-embed-text
npm run dist:mac -w @breadpilot/desktop     # or dist:linux, dist:win
```

Each build stages the app, checks it for leaks, builds, checks the installers again and then
removes everything but the installers.

The installers land in `apps/desktop/release/`. The app is built from an allowlist
(`apps/desktop/scripts/stage.mjs`), and `apps/desktop/scripts/check-leaks.mjs` fails the build if
the app contains your home folder path, user name, computer name, git e-mail address, the OpenAI
key from `.env`, the development key, anything shaped like an OpenAI key, or private files
(`.env`, `.local`, notes, `.claude`, source maps). Only the installers stay in `release/`; a Mac can
build all three systems' installers.

</details>

<details>
<summary><strong>API and command-line tools</strong></summary>

```bash
# Projects
# (development API; the desktop app needs its launch token)
curl -s -X POST 'http://127.0.0.1:3000/api/projects?async=1' -H 'Content-Type: application/json' \
     -d '{"idea":"Blink an LED"}'                                    # 202, runs in the background
curl -N http://127.0.0.1:3000/api/projects/<id>/events               # live progress (server-sent events)
curl -s http://127.0.0.1:3000/api/projects/<id>/handoff              # handoff bundle (Markdown)

# Documentation search
curl -s -X POST http://127.0.0.1:3000/api/rag/search -H 'Content-Type: application/json' \
     -d '{"query":"Which pins are ADC?","k":3}'
npm run ingest -w @breadpilot/api [-- --force]                      # re-index documents
npm run eval:rag -w @breadpilot/api                                 # retrieval eval

# Agent eval (ideas in data/eval/)
npm run eval:agent -w @breadpilot/api -- [--model <name>] [--openai] [--json <file>]

# Model test: 50 ideas (20 easy, 20 medium, 10 hard), results per difficulty + the model's memory
# Reloads the model between ideas, prints memory after each, stops if swap grows more than 2 GB
npm run eval:models -w @breadpilot/api -- --model <ollama tag> [--json <file>] [--think on|off] [--max-swap-gb <n>] [--keep-loaded]

# New parts test: 10 projects with the slide switch, buzzer and DHT11 (3 easy, 4 medium, 3 hard)
npm run eval:parts -w @breadpilot/api -- [--openai] [--model <ollama tag>] [--json <file>]

# Arduino Uno R3 test: 26 ideas, and 14 kept apart (results: docs/results/arduino-uno-r3.md)
npm run eval:uno [-- --openai]
npm run eval:uno:holdout [-- --openai]

# Change test: builds 5 projects, asks for one change each, checks the parts that stay didn't move
npm run eval:changes -w @breadpilot/api -- [--openai] [--model <ollama tag>] [--only 1,3] [--json <file>]

# Compare the built-in model sizes with ollama.com (--write updates them)
npm run check:models -w @breadpilot/api [-- --write]
```

Project states: `AWAIT_APPROVAL` (approve with `POST /api/projects/<id>/approve`, optionally
`{"feedback":"..."}`), `READY`, `HANDOFF`, `FAILED` (retry with `POST /api/projects/<id>/retry`).

</details>

---

## Your data

| | Where |
|---|---|
| macOS | `~/Library/Application Support/BreadPilot/` |
| Windows | `%APPDATA%\BreadPilot\` |
| Linux | `~/.config/BreadPilot/` |

`data/data.enc` holds your projects and the documentation index, encrypted with a key that only
your operating system can unlock (see below). Closing the app saves everything. Deleting the folder resets
BreadPilot and **deletes your projects**. Running the desktop app from the source code
(`npm run dev:desktop`) uses a separate **BreadPilot Dev** folder and keychain entry, so it never
touches an installed BreadPilot's projects or key. The development API (`npm run dev:api`) keeps its
own data in `.local/data/` with a development key.

On macOS the key lives in your login keychain as **BreadPilot data key**, saved and read through
Apple's built-in `security` tool, so BreadPilot never asks for your password, not even after an
update. It's encrypted with your login password: a copy of your disk or a backup can't open your
projects. The tradeoff, until BreadPilot is signed with an Apple Developer ID: another program you
run on your Mac could read that entry without asking. On Windows and Linux, `key.bin` holds the key,
encrypted by the operating system. On Linux with no keyring (such as GNOME Keyring or KWallet),
BreadPilot keeps the key in `key.plain`, readable only by your user account, and doesn't save an
OpenAI key; the next start after a keyring is installed or unlocked moves the key into it.

---

## Uninstalling

Removing the app **keeps your projects**, so a reinstall picks up where you left off. To remove
everything, also delete the data folder (this **deletes your projects**) and the key.

**macOS**

1. Quit BreadPilot (Cmd+Q).
2. Drag **BreadPilot** from **Applications** to the Trash.
3. To remove everything: delete `~/Library/Application Support/BreadPilot` (in Finder: Go → Go to
   Folder…) and the key, either in **Keychain Access** (search "BreadPilot data key", delete it) or
   in Terminal:

   ```bash
   security delete-generic-password -s "BreadPilot data key"
   ```

**Windows**

1. Quit BreadPilot.
2. **Settings → Apps → Installed apps → BreadPilot → Uninstall**.
3. To remove everything: delete the folder `%APPDATA%\BreadPilot` (paste it into the File Explorer
   address bar). The key is inside it.

**Linux (AppImage)**

1. Quit BreadPilot and delete the `BreadPilot-….AppImage` file.
2. To remove everything: delete `~/.config/BreadPilot`, and the entry "BreadPilot Safe Storage" in
   your keyring app (for example **Passwords and Keys**).

Ran BreadPilot from the source code? Its data is in a separate **BreadPilot Dev** folder (same
places) with the keychain entry "BreadPilot Dev data key".

---

## Contributing

Contributions are welcome: bug reports, new part packs, documentation and fixes. A new part is
usually just one folder in `parts/` (see [Adding a new part](#adding-a-new-part)). Run
`npm run typecheck` and `npm test` before opening a pull request.

Built a project on a real board? A
[hardware report](https://github.com/Prestical/BreadPilot/issues/new?template=hardware-report.yml)
(the app opens it for you after **Build for Pico**) is one of the most useful contributions.

---

## License

BreadPilot is licensed under the **[Apache License 2.0](LICENSE)**: you may use, change and
share it, also commercially. If you redistribute it or build on it, keep the [`NOTICE`](NOTICE) file
and its credit to the original project and author, and mark the files you changed.

Third-party files (MicroPython firmware, datasheets, npm packages, and in the desktop app the Arduino
compiler: avr-gcc under GPL-3.0, the Arduino AVR core under LGPL-2.1) keep their own licenses: see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), or Help → Licenses in the app. Each release that
includes the compiler also carries its exact sources.

BreadPilot is not affiliated with or endorsed by Raspberry Pi Ltd or Arduino. "Raspberry Pi Pico 2 W"
and "Arduino Uno R3" only name the boards BreadPilot works with.

> **Warning:** BreadPilot gives wiring and code suggestions for real electronics. Its checks can be
> incomplete (see [What the checks don't cover](#what-the-checks-dont-cover)) and AI output can be
> wrong. Always check your wiring before plugging in the USB cable.
