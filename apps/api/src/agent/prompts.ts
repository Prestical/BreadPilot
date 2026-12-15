// Prompts for each pipeline stage. Kept short and concrete for a 4B model: one job
// per prompt, the allowed parts spelled out, and a small worked example.

import type { Board, PlacedBlock } from "@breadpilot/circuit-core";
import type { ChatMessage } from "./llm";
import { AGENT_PACKS, agentOf, agentPacksFor, blockVars, fill, isArduinoBoard, joinList } from "./packText";
import type { Intake, Plan } from "./schemas";
import { NOT_AVAILABLE_TEXT } from "./vocabulary";

// The parts list comes from the part packs (agent.json plan.line); what isn't available from the
// engine vocabulary minus what packs claim.
const CONTEXT = `You help complete beginners build electronics projects with a Raspberry Pi Pico 2 W on a breadboard.
The ONLY parts available are:
${AGENT_PACKS.map((p) => `- "${p.meta.kind}": ${p.agent!.plan.line}`).join("\n")}
The Pico 2 W also has its own on-board LED, an internal temperature sensor, Wi-Fi and Bluetooth, and can print to the computer over USB. These need no extra parts.
Anything else (${NOT_AVAILABLE_TEXT.join(", ")}) is NOT available.`;

const KIND_LIST = joinList(AGENT_PACKS.map((p) => `"${p.meta.kind}"`), "or");
const PLAN_HINTS = AGENT_PACKS.flatMap((p) => (p.agent!.plan.hint ? [` ${p.agent!.plan.hint}`] : [])).join("");

/**
 * M22 U10a: what the AI is told about the Arduino Uno R3: only the parts checked on its 5 V, its own
 * "L" LED, and what it doesn't have (Wi-Fi, Bluetooth, a temperature sensor). The Pico's texts above
 * stay exactly as they were (test/pico-prompts.test.ts).
 */
function unoText(board: Board) {
  const packs = agentPacksFor(board);
  return {
    context: `You help complete beginners build electronics projects with an ${board.name} on a breadboard.
The ONLY parts available are:
${packs.map((p) => `- "${p.meta.kind}": ${p.agent!.plan.line}`).join("\n")}
The ${board.name} works at 5 V. It has its own LED, marked "L" (pin D13), and can print to the computer over USB (Serial). It has no Wi-Fi, no Bluetooth and no temperature sensor of its own.
Anything else (any other part, such as buzzers, displays and sensors; Wi-Fi; Bluetooth; ${NOT_AVAILABLE_TEXT.join(", ")}) is NOT available.`,
    kindList: joinList(packs.map((p) => `"${p.meta.kind}"`), "or"),
    planHints: packs.flatMap((p) => (p.agent!.plan.hint ? [` ${p.agent!.plan.hint}`] : [])).join(""),
    emptyParts: `Use an empty list ONLY if the idea is about the ${board.name}'s own "L" LED and needs no other parts.`,
    pinRule: `Set "pin" (like "D3", or "A0" for a knob) ONLY if the user explicitly asked for that pin. Otherwise leave it out; pins are chosen automatically.`,
  };
}
/** Driver modules the code may import, e.g. "sh1106 when an OLED display is listed". */
const MODULE_RULES = AGENT_PACKS.flatMap((p) => (p.agent!.code.moduleRule ? [p.agent!.code.moduleRule] : []));

export function intakeMessages(idea: string, board?: Board): ChatMessage[] {
  return [
    {
      role: "system",
      content: `${isArduinoBoard(board) ? unoText(board!).context : CONTEXT}

Classify the user's project idea:
- "clear": you can tell which available parts are needed and what they should do.
- "vague": too general to know what to build (e.g. "something cool with lights").
- "unsupported": it needs a part that is NOT available. List those parts in unsupportedParts.
Write the title and goal in plain, friendly English. "behaviors" lists what the project does, one short sentence each.
"missing" lists what you'd need to ask a vague user. Use empty lists when nothing applies.

Example: "make an LED blink when I press a button" ->
{"clarity":"clear","title":"Button-controlled LED","goal":"Light an LED while a button is pressed.","behaviors":["When the button is pressed, the LED turns on.","When it is released, the LED turns off."],"missing":[],"unsupportedParts":[]}`,
    },
    { role: "user", content: idea },
  ];
}

