# Test results: Arduino Uno R3 projects

Tested with a development version. Arduino Uno R3 support is not in a release yet.

**In short:** on 14 ideas kept apart from the fixes, GPT-6 Luna made 13 right and the default local
model, Qwen3 4B, made 6 right. Wiring, parts and refusals were right with both. The local model's
mistakes were in the logic of the programs, and BreadPilot's checks did not catch most of them.

## What was tested

Each idea went through the same steps as in the app: plan, parts, wiring, Arduino sketch, code checks,
compiler, and a run on a simulated ATmega328P. Some ideas ask for something BreadPilot can't do on the
Uno yet (Wi-Fi, a display, a buzzer); there the right result is a refusal with the reason.

- **Set A:** 26 ideas (21 to build, 5 to refuse). Fixes were made after its first run.
- **Set B:** 14 other ideas (11 to build, 3 to refuse). Nothing was changed in response to its results
  before they were measured.

Every result was judged twice:

- **Automatic checks:** the right parts and pins, code that compiles, and the behavior the simulator can
  measure.
- **Reading:** every sketch was read against its idea, because the automatic checks can't see every
  mistake. "Right" means the program does what the idea asks.

## Results

| Run | Model | Passed the automatic checks | Right after reading |
|---|---|---|---|
| Set A, first run | Qwen3 4B (local) | 21 of 26 | 13 of 26 |
| Set A again, after fixes | Qwen3 4B (local) | 25 of 26 | 19 of 26 |
| **Set B** | Qwen3 4B (local) | 11 of 14 | **6 of 14** |
| **Set B** | GPT-6 Luna (OpenAI) | 14 of 14 | **13 of 14** |

Counting only the ideas to build, set B is 3 of 11 for Qwen3 4B and 10 of 11 for GPT-6 Luna. The target
was 90 %: GPT-6 Luna reached it, the local model did not.

Average time per idea in set B was 39.3 s for Qwen3 4B, on a MacBook Air with 16 GB of memory, and 13.5 s
for GPT-6 Luna, over the internet.

### Set B, idea by idea

| Idea | Qwen3 4B | GPT-6 Luna |
|---|---|---|
| Flash a blue LED three times per second | Wrong: flashes 1.5 times per second, not 3 | Right |
| An LED on pin 10 that stays on for 4 seconds and then off for 2 seconds, forever | Right | Right |
| The LED is always on and goes off while I hold the button | Wrong: no working sketch after 4 tries; the first try compiled and ran, but was sent back because of a false description by the model | Right |
| Turn a dial to dim a white LED | Right | Right |
| A green LED for 3 seconds, then a red LED for 1 second, over and over | Wrong: the green LED stays on during the red second | Right |
| A pedestrian crossing: a red and a green LED; red is on, and when I press the button green comes on for 5 seconds and then red again | Right | Right |
| One button turns the LED on and another button turns it off | Wrong: the "off" button never works | Right |
| Five LEDs light up one by one until all are on, then all go off and it starts again, half a second per step | Wrong: lights one LED at a time; they do not stay on | Partly right: the "all off" moment lasts microseconds, so the first LED seems to stay on |
| A red LED comes on when the knob is above the middle, a green LED when it is below | Partly right: the green LED also dims and goes dark at the bottom of the knob | Right |
| Count my button presses and print the number on the Serial monitor, and blink an LED at each press | Wrong: the count sticks at 11 | Right, but it has no debounce, so a real button may count twice |
| Three LEDs and a button: each press moves the light to the next LED | Wrong: moves again every 50 ms while the button is held, so one press can skip LEDs | Right, but it has no debounce, so a real button may move twice |
| Send me an email when I press a button | Right: refused, with the reason | Right: refused, with the reason |
| Turn a servo with a knob | Right: refused, with the reason | Right: refused, with the reason |
| Beep when something comes closer than 10 cm | Right: refused, with the reason | Right: refused, with the reason |

### Set A: still wrong after the fixes (Qwen3 4B)

- Each press of a button switches a white LED on or off: switches again every 50 ms while the button is held.
- Turn on one, two, three or four LEDs depending on how far a knob is turned: lights one LED at a time instead of one to four.
- An LED that slowly gets brighter and darker, like breathing: never fades down.
- A night light: a button switches a blue LED between off, dim and bright: plays a sequence while the button is held.
- Blink SOS in Morse code with a red LED, again and again: the last letter has 20 ms gaps, too short to see.
- One button switches a white LED on and off with each press, and a knob sets how bright it is: the button does nothing.
- Four LEDs that run back and forth like a scanner, a knob sets the speed, and a button changes the direction: running backwards breaks the pattern, and the knob also changes the brightness.

