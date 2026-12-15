// ---------- Board ----------
export type PinType = "gpio" | "ground" | "power" | "control" | "reference" | "nc";

/** What a pin does for the rules, so a rule asks for a role and never for one board's pin name (boards beside the breadboard). */
export type PinRole = "reset" | "enable" | "adcRef" | "ioRef" | "supplyOut" | "supplyIn" | "usbPower";

export interface DocRef {
  doc: string;
  page: number;
  section?: string;
}

/** A fact taken from pinned software (e.g. the Arduino AVR core), not from a board document. */
export interface SoftwareRef {
  software: string;
  file: string;
  line?: number;
}

/** A choice BreadPilot makes (a convention, a safety margin), written as one; not a fact from a document. */
export interface DecisionRef {
  decision: string;
}

export interface BoardPin {
  phys: number;
  name: string;
  type: PinType;
  aliases?: string[];
  gpio?: number;
  adc?: number;
  functions?: string[];
  defaultFunctions?: string[];
  voltage?: number;
  voltageRange?: [number, number];
  maxLoadMa?: number;
  description?: string;
  /** Boards beside the breadboard: what the pin does for the rules. */
  role?: PinRole;
  /** Board header this socket belongs to (boards beside the breadboard). */
  header?: string;
  /** The chip's port bit, e.g. "PD2". */
  port?: string;
  /** Another socket carrying the same signal (the Uno's SDA/SCL beside AREF = A4/A5). */
  sameAs?: number;
  /** Beside the breadboard: the socket's distance from the board's USB edge along its long side (mm). */
  along?: number;
  /** A pin the layout uses last: shared with the USB serial link, or with the on-board LED. */
  avoid?: "serial" | "onboardLed";
  src: DocRef[];
}

/** Pin current limits of a chip with per-pin and per-port limits (the Uno's ATmega328P). */
export interface PinCurrent {
  recommendedMaxMa: number;
  absoluteMaxMa: number;
  outputHighMinV: number;
  outputLowMaxV: number;
  inputHighMinV: number;
  inputLowMaxV: number;
  pullUpOhms: [number, number];
  /** The internal pull-downs' range, for a chip that has them (the ATmega328P doesn't). */
  pullDownOhms?: [number, number];
  /** All current through the chip's supply and ground pins. */
  supplyPinsMaxMa: number;
  /** Pins (by name) whose sourced or sunk currents share one limit. */
  sourceGroups: { pins: string[]; maxMa: number }[];
  sinkGroups: { pins: string[]; maxMa: number }[];
  notes?: string[];
  src: DocRef[];
}

/**
 * Where the board sits. The Pico straddles the breadboard's centre: its pins are in breadboard holes
 * (its rows and columns are in the breadboard file, so parseBoard fills this in). A board "beside" the
 * breadboard lies next to it and every wire goes from a hole into one of its header sockets.
 */
export interface StraddlePlacement {
  kind: "straddle";
  firstRow: number;
  pinsPerSide: number;
  leftColumn: Column;
  rightColumn: Column;
  coveredColumns: Column[];
  freeLeft: Column[];
  freeRight: Column[];
}

export interface BesidePlacement {
  kind: "beside";
  /** The breadboard side the board lies on; its signal header faces the breadboard. */
  side: "left" | "right";
  /** The breadboard row the board's USB edge lines up with, and which way its `along` runs (-1 = toward row 1). */
  alongRow0: number;
  alongDir: 1 | -1;
  headers: { id: string; label: string; sockets: number[] }[];
  maxWiresPerSocket: number;
  src: DecisionRef[];
}

/** A build step's words for one board (placing it, plugging in and unplugging USB). */
export interface BoardStepText {
  title?: string;
  text: string;
  why?: string;
  tip?: string;
  focusHoles?: string[];
}

export type Placement = StraddlePlacement | BesidePlacement;

/** The language a board's programs are written in. */
export type CodeLanguage = "micropython" | "arduino-cpp";

/** GPIO output current facts of the board's chip (RP2350 datasheet for the Pico 2 W). */
export interface GpioCurrent {
  /** Drive strength every pad starts with (MicroPython keeps it unless the code sets another). */
  defaultDriveMa: number;
  driveStrengthsMa: number[];
  /** Guaranteed output levels at the selected drive current. */
  outputHighMinV: number;
  outputLowMaxV: number;
  /** All GPIOs together: current sourced (outputs high) and sunk (outputs low). */
  maxTotalSourceMa: number;
  maxTotalSinkMa: number;
  /** Input thresholds at IOVDD 3.3 V: at or above inputHighMinV reads 1, at or below inputLowMaxV reads 0. */
  inputHighMinV: number;
  inputLowMaxV: number;
  /** The internal pull resistors' range [min, max] in ohms. */
  pullUpOhms: [number, number];
  pullDownOhms: [number, number];
}