export function planMessages(idea: string, intake: Intake, opts: { feedback?: string; previous?: Plan; fixError?: string } = {}, board?: Board): ChatMessage[] {
  const uno = isArduinoBoard(board) ? unoText(board!) : null;
  const extra: string[] = [];
  if (opts.previous) extra.push(`Your previous plan:\n${JSON.stringify(opts.previous)}`);
  if (opts.feedback) extra.push(`The user wants these changes: ${opts.feedback}`);
  if (opts.fixError) extra.push(`The previous plan can't be built: ${opts.fixError}\nFix the parts list so it can be built.`);
  return [
    {
      role: "system",
      content: `${uno?.context ?? CONTEXT}

Write a short beginner-friendly project plan.
- "parts": one entry per physical part, using only ${uno?.kindList ?? KIND_LIST}. Give each part a short purpose.${uno?.planHints ?? PLAN_HINTS}
  ${uno?.emptyParts ?? "Use an empty list ONLY if the idea is about the Pico's own on-board LED and needs no other parts."}
- ${uno?.pinRule ?? 'Set "pin" (like "GP15") ONLY if the user explicitly asked for that GPIO. Otherwise leave it out; pins are chosen automatically.'}
- "behavior": what the finished project does, step by step, in simple sentences.
- "questions": only for a vague idea, up to 3 short questions; otherwise empty.
Use as few parts as the idea needs.

Example for "traffic light with a button":
{"title":"Mini traffic light","goal":"Cycle red, yellow and green LEDs when a button is pressed.","behavior":["The red LED is on at the start.","Each button press moves to the next light: red, then green, then yellow."],"parts":[{"kind":"led","purpose":"stop light","color":"red"},{"kind":"led","purpose":"wait light","color":"yellow"},{"kind":"led","purpose":"go light","color":"green"},{"kind":"button","purpose":"change the light"}],"questions":[]}`,
    },
    {
      role: "user",
      content: [`Project idea: ${idea}`, `Understanding so far: ${JSON.stringify({ goal: intake.goal, behaviors: intake.behaviors, missing: intake.missing })}`, ...extra].join("\n\n"),
    },
  ];
}

/**
 * The program's import lines, merged from every wired part's pack (agent.json code.imports): `Pin` is
 * always there (the on-board LED needs it) and `import time` too (the rules ask for a sleeping main
 * loop). One block in one place, because models copy what they see and drop what isn't there.
 */
export function importBlock(blocks: PlacedBlock[], network = false): string[] {
  const from = new Map<string, string[]>([["machine", ["Pin"]]]);
  const plain: string[] = [];
  for (const kind of new Set(blocks.map((b) => b.kind))) {
    for (const line of agentOf(kind).code.imports) {
      const m = /^from (\S+) import (.+)$/.exec(line);
      if (m) {
        const names = from.get(m[1]!) ?? [];
        for (const n of m[2]!.split(",").map((x) => x.trim())) if (!names.includes(n)) names.push(n);
        from.set(m[1]!, names);
      } else if (!plain.includes(line)) plain.push(line);
    }
  }
  // Wi-Fi code always starts with network.WLAN(...) (see the network rules).
  if (network && !plain.includes("import network")) plain.push("import network");
  return [...[...from].map(([mod, names]) => `from ${mod} import ${names.join(", ")}`), ...plain.filter((l) => l !== "import time"), "import time"];
}

/** The Pico 2 W's own LED, in every pin table: it's always there, so the model never borrows a wired pin for it. */
export const ONBOARD_LED_LINE = '- the Pico 2 W\'s own on-board LED (no wiring needed): Pin("LED", Pin.OUT). It is none of the pins above; use it only if the project asks for the built-in LED.';

/** One line per wired part (agent.json code.pinLine). {n} numbers repeated parts of a kind: "", "2"… */
export function pinTable(blocks: PlacedBlock[], colors: Record<string, string>): string {
  if (!blocks.length) return '- No parts are wired. Use only the Pico 2 W\'s on-board LED: Pin("LED", Pin.OUT). (It is NOT GP25, GP16 or GP2: those are other boards or other pins.)';
  const wired = blocks.map((b) => {
    const same = blocks.filter((x) => x.kind === b.kind);
    const n = same.indexOf(b) === 0 ? "" : String(same.indexOf(b) + 1);
    return `- ${fill(agentOf(b.kind).code.pinLine, blockVars(b, undefined, { n, color: colors[b.ref] ?? "red" }))}`;
  });
  // A board fact: the on-board LED needs no wiring and is none of the wired pins.
  return [...wired, ONBOARD_LED_LINE].join("\n");
}

/** The Uno's own LED, in every pin table of a sketch (M22 U10b). */
export const UNO_LED_LINE = '- the Uno\'s own "L" LED (no wiring needed): LED_BUILTIN, with pinMode(LED_BUILTIN, OUTPUT). Use it only if the project asks for the board\'s own LED.';

