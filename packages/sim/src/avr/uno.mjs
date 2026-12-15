// The Uno's ATmega328P on avr8js (M22 U6): runs a compiled .hex and reports each board pin as the program leaves it (output level, input with or without pull-up, or PWM duty from the timer registers), its ADC reads and Serial bytes.
import { ADCMuxInputType, AVRADC, AVRIOPort, AVRTimer, AVRUSART, CPU, PinState, adcConfig, avrInstruction, portBConfig, portCConfig, portDConfig, timer0Config, timer1Config, timer2Config, usart0Config } from "avr8js";

/** The Uno's clock: 16 MHz crystal (Arduino's datasheet). */
export const UNO_HZ = 16_000_000;
const FLASH_BYTES = 0x8000;

/** Reads Intel HEX (what avr-gcc and arduino-cli write) into program memory as 16-bit words. */
export function loadHex(hex) {
  const bytes = new Uint8Array(FLASH_BYTES);
  let base = 0;
  for (const raw of hex.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line[0] !== ":") throw new Error(`not an Intel HEX line: ${line.slice(0, 20)}`);
    const n = parseInt(line.slice(1, 3), 16);
    const addr = parseInt(line.slice(3, 7), 16);
    const type = parseInt(line.slice(7, 9), 16);
    const data = line.slice(9, 9 + n * 2);
    if (type === 0) {
      for (let i = 0; i < n; i++) {
        const at = base + addr + i;
        if (at >= FLASH_BYTES) throw new Error("program larger than the ATmega328P's flash");
        bytes[at] = parseInt(data.slice(i * 2, i * 2 + 2), 16);
      }
    } else if (type === 1) break;
    else if (type === 2) base = parseInt(data, 16) * 16;
    else if (type === 4) base = parseInt(data, 16) * 65536;
  }
  return new Uint16Array(bytes.buffer);
}

const PORTS = { B: portBConfig, C: portCConfig, D: portDConfig };
const portLetter = (portAddr) => Object.keys(PORTS).find((k) => PORTS[k].PORT === portAddr);

/** Each timer's two compare outputs: which port bit they drive and where their COM bits sit (ATmega328P datasheet, timer chapters). */
const TIMERS = [timer0Config, timer1Config, timer2Config].map((cfg, i) => ({
  cfg,
  wide: i === 1,
  outputs: [
    { ocr: cfg.OCRA, comShift: 6, port: portLetter(cfg.compPortA), bit: cfg.compPinA },
    { ocr: cfg.OCRB, comShift: 4, port: portLetter(cfg.compPortB), bit: cfg.compPinB },
  ],
}));

/** Timer 1's TOP in its fixed-top PWM modes (WGM 1-3 phase correct, 5-7 fast). */
const WIDE_TOP = { 1: 255, 2: 511, 3: 1023, 5: 255, 6: 511, 7: 1023 };

const LEVEL = { [PinState.High]: { mode: "out", level: 1 }, [PinState.Low]: { mode: "out", level: 0 }, [PinState.Input]: { mode: "in", pull: 0 }, [PinState.InputPullUp]: { mode: "in", pull: 1 } };
const same = (a, b) => a.mode === b.mode && a.level === b.level && a.pull === b.pull && a.duty === b.duty && a.freq === b.freq;

/**
 * pins: the board's pins that sit on a port bit, [{ name, gpio, port: "PB5" }] from the board file.
 * on: { change(pin, state, us), read(portLetter, us, testedBits | null), adc(channel, us) → volts, serial(byte, us) }.
 */
/**
 * The bits of a PIN register read that the program tests, when the code shows them: SBIC/SBIS's bit,
 * or the register or constant the next instruction ANDs the loaded byte with (digitalRead's
 * "ld r30, X; and r30, r29"); null when it can't tell, so every input on the port counts as read.
 */
function testedBits(cpu) {
  const op = cpu.progMem[cpu.pc];
  if ((op & 0xfd00) === 0x9900) return 1 << (op & 7);
  const d = (op & 0x1f0) >> 4;
  const next = cpu.progMem[cpu.pc + ((op & 0xfe0f) === 0x9000 ? 2 : 1)];
  if ((next & 0xfc00) === 0x2000) {
    const nd = (next & 0x1f0) >> 4;
    const nr = (next & 0xf) | ((next & 0x200) >> 5);
    if (nd === d && nr !== d) return cpu.data[nr];
    if (nr === d && nd !== d) return cpu.data[nd];
  }
  if ((next & 0xf000) === 0x7000 && ((next & 0xf0) >> 4) + 16 === d) return ((next & 0xf00) >> 4) | (next & 0xf);
  return null;
}

