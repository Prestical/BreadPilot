// Turns the verified board JSON into plain sentences for RAG.
// The local LLM reads this text instead of the pinout image. Regenerate with
// `npm run gen:pinout`; a test fails if the committed file is out of date.

import { picoFreeHoles, picoPinHole } from "./breadboard";
import type { BesidePlacement, Board, BoardPin } from "./types";

const TYPE_TEXT: Record<BoardPin["type"], string> = {
  gpio: "a general-purpose input/output (GPIO) pin",
  ground: "a ground (GND) pin. Use it for the minus (−) side of parts",
  power: "a power pin",
  control: "a control pin",
  reference: "a reference-voltage pin",
  nc: "not connected",
};

const prettyFn = (f: string) => f.replace(/_/g, " ").replace("CSN", "CSn");

function pinSentence(p: BoardPin): string {
  const names = [p.name, ...(p.aliases ?? [])];
  const side = p.phys <= 20 ? "left" : "right";
  const h = picoPinHole(p.phys);
  const free = picoFreeHoles(p.phys).map((x) => `${x.row}${x.col}`).join(" or ");
  let s = `Physical pin ${p.phys} is ${names.join(" / ")}. It is ${TYPE_TEXT[p.type]}.`;
  if (p.type === "gpio") {
    s += ` In MicroPython it is Pin(${p.gpio}).`;
    if (p.adc !== undefined) s += ` It can also read analog voltages (ADC${p.adc}, use machine.ADC(${p.gpio})).`;
    const other = (p.functions ?? []).filter((f) => !f.startsWith("ADC"));
    if (other.length) s += ` Other functions: ${other.map(prettyFn).join(", ")}.`;
    else s += " It has no I2C/SPI/UART function, only digital I/O and PWM.";
  }
  if (p.type === "power") {
    s += p.voltageRange ? ` Allowed range: ${p.voltageRange[0]}-${p.voltageRange[1]} V.` : ` Voltage: ${p.voltage} V.`;
  }
  if (p.description) s += ` ${p.description}`;
  s += ` On the breadboard it sits on the ${side} side in hole ${h.row}${h.col}; plug jumpers into hole ${free}.`;
  const src = p.src.map((r) => `${r.doc} p.${r.page}${r.section ? ` §${r.section}` : ""}`).join("; ");
  return `- ${s} (Source: ${src})`;
}

const pinRef = (p: BoardPin) => (p.type === "gpio" ? `${p.name} (pin ${p.phys})` : `pin ${p.phys}`);

/** Grouped facts, so questions like "which pins are ADC?" match one chunk. */
function summaryLines(board: Board): string[] {
  const pins = board.pins;
  const of = (type: BoardPin["type"]) => pins.filter((p) => p.type === type);
  const adc = pins.filter((p) => p.adc !== undefined);
  const gpio = of("gpio");
  const lines = [
    `- Analog input (ADC) pins: ${adc.map((p) => `${p.name} (pin ${p.phys}, ADC${p.adc})`).join(", ")}. No other pin can read analog voltages.`,
    `- Ground (GND) pins: ${of("ground").map((p) => `pin ${p.phys}${p.aliases?.length ? ` (${p.aliases.join("/")})` : ""}`).join(", ")}. All are connected together on the board.`,
    `- Power pins: ${of("power").map((p) => `${p.name} (pin ${p.phys})`).join(", ")}. Use 3V3 (pin 36) to power 3.3 V parts.`,
    `- Control and reference pins: ${[...of("control"), ...of("reference")].map((p) => `${p.name} (pin ${p.phys})`).join(", ")}.`,
    `- GPIO pins on the header: ${gpio.length} in total, ${gpio.map((p) => p.name).join(", ")}.`,
  ];
  const fns = new Map<string, BoardPin[]>();
  for (const p of gpio) for (const f of p.functions ?? []) if (!f.startsWith("ADC")) fns.set(f, [...(fns.get(f) ?? []), p]);
  for (const [fn, list] of [...fns].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`- ${prettyFn(fn)} can be on: ${list.map(pinRef).join(", ")}.`);
  }
  return lines;
}

const srcText = (p: BoardPin) => p.src.map((r) => `${r.doc} p.${r.page}${r.section ? ` §${r.section}` : ""}`).join("; ");