/** The pin table of an Arduino sketch (agent.json arduino.pinLine); an LED's line says whether its pin can dim it. */
export function sketchPinTable(blocks: PlacedBlock[], colors: Record<string, string>, board: Board): string {
  if (!blocks.length) return `- No parts are wired. Use only the board's own LED.\n${UNO_LED_LINE}`;
  const wired = blocks.map((b) => {
    const a = agentOf(b.kind).arduino;
    if (!a) throw new Error(`The ${b.kind} pack has no Arduino text (agent.json arduino).`);
    const pwm = board.pins.find((p) => p.name === b.gpio)?.functions?.includes("PWM");
    const line = [a.pinLine, pwm ? a.pwmLine : a.noPwmLine].filter(Boolean).join(" ");
    return `- ${fill(line, blockVars(b, board, { color: colors[b.ref] ?? "red" }))}`;
  });
  return [...wired, UNO_LED_LINE].join("\n");
}

const SKETCH_SYSTEM = (board: Board) => `You write Arduino C++ (a sketch) for an ${board.name}, for a complete beginner.
Rules:
- Use ONLY the pins listed. Never use any other pin. Set each one up exactly as shown.
- A sketch has exactly two parts that the board calls: void setup() runs once (put every pinMode() there), void loop() runs again and again.
- This is C++, not Python: every statement ends with ";", blocks use { and }, comments start with //, and every variable is declared with its type before it is used (const int, int, bool, unsigned long).
- Use only the Arduino core: pinMode, digitalWrite, digitalRead, analogRead, analogWrite, delay, millis, map, constrain, random, Serial. No #include and no libraries.
- delay() takes milliseconds: delay(1000) is one second. One blink is the time on plus the time off: for N blinks per second, 1000 / N milliseconds are shared between on and off. Use the times the project gives, for every part it names.
- loop() must repeat the whole behavior forever, not only the first time.
- "Each press" means once per press: remember the last reading in a variable and act only when it changes from HIGH to LOW. A real button's contacts bounce (HIGH and LOW several times within a few milliseconds), so wait delay(30) after every change, press or release, before reading it again. "While held" means reading the button in every loop().
- To switch an LED that is also dimmed, keep on/off in a bool variable; don't digitalRead() the LED's pin.
- Make each input change exactly what the project says it changes, and nothing else.
- Before the first Serial.print(), setup() needs Serial.begin(9600);.
- Capital letters matter: pinMode, digitalWrite, HIGH, LOW, OUTPUT, INPUT_PULLUP.
- Put a short comment above each part of the code explaining what it does, in simple words.
- Indent with 2 spaces. Keep it under 60 lines. No classes.
- The ${board.name} has no Wi-Fi or Bluetooth: don't add any network code.
"explanation": 2-4 sentences telling the beginner what the program does.

Program shape (adapt it, keep this order):
// Settings
const int LED_PIN = 3;
const int BLINK_DELAY = 500;

// Set up the parts
void setup() {
  pinMode(LED_PIN, OUTPUT);
}

// Main loop
void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(BLINK_DELAY);
  digitalWrite(LED_PIN, LOW);
  delay(BLINK_DELAY);
}`;

const NETWORK_RULES = `
- Wi-Fi always starts with wlan = network.WLAN(network.STA_IF) and wlan.active(True): every other wlan call needs these two lines first.
- Joining a network is only needed to talk to other devices or the internet (web pages, a web server, MQTT, NTP time): wlan.connect(WIFI_SSID, WIFI_PASSWORD), then wait until wlan.isconnected(). Only then put WIFI_SSID, WIFI_PASSWORD and any IP address in constants at the top with a comment telling the user to fill them in. wlan.ifconfig()[0] is the Pico's own IP.
- wlan.scan() only listens: it works right after wlan.active(True) without joining a network, so it needs no SSID, password or connect code. It returns a list of tuples (ssid, bssid, channel, rssi, security, hidden): ssid is bytes (.decode() it; it is empty for hidden networks) and rssi (index 3) is the signal strength in dBm, about -30 (strong) to -90 (weak).
- If the user says not to use a password or not to connect, don't add WIFI_SSID, WIFI_PASSWORD or connect code.
- MicroPython has NO ping. To check whether a computer is reachable, open a TCP connection with socket (e.g. to port 80, 22 or 445) inside try/except and report success or failure. Explain this in "explanation".`;

/** Network instructions only when the project is about networking, so they don't leak into other code. */
export function needsNetwork(text: string): boolean {
  return /\b(wi-?fi|wlan|network|internet|online|ip|ping|https?|web|website|webpage|server|browser|phone|mqtt|api|cloud|email|ntp|bluetooth|ble)\b/i.test(text);
}

/**
 * `change` (M9): the program as it is now and what the user wants changed. The model gets the
 * current program as its own earlier answer and is asked to change it, not to write a new one, so
 * what already works stays the same. `rewired`: the parts or pins changed (the pin list above is
 * the new one).
 */