export function createUno(hex, pins, on = {}) {
  const cpu = new CPU(loadHex(hex));
  const now = () => (cpu.cycles / UNO_HZ) * 1e6;
  for (const t of TIMERS) new AVRTimer(cpu, t.cfg);
  const usart = new AVRUSART(cpu, usart0Config, UNO_HZ);
  usart.onByteTransmit = (b) => on.serial?.(b, now());
  const adc = new AVRADC(cpu, adcConfig);
  adc.onADCRead = (input) => {
    const volts = input.type === ADCMuxInputType.SingleEnded ? (on.adc?.(input.channel, now()) ?? 0) : input.type === ADCMuxInputType.Constant ? input.voltage : 0;
    const raw = Math.min(1023, Math.max(0, Math.floor((volts / adc.referenceVoltage) * 1024)));
    cpu.addClockEvent(() => adc.completeADCRead(raw), adc.sampleCycles);
  };
  const ports = Object.fromEntries(Object.entries(PORTS).map(([k, cfg]) => [k, new AVRIOPort(cpu, cfg)]));

  const list = pins.flatMap((p) => {
    const m = /^P([BCD])(\d)$/.exec(p.port ?? "");
    return m ? [{ ...p, letter: m[1], bit: Number(m[2]) }] : [];
  });
  const byBit = new Map(list.map((p) => [`${p.letter}${p.bit}`, p]));

  /** The PWM a compare output gives its pin now, or null when the timer doesn't drive it (COM bits off, pin not an output, timer stopped). */
  const pwmOf = (t, o) => {
    const d = cpu.data;
    const com = (d[t.cfg.TCCRA] >> o.comShift) & 3;
    if (com < 2 || !(d[PORTS[o.port].DDR] & (1 << o.bit))) return null;
    const div = t.cfg.dividers[d[t.cfg.TCCRB] & 7];
    if (!div) return null;
    const wgm = (d[t.cfg.TCCRA] & 3) | (((d[t.cfg.TCCRB] >> 3) & (t.wide ? 3 : 1)) << 2);
    const top = t.wide ? WIDE_TOP[wgm] : 255;
    if (!top) return null;
    const fast = t.wide ? wgm >= 5 : wgm === 3 || wgm === 7;
    const ocr = t.wide ? d[o.ocr] | (d[o.ocr + 1] << 8) : d[o.ocr];
    let duty = Math.min(1, fast ? (ocr + 1) / (top + 1) : ocr / top);
    if (com === 3) duty = 1 - duty;
    return { mode: "pwm", duty: Math.round(duty * 65535), freq: Math.round(UNO_HZ / (div * (fast ? top + 1 : 2 * top))) };
  };
  const pwmPins = new Map();
  for (const t of TIMERS) for (const o of t.outputs) pwmPins.set(`${o.port}${o.bit}`, [t, o]);

  const pwmOutput = new Map(list.map((p) => [p, pwmPins.get(`${p.letter}${p.bit}`)]));
  const stateOf = (p) => {
    const pwm = pwmOutput.get(p);
    return (pwm && pwmOf(pwm[0], pwm[1])) || LEVEL[ports[p.letter].pinState(p.bit)];
  };
  const last = new Map(list.map((p) => [p.name, stateOf(p)]));
  const onPort = Object.fromEntries(Object.keys(PORTS).map((k) => [k, list.filter((p) => p.letter === k)]));
  /** Compares the pins (all, or one port's) with their last state; only real changes are reported (a PWM pin's own toggling isn't one). */
  const refresh = (which = list) => {
    for (const p of which) {
      const s = stateOf(p);
      if (!same(s, last.get(p.name))) {
        last.set(p.name, s);
        on.change?.(p, s, now());
      }
    }
  };
  // A program without delay() writes its pins all the time: only the written port is looked at.
  for (const [k, port] of Object.entries(ports)) port.addListener(() => refresh(onPort[k]));
  // A timer register write changes PWM; it is looked at on the next clock tick, after the write lands.
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    cpu.addClockEvent(() => {
      queued = false;
      refresh();
    }, 1);
  };
  for (const t of TIMERS) {
    const addrs = [t.cfg.TCCRA, t.cfg.TCCRB, ...t.outputs.flatMap((o) => (t.wide ? [o.ocr, o.ocr + 1] : [o.ocr]))];
    for (const addr of addrs) {
      const prev = cpu.writeHooks[addr];
      cpu.writeHooks[addr] = (value, old, a, mask) => {
        const r = prev ? prev(value, old, a, mask) : false;
        later();
        return r;
      };
    }
  }
  // Reading a PIN register is how digitalRead looks at an input; the bits it then tests say which pins.
  for (const [letter, cfg] of Object.entries(PORTS)) {
    cpu.readHooks[cfg.PIN] = (addr) => {
      on.read?.(letter, now(), testedBits(cpu));
      return cpu.data[addr];
    };
  }

  return {
    cpu,
    now,
    /** Each pin's state now, by name. */
    states: () => new Map(last),
    /** What an input pin sees from the circuit (1 = high). */
    setInput(name, high) {
      const p = list.find((x) => x.name === name);
      if (p) ports[p.letter].setPin(p.bit, !!high);
    },
    /** The board pins on a port, for reads. */
    pinsOn: (letter) => onPort[letter],
    pin: (letter, bit) => byBit.get(`${letter}${bit}`),
    /** Runs until virtual time reaches `us` microseconds. */
    runUntil(us) {
      const end = (us / 1e6) * UNO_HZ;
      while (cpu.cycles < end) {
        avrInstruction(cpu);
        // tick() only when it has something to do: most instructions have no timer event and no interrupt due.
        const next = cpu.nextClockEvent;
        if ((next && next.cycles <= cpu.cycles) || (cpu.nextInterrupt >= 0 && cpu.interruptsEnabled)) cpu.tick();
      }
    },
  };
}