export interface Board {
  id: string;
  name: string;
  variants: string[];
  /** How GPIOs are named: "pico" = GPn (the default when a board file leaves it out), "arduino" = Dn and An. */
  gpioNaming?: "pico" | "arduino";
  /** The language its programs are written in; parseBoard fills it from the naming (pico → MicroPython). */
  codeLanguage?: CodeLanguage;
  /** What texts call the board in a sentence ("the Uno"); boards beside the breadboard. */
  shortName?: string;
  /** Where it sits; a board file without one straddles the centre the Pico's way (parseBoard fills it in). */
  placement: Placement;
  /** The board's own build-step words (placing it, USB in, USB out); boards beside the breadboard. */
  steps?: { place: BoardStepText & { title: string; why: string }; usb: BoardStepText; unplug: BoardStepText };
  electrical: {
    logicVoltage: number;
    gpioMaxInputVoltage: number;
    adcPinMaxInputVoltage: number;
    gpioCurrent?: GpioCurrent;
    /** The largest number the code's analog read gives (Uno analogRead: 1023). */
    adcReadMax?: number;
    /** The most current an LED's resistor is picked for on this board (a named decision in the board file). */
    ledTargetMa?: number;
    /** Per-pin and per-port current limits (ATmega328P). */
    pinCurrent?: PinCurrent;
  };
  internalGpio: { name: string; use: string }[];
  pins: BoardPin[];
}

// ---------- Breadboard ----------
export type Column = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j";
export type Side = "L" | "R";
export type RailId = "RL+" | "RL-" | "RR+" | "RR-";

export interface Hole {
  row: number;
  col: Column;
}

// ---------- Components ----------
export type LegKind = "power_in" | "ground" | "digital_in" | "digital_out" | "analog_out" | "i2c_sda" | "i2c_scl";

export interface LegDef {
  id: string;
  label: string;
  kind?: LegKind;
  /**
   * "vcc": the line can reach the component's supply voltage (a digital_out swings to it; an
   * I2C line may be pulled up to it on the module; an analog_out can rise to it).
   */
  level?: "vcc";
  voltageRange?: [number, number];
  /** power_in legs: the highest supply that is safe for the Pico (E014), when lower than voltageRange allows. */
  maxSafeVoltage?: number;
  highCurrent?: boolean;
  /** An input that switches the part ON while it is LOW (e.g. a buzzer module's PNP stage): C018. */
  activeLow?: boolean;
  /** A data line that only works with a resistor pulling it up to the part's supply (W012). */
  needsPullUp?: boolean;
}

export type ElementKind = "led" | "resistor" | "switch" | "short" | "load";

export interface ElementDef {
  kind: ElementKind;
  /** For "led": a = anode, b = cathode. */
  a: string;
  b: string;
  currentMa?: number;
  /**
   * For "switch": the contacts of one switch that are never closed together share a group (a slide
   * switch's two sides), and `closed` says how this one is closed ("slid toward outer leg 1"; the
   * default is "pressed").
   */
  group?: string;
  closed?: string;
  /**
   * For "switch": closed when nobody uses it (a ball tilt switch standing upright), so using it opens
   * the contact. The behaviour simulator's test run and the Code tab's preview start it closed.
   */
  restsClosed?: boolean;
}

export interface ComponentDef {
  id: string;
  name: string;
  category: string;
  legs: LegDef[];
  elements: ElementDef[];
  props?: Record<string, { enum?: string[]; type?: string; default: string | number }>;
  specs?: Record<string, unknown>;
}

// ---------- Build (what the user builds on the breadboard) ----------
export type GpioMode =
  | "out"
  | "pwm"
  | "in"
  | "in_pullup"
  | "in_pulldown"
  | "adc"
  | `i2c${0 | 1}_${"sda" | "scl"}`
  | `spi${0 | 1}_${"rx" | "tx" | "sck" | "csn"}`
  | `uart${0 | 1}_${"tx" | "rx"}`;

export interface Part {
  /** Reference designator, e.g. "LED1", "R1", "BTN1". */
  ref: string;
  /** Component id from the catalog, e.g. "led-5mm". */
  type: string;
  /** Leg id → hole, e.g. { anode: "27g", cathode: "28g" }. */
  legs: Record<string, string>;
  props?: Record<string, string | number>;
}

/** A wire end. `kind: "pico"` is a board pin by its number in the board file (named after the first
 * board; on the Uno it is a header socket, e.g. #17(D2)), kept so saved projects and lessons read as before. */
export type Endpoint =
  | { kind: "pico"; phys: number; label: string }
  | { kind: "hole"; row: number; col?: Column; label?: string }
  | { kind: "rail"; rail: RailId; row?: number; label?: string };

export interface Wire {
  from: Endpoint;
  to: Endpoint;
  color?: string;
}

export interface Build {
  boardId: string;
  parts: Part[];
  wires: Wire[];
  /** Keyed by GPIO name, e.g. { GP15: "out" }. */
  gpioModes: Record<string, GpioMode>;
}

// ---------- Validation ----------
export type Severity = "error" | "warning";

export interface Issue {
  code: string;
  severity: Severity;
  /** Beginner-friendly explanation. */
  message: string;
  /** Set when the problem only appears in some switch positions, e.g. "when BTN1 is pressed". */
  when?: string;
  wires?: number[];
  parts?: string[];
  pins?: string[];
}

export interface ValidationReport {
  ok: boolean;
  errors: number;
  warnings: number;
  issues: Issue[];
}