export interface CodeChange {
  code: string;
  request: string;
  rewired: boolean;
}

/** M18 18.7g: the phrases the code's claims may use (from the circuit: @breadpilot/sim claimWords). */
export interface ClaimPhrases {
  when: string[];
  then: string[];
  /** What a sensor phrase means in the test ("DHT1 temperature high" → "30 C"). */
  values?: Record<string, string>;
}

/** The claims instruction: only with phrases on both sides (a circuit with no input or output has none). */
export function claimsLine(words?: ClaimPhrases): string {
  if (!words?.when.length || !words.then.length) return "";
  const q = (a: string[]) => a.map((x) => `"${x}"`).join(", ");
  const values = Object.entries(words.values ?? {});
  const tested = values.length ? `\nIn the test, ${values.map(([k, v]) => `"${k}" means ${v}`).join("; ")}. Only claim a sensor phrase if the program reacts at that value.` : "";
  return `\nClaims: in "claims", list 1 to 4 things the program makes happen, each as {"when": ..., "then": ...}, using only these exact phrases (they are tested on a simulated circuit):
when: ${q(words.when)}
then: ${q(words.then)}
Example: {"when": "${words.when[0]}", "then": "${words.then[0]}"}. Leave "claims" empty if the program doesn't react to any of these.${tested}`;
}

export function codeMessages(plan: Plan, pins: string, references: string, fix?: { code: string; problems: string[]; claims?: { when: string; then: string }[] }, network = false, imports: string[] = ["from machine import Pin", "import time"], change?: CodeChange, words?: ClaimPhrases, board?: Board): ChatMessage[] {
  const sketch = isArduinoBoard(board);
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: sketch ? SKETCH_SYSTEM(board!) : `You write MicroPython for a Raspberry Pi Pico 2 W, for a complete beginner.
Rules:
- Use ONLY the pins listed. Never use any other GPIO. Set each one up exactly as shown.
- Start with imports. Every name you use must be imported: time.sleep needs "import time", PWM needs "from machine import PWM", random.randint needs "import random".
- Use a "while True:" main loop with a short time.sleep() so it doesn't run flat out.
- Put a short comment above each part of the code explaining what it does, in simple words.
- Indent with 4 spaces. Keep it under 60 lines. No classes.
- Only use modules built into MicroPython on the Pico 2 W (machine, time, random, math, network, socket, urequests, json, ntptime)${MODULE_RULES.length ? `, plus ${MODULE_RULES.join(", ")} (its file is provided)` : ""}. No pip packages.
- Every name you use must be defined first (no typos: BLINK_DELAY is not BLINK).${network ? NETWORK_RULES : "\n- This project doesn't use Wi-Fi: don't add any network code or Wi-Fi settings."}
"explanation": 2-4 sentences telling the beginner what the program does.

Program shape (adapt it, keep this order):
from machine import Pin
import time

# Settings
BLINK_DELAY = 0.5

# Set up the parts
led = Pin(16, Pin.OUT)

# Main loop
while True:
    led.toggle()
    time.sleep(BLINK_DELAY)`,
    },
    {
      role: "user",
      content: `Project: ${plan.title}
Goal: ${plan.goal}
Behavior:
${plan.behavior.map((b) => `- ${b}`).join("\n")}

Pins (already wired, use exactly these):
${pins}
${sketch ? "" : `
Imports: start the program with these lines. Below them, add an import line for any other module you use (for example "import random").
${imports.join("\n")}
`}${references ? `\nReference notes from the official documentation:\n${references}` : ""}${claimsLine(words)}`,
    },
  ];
  if (change) {
    messages.push(
      { role: "assistant", content: JSON.stringify({ code: change.code, explanation: "(the program as it is now)" }) },
      {
        role: "user",
        content: `The user wants this change: ${change.request}
Change the program above for it. Keep everything that isn't part of the change the same: the same names, settings and structure. Change only what is needed, then return the whole program.${change.rewired ? "\nThe parts or pins changed: use exactly the pins listed above, set up any new part, and remove the code for parts that are no longer listed." : ""}`,
      },
    );
  }
  if (fix) {
    messages.push(
      { role: "assistant", content: JSON.stringify({ code: fix.code, explanation: "(previous attempt)", ...(fix.claims?.length ? { claims: fix.claims } : {}) }) },
      { role: "user", content: `That code has problems:\n${fix.problems.map((p) => `- ${p}`).join("\n")}\nFix every problem: where a line is given, write it exactly like that. Keep the rest of the program as it is, and return the whole corrected program.` },
    );
  }
  return messages;
}