/** A board beside the breadboard (the Uno): sockets in headers, Arduino C++ names. */
function besideMarkdown(board: Board): string {
  const place = board.placement as BesidePlacement;
  const header = (p: BoardPin) => place.headers.find((h) => h.id === p.header)!;
  const c = board.electrical.pinCurrent;
  const sentence = (p: BoardPin): string => {
    const names = [p.name, ...(p.aliases ?? [])];
    let s = `Socket ${p.phys} (${header(p).label} header) is ${names.join(" / ")}. It is ${TYPE_TEXT[p.type]}.`;
    if (p.sameAs !== undefined) s += ` It carries the same signal as socket ${p.sameAs} (${board.pins.find((q) => q.phys === p.sameAs)!.name}).`;
    if (p.type === "gpio" && p.gpio !== undefined) {
      s += p.adc !== undefined ? ` In Arduino C++ it is ${p.name}: analogRead(${p.name}) reads 0-${board.electrical.adcReadMax ?? 1023}, and it also works as digital pin ${p.gpio}.` : ` In Arduino C++ it is pin ${p.gpio}, e.g. digitalWrite(${p.gpio}, HIGH).`;
      if (p.functions?.includes("PWM")) s += ` It has PWM: analogWrite(${p.gpio}, 0-255).`;
      const other = (p.functions ?? []).filter((f) => !f.startsWith("ADC") && f !== "PWM");
      if (other.length) s += ` Other functions: ${other.map(prettyFn).join(", ")}.`;
    }
    if (p.type === "power") s += p.voltageRange ? ` Allowed range: ${p.voltageRange[0]}-${p.voltageRange[1]} V.` : ` Voltage: ${p.voltage} V.`;
    if (p.maxLoadMa) s += ` At most ${p.maxLoadMa} mA.`;
    if (p.description && p.type !== "nc" && !(p.maxLoadMa && p.description.includes("mA"))) s += ` ${p.description}`;
    return `- ${s} (Source: ${srcText(p)})`;
  };
  const of = (type: BoardPin["type"]) => board.pins.filter((p) => p.type === type);
  const gpio = of("gpio").filter((p) => p.sameAs === undefined);
  const pwm = gpio.filter((p) => p.functions?.includes("PWM"));
  const lines = [
    `# ${board.name} pinout (generated from verified data, do not edit)`,
    "",
    `The ${board.shortName} lies beside the breadboard; each jumper wire goes from a breadboard hole into one of its header sockets (one wire per socket). Its programs are written in Arduino C++. Logic level ${board.electrical.logicVoltage} V.`,
    `Socket numbering (BreadPilot's): ${place.headers.map((h) => `${h.label} = sockets ${h.sockets[0]}-${h.sockets.at(-1)}`).join(", ")}.`,
    "",
    "## Summary",
    `- Analog input pins: ${gpio.filter((p) => p.adc !== undefined).map((p) => p.name).join(", ")} (analogRead, 0-${board.electrical.adcReadMax ?? 1023} for 0-${board.electrical.adcPinMaxInputVoltage} V). They also work as digital pins.`,
    `- PWM pins (analogWrite): ${pwm.map((p) => p.name).join(", ")}.`,
    `- Digital pins: ${gpio.filter((p) => p.adc === undefined).map((p) => p.name).join(", ")}. ${gpio.filter((p) => p.avoid === "serial").map((p) => p.name).join(" and ")} are shared with the USB serial link; ${gpio.filter((p) => p.avoid === "onboardLed").map((p) => p.name).join(", ")} also lights the on-board LED.`,
    `- Ground (GND) sockets: ${of("ground").map((p) => p.phys).join(", ")}. All are connected together on the board.`,
    `- Power sockets: ${of("power").map((p) => `${p.name} (socket ${p.phys})`).join(", ")}.`,
    ...(c ? [`- Current: at most ${c.recommendedMaxMa} mA per I/O pin (absolute maximum ${c.absoluteMaxMa} mA), at most ${c.supplyPinsMaxMa} mA through the chip's supply pins. Inputs have internal pull-ups (${c.pullUpOhms[0] / 1000}-${c.pullUpOhms[1] / 1000} kΩ) and ${c.pullDownOhms ? "pull-downs" : "no pull-downs"}.`] : []),
    "",
    "## Sockets",
    ...board.pins.map(sentence),
    "",
  ];
  return lines.join("\n");
}

export function pinoutMarkdown(board: Board): string {
  if (board.placement?.kind === "beside") return besideMarkdown(board);
  const lines = [
    `# ${board.name} pinout (generated from verified data, do not edit)`,
    "",
    `Variants: ${board.variants.join(", ")}. GPIO logic level is ${board.electrical.logicVoltage} V. Never connect 5 V to a GPIO.`,
    "Pin numbering: with the USB connector at the top, pin 1 is top-left, pins 1-20 run down the left side and pins 21-40 run up the right side (pin 40 is top-right).",
    "",
    "## Summary",
    ...summaryLines(board),
    "",
    "## Pins",
    ...board.pins.map(pinSentence),
    "",
    "## GPIOs used inside the board (not on any pin)",
    ...board.internalGpio.map((g) => `- ${g.name}: ${g.use}. Do not use it in projects.`),
    "",
  ];
  return lines.join("\n");
}
