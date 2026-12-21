# Lessons and courses

BreadPilot's lessons are plain data files in one open format. The built-in courses and lessons
written by teachers use the same format, are checked by the same lesson linter, and give the same
result on every computer.

Format version: **1**. Code: `packages/lessons` (types in `src/types.ts`, reading in
`src/schema.ts`, checks in `src/lint.ts`).

```bash
npm run check:lessons                          # every course in data/lessons
npm run check:lessons -- path/to/my-course     # one course folder
```

---

## A course folder

```
my-course/
  course.json            the course: title, board, language, licence, lesson order
  01-led.lesson.json     one file per lesson, named <lesson id>.lesson.json
  02-blink.lesson.json
  images/                pictures used by the lessons (png, jpg, webp, svg)
  files/                 PDFs shown on the whiteboard (pdf pages)
  hex/                   Arduino Uno R3 courses only: each program precompiled (see Code)
```

To share a course, zip the folder. Files contain **data only**: no scripts, no HTML. Program code
in a lesson only runs in BreadPilot's simulator, or on a Pico after the learner presses Build for
Pico.

## course.json

```json
{
  "format": 1,
  "id": "my-course",
  "version": "1.0.0",
  "title": "Electronics, week by week",
  "summary": "One sentence about the course.",
  "board": "pico-2-w",
  "language": "en",
  "licence": "CC-BY-4.0",
  "authors": ["Your name"],
  "glossary": { "anode": "the LED's + leg (the long one)" },
  "lessons": ["01-led", "02-blink"]
}
```

| Field | Meaning |
|---|---|
| `format` | Format version. A course newer than the app understands is refused with a message. |
| `id` | Lower case with dashes. Progress is saved per `id` + `version`, on the learner's computer only. |
| `board` | The board the lessons are written for: `pico-2-w` or `arduino-uno-r3`. It also picks the program language: MicroPython on the Pico, Arduino C++ on the Uno. |
| `language` | Language of the texts (`en`, `tr`, `de-AT`, …). |
| `licence` | Licence of the texts and images, e.g. `CC-BY-4.0`. |
| `glossary` | Optional. A word written in **bold** in a lesson shows its one-line meaning. Keys lower case. |
| `lessons` | Lesson ids in order. |

## A lesson

```json
{
  "id": "01-led",
  "title": "Your first circuit: LED and resistor",
  "summary": "Light an LED safely.",
  "minutes": 20,
  "goals": {
    "explain": ["Why the LED needs a resistor."],
    "do": ["Wire an LED with its resistor to any free GPIO."]
  },
  "circuits": { "c1": { "parts": [ ... ], "wires": [ ... ], "gpioModes": { "GP16": "out" } } },
  "code": { "blink": { "circuit": "c1", "source": "from machine import Pin\n...", "claims": [] } },
  "pages": [ ... ]
}
```

### Circuits

Stored exactly as built, so a text that names a hole always matches the board:

```json
{
  "parts": [
    { "ref": "R1", "type": "resistor", "legs": { "a": "26h", "b": "30h" }, "props": { "ohms": 330 } },
    { "ref": "LED1", "type": "led-5mm", "legs": { "anode": "30g", "cathode": "31g" } }
  ],
  "wires": ["#21(GP16) -> #26j(R1.a)", "#33(GND) -> #31j(LED1.cathode)"],
  "gpioModes": { "GP16": "out" }
}
```

- `type` is a part id from `parts/` (`led-5mm`, `resistor`, `button-6mm`, …); `legs` puts each leg in
  a breadboard hole.