## Why set A is not the score to quote

The second run of set A used the same ideas the fixes came from. Most fixes were general, such as using
the pin an idea names, or finding a button the program never reads. But two lines added to the model's
instructions were too close to the test ideas: one gave the exact delays for blinking once and twice per
second. With those lines, both blink ideas in set A passed. They were replaced with general rules before
set B ran, and there "three times per second" came out wrong. So part of set A's improvement
probably came from fitting the test.

## Limits of this test

- It is small, and each run was done once. The same model can give a different answer next time.
- Set B was written after set A's first results were known, by the same author, so it is not fully
  independent.
- The sketches were read by an AI coding assistant, not by an independent person. All sketches and
  verdicts are published so that anyone can check them.
- The sketches in these runs were tested in the simulator, not on a real board. The simulator doesn't copy
  the contact bounce of a real button.
- Only LEDs, push buttons and potentiometers were tested, the parts BreadPilot supports on the Uno so far.

## What this means for use

- For Uno projects with buttons or several steps, GPT-6 Luna is the better choice. It needs an OpenAI key,
  and the idea is sent to OpenAI.
- With the local model, compare what the project does with your idea before you rely on it. "Ready" means
  the wiring and the code passed the checks, not that the program does everything you asked.

## Data and how to repeat it

- Ideas: [`agent-uno.jsonl`](../../data/eval/agent-uno.jsonl) (set A) and
  [`agent-uno-holdout.jsonl`](../../data/eval/agent-uno-holdout.jsonl) (set B)
- Every sketch, automatic result and verdict: [`arduino-uno-r3.json`](../../data/eval/results/arduino-uno-r3.json)

```bash
npm run arduino:fetch                    # the Arduino compiler, once
npm run eval:uno                         # set A
npm run eval:uno:holdout                 # set B
npm run eval:uno:holdout -- --openai     # set B with OpenAI (OPENAI_API_KEY in .env)
```

Changed after these runs and not measured again: the model is now told to wait out a button's contact bounce,
and when the fixes for a false description break a program that ran, the program that ran is kept.

One of set A's checks, for the knob that sets the blink speed, was corrected after the second run: it had
failed a right program.

## Simulator timing against a real board

Measured on one Arduino Uno R3 compatible board with a CH340 USB chip. The same
compiled sketch ([uno-timing.ino](../../data/hardware-tests/uno-timing/uno-timing.ino)) ran in the
simulator and on the board. Times are in microseconds, the middle of three rounds.

| Measured | Simulator | Board | Difference |
|---|---|---|---|
| `delay(1000)` | 1,000,012 | 1,000,012 | 0.00 % |
| 100 × `delayMicroseconds(100)` | 9,960 | 9,956 | +0.04 % |
| 2000 × `digitalWrite` | 9,308 | 9,308 | 0.00 % |
| 2000 × `digitalRead` | 6,040 | 6,040 | 0.00 % |
| 200 × `analogRead` | 21,124 | 20,804 | +1.54 % |
| 2000 × `analogWrite` | 13,080 | 13,080 | 0.00 % |
| 2000 × whole-number math (`long`) | 10,064 | 10,064 | 0.00 % |
| 1000 × `float` math | 40,360 | 40,364 | -0.01 % |
| `analogWrite(9, 191)`: on time | 1,522 | 1,522 | 0.00 % |
| `analogWrite(9, 191)`: off time | 507 | 507 | 0.00 % |
| 97 bytes over Serial at 9600 baud | 101,320 | 100,920 | +0.40 % |

- **The largest difference is `analogRead`:** the simulator takes about 1.6 µs longer per reading
  (105.6 instead of 104.0). It was left as it is: far too small to see in an LED or a knob.
- **The board's clock** ran 0.03 % faster than the test computer's over one minute. The sketch times
  itself with the board's own clock, so the table doesn't include this.
- **Not covered:** other boards, whose clocks can be further off, a sketch's own interrupts, and
  electrical effects such as a button's contact bounce, which the simulator doesn't have.

To repeat it: `npm run timing:uno -- --board` (it replaces the program on the board).

BreadPilot is not affiliated with or endorsed by Arduino or OpenAI.