- `wires` are connection lines: `#<pin>(<name>) -> #<row><column>(<part>.<leg>)`.
- Every circuit must pass the safety validator. A circuit that is wrong on purpose (for a "what's
  wrong here?" page) says so: `"broken": "E004"`; the validator must then find exactly that check.
  It may be an error (`E004`, no resistor) or a warning (`W009`, an LED in backwards).

### Code

`source` is a MicroPython program for one circuit. It must pass the code checker, and it is run in
the simulator: a crash is an error. `claims` say what the program does, in the simulator's phrases
(`{ "when": "BTN1 pressed", "then": "LED1 on" }`); each must hold in the simulator.

In an Arduino Uno R3 course `source` is an Arduino C++ sketch, checked by the Arduino code checker.
Learners don't need a compiler: every program ships precompiled in `hex/`, as
`<lesson id>--<code name>.ino` and `.hex`, with `hex-manifest.json` recording each sketch's
SHA-256 and the exact Arduino AVR core and avr-gcc it was built with (the core is LGPL-2.1, so
every `.hex` must be rebuildable from its sketch). After changing any program, run

```
npm run gen:lesson-hex -- path/to/my-course
```

The linter fails a program whose `.hex` is missing or was made from older code, and runs the
`.hex` in the simulator (an emulated ATmega328P) for its claims. Circuits wire the Uno with its
header sockets (`#17(D2)`); `gpioModes`, `show` and other targets use its pin names (`D2`, `A0`).

### Pages

Every page has a `kind`. All pages may also have:

| Field | Meaning |
|---|---|
| `id` | Needed when another page refers to it. Lower case with dashes. |
| `where` | `board` (the whiteboard) or `table` (the learning table). |
| `show` | What lights up: holes (`30c`), rail rows (`RR-:9`), Pico pins (`pin:21`), GPIOs (`GP16`), parts (`LED1`) or legs (`LED1.anode`). |

| Kind | Fields | Use |
|---|---|---|
| `read` | `title`, `points` (2-4 short points), `image`, `why`, `more`, `circuit` | Key ideas on the whiteboard. With `circuit` and `"where": "table"` the circuit is shown on the table: a "what's wrong here?" page. |
| `meet` | `part`, `title`, `points`, `image`, `symbol` | Meet a part: picture and schematic symbol. |
| `predict` | `question`, `choices`, `answer`; optional `reasons` + `reasonAnswer`, `sure`, `shownBy` | Commit to a prediction before seeing the result. |
| `build` | `circuit`; optional `notes` (`{ "step": 3, "text": … }`), `tasks` | Guided build. The numbered steps are made by BreadPilot from the circuit. |
| `run` | `code`; optional `try` | Run the program in the simulator. |
| `explain` | `predict` (a predict page's id), `question`, `choices`, `answer` | Compare with the prediction; one explain-back question. |
| `code` | `code`, `stage` (`predict`, `run`, `investigate`, `modify`, `make`), `question`, `lines` (`{ "line": 4, "text": … }`), `task`, `checks` | Reading and changing code step by step. |
| `measure` | `circuit`, `quantity` (`voltage`, `current`, `resistance`), `probes` or `through`, `question`, `tolerance` | Measure with the virtual multimeter. |
| `yourTurn` | `circuit`, `goal`, `hints`, `checks` | Wire it alone, with hints. |
| `challenge` | `goal`, `parts`, `hints`, `checks` | A new goal; no answer shown. |
| `real` | `circuit`, `code`, `expect`, `troubleshoot` | Build it on the real board: what to expect, and what to check if it doesn't work. |
| `pdf` | `file` (in `files/`), `pages`, `circuit` | Pages of your own PDF on the whiteboard. |
| `tour` | `id`, `title`, `summary`, `circuit`, `steps` | Step-by-step tour of the board (Lesson 0). |

`measure`, `yourTurn`, `challenge` and `pdf` are part of the format already; the app plays them
from the release that brings the multimeter, the Playground, challenges and teacher PDFs. Until
then they are shown as "needs a newer BreadPilot".

### Checks: what must work

Used by `code` (make/modify), `yourTurn` and `challenge`. Only code decides a pass, never an AI:

```json
{ "safe": true, "same": "c1", "claims": [{ "when": "BTN1 pressed", "then": "LED1 on" }], "codeChecks": true }
```

| Field | Passes when |
|---|---|
| `safe` | the wiring passes the validator with no errors |
| `same` | the same part legs and pins are connected as in that circuit (rows and holes may differ) |
| `claims` | the learner's program does this in the simulator |
| `codeChecks` | the learner's program passes the code checker |

### Images

```json
"image": { "image": "led-legs.png", "alt": "An LED: long leg is +, short leg is −", "caption": "LED legs", "aspect": 1.5 }
```

A file name inside `images/` (no folders). Until the file exists, BreadPilot shows a frame of the
same size with the caption, and the linter lists the empty slots.

### Text

Plain text with two marks: `**bold**` (a key word; glossary words show their meaning) and
`` `code` ``. No HTML, no links. Numbers the app knows are written as values, so the text always
matches the simulator and the board:

| Value | Becomes |
|---|---|
| `{current:LED1}` | the LED's current when its pin drives it, from the circuit, e.g. `3.9 mA` |
| `{ohms:R1}` | the resistor's value, e.g. `330 Ω` |
| `{pin:GP16}` | the Pico pin number, `pin 21` |
| `{gpio:21}` | the GPIO name, `GP16` |

`{current:LED1@c2}` reads circuit `c2`; without `@` the value reads the page's circuit (or the
lesson's only one).

Read pages read best with 2-4 points of up to about 140 characters and a one-line `why`; the linter
warns past that, details go in `more`. At most 5 reading pages (`read`, `meet`) in a row: put
something to do between them.

## What the linter checks

- the files follow this format (unknown fields are errors, so typos are caught);
- every circuit passes the validator, or fails with exactly its `broken` code;
- build steps can be made for every `build` page;
- every program passes the code checker, runs in the simulator, and its claims hold;
- an Arduino Uno R3 course's programs each have a current precompiled `.hex` in `hex/`;
- page references (`circuit`, `code`, `predict`, `shownBy`, `same`) exist and are in order;
- every target in `show`, `focus`, `highlight`, answers and probes exists;
- text marks are closed, no HTML, every `{…}` value can be filled;
- every `pdf` page's file is in `files/`;
- lists the image slots still waiting for their picture.
