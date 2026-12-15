// One run of an Uno program on its circuit (M22 U6): the emulated chip's pins drive solver.mjs, inputs and the ADC read the solved circuit, and the run sends the same events as the MicroPython runner (core.mjs) so the 3D table, claims and findings read it unchanged.
import { createLive } from "../live.mjs";
import { devices, readAdc, readPin, scenarioTimes, solveCircuit, stateAt } from "../solver.mjs";
import { createUno } from "./uno.mjs";

/** Virtual time run between looks at the clock, the scenario and the page (µs). */
const SLICE_US = 2_000;
const MODE_CODE = { in: 0, out: 1 };

/**
 * data: { hex, pins (board pins on port bits), model?, scenario?, inputs?, limitUs, onboardLed? (pin name), live? { sab, slots, speed } }
 * post: sends { type: "events" | "progress" | "done", ... } to the caller.
 */
export function runAvr(data, post) {
  const { hex, pins: boardPins, model, scenario, inputs, limitUs, onboardLed } = data;
  const live = data.live ? createLive(data.live) : null;
  let now = 0;

  // A check run posts every event at once; a live run posts what the page shows about 30 times a second.
  const SHOWN = new Set(["led", "actuator", "print", "end", "error", "slow", "unsimulated", "floating"]);
  let batch = [];
  let flushedAt = 0;
  const flush = () => {
    if (batch.length) post({ type: "events", events: batch });
    batch = [];
    flushedAt = performance.now();
  };
  const push = live
    ? (e) => {
        if (!SHOWN.has(e[1])) return;
        batch.push(e);
        if (batch.length >= 200 || performance.now() - flushedAt > 33) flush();
      }
    : (e) => post({ type: "events", events: [e] });

  const at = (schedule, t, fallback) => {
    let v = fallback;
    for (const [when, value] of schedule ?? []) if (when <= t) v = value;
    return v;
  };

  // ---- The pins as the program set them, by gpio (the solver's view) ----
  const pins = {};
  const nameOf = new Map(boardPins.map((p) => [p.name, p]));
  let pinsVersion = 0;
  const times = scenario ? scenarioTimes(scenario) : [];
  const cache = new Map();
  const stateNow = (t) => (live ? live.state() : stateAt(scenario ?? {}, t));
  const stateIndex = (t) => {
    if (live) return `v${live.version()}`;
    let i = 0;
    while (i < times.length && times[i] <= t) i++;
    return i;
  };
  const solveAt = (t) => {
    const key = `${stateIndex(t)}|${pinsVersion}`;
    let s = cache.get(key);
    if (!s) {
      if (cache.size > 500) cache.clear();
      s = solveCircuit(model, stateNow(t), pins);
      cache.set(key, s);
    }
    return s;
  };

  // ---- What the program read, in 100 ms buckets ----
  const fresh = new Map();
  const read = (key, t) => {
    const b = Math.floor(t / 100_000);
    let set = fresh.get(key);
    if (!set) fresh.set(key, (set = new Set()));
    set.add(b);
  };
  let lastProgress = -1;
  const progress = (t, force = false) => {
    if (live) return;
    if (!force && t - lastProgress < 100_000) return;
    lastProgress = t;
    const reads = Object.fromEntries([...fresh].map(([k, set]) => [k, [...set]]));
    fresh.clear();
    post({ type: "progress", t, reads });
  };

  // ---- What a person would see ----
  const shown = {};
  const look = (t) => {
    if (!model) return;
    const d = devices(model, solveAt(t), pins);
    for (const [ref, ma] of Object.entries(d.leds)) {
      if (shown[`led:${ref}`] !== ma) {
        shown[`led:${ref}`] = ma;
        push([t, "led", ref, ma, 0]);
      }
    }
    for (const [ref, a] of Object.entries(d.actuators)) {
      const v = `${a.on}/${a.freq}`;
      if (shown[`act:${ref}`] !== v) {
        shown[`act:${ref}`] = v;
        push([t, "actuator", ref, a.on, a.freq]);
      }
    }
  };

  // ---- Inputs: each input pin sees the solved circuit (or a raw schedule) ----
  const floating = new Set();
  const isFloating = new Map();
  // Pins with something wired to them: a floating-input note about a pin with nothing on it says nothing useful (a port read reads all its pins).
  const usedNodes = new Set();
  if (model) {
    for (const s of model.switches) usedNodes.add(s.a).add(s.b);
    for (const r of [...model.resistors, ...model.sensorResistors]) usedNodes.add(r.a).add(r.b);
    for (const p of model.pots) usedNodes.add(p.end1).add(p.wiper).add(p.end2);
    for (const l of model.leds) usedNodes.add(l.anode).add(l.cathode);
    for (const d of [...model.drivers, ...model.actuators]) usedNodes.add(d.node);
    for (const c of model.i2c) usedNodes.add(c.sda).add(c.scl);
    for (const w of model.oneWire) usedNodes.add(w.data);
  }
  const wired = new Set(model ? model.gpios.filter((g) => usedNodes.has(g.node)).map((g) => g.gpio) : []);
  let uno = null;
  const refreshInputs = (t) => {
    for (const p of boardPins) {
      const s = pins[p.gpio];
      if (s?.mode !== "in" && s !== undefined) continue;
      const pull = s?.pull ?? 0;
      let level;
      if (inputs?.pins?.[p.gpio]) level = at(inputs.pins[p.gpio], t, pull === 1 ? 1 : 0);
      else if (!model) level = pull === 1 ? 1 : 0;
      else {
        const r = readPin(model, solveAt(t), p.gpio, pull);
        isFloating.set(p.gpio, r.floating);
        level = r.level;
      }
      uno.setInput(p.name, level);
    }
  };

  const onChange = (p, state, t) => {
    now = t;
    const before = pins[p.gpio];
    pins[p.gpio] = state;
    pinsVersion++;
    if (state.mode === "pwm") push([t, "pwm", p.gpio, state.freq, state.duty]);
    else {
      if (before?.mode === "pwm") push([t, "pwm", p.gpio, 0, -1]);
      if (before?.mode !== state.mode || before?.pull !== state.pull) push([t, "mode", p.gpio, MODE_CODE[state.mode], state.pull ?? 0]);
      if (state.mode === "out") push([t, "out", p.gpio, state.level, 0]);
    }
    if (p.name === onboardLed) {
      const v = state.mode === "out" ? state.level : state.mode === "pwm" ? state.duty / 65535 : 0;
      if (shown["led:BOARD_LED"] !== v) {
        shown["led:BOARD_LED"] = v;
        push([t, "led", "BOARD_LED", v, 0]);
      }
    }
    look(t);
    refreshInputs(t);
    progress(t);
  };

  // Serial: bytes collected into lines, as the Serial Monitor shows them.
  let line = [];
  const onSerial = (b, t) => {
    if (b === 10 || line.length >= 1000) {
      push([t, "print", String.fromCharCode(...line).replace(/\r$/, "")]);
      line = [];
      if (b === 10) return;
    }
    line.push(b);
  };

  uno = createUno(hex, boardPins, {
    change: onChange,
    read: (letter, t, bits) => {
      for (const p of uno.pinsOn(letter)) {
        if (pins[p.gpio]?.mode !== "in" || (bits !== null && !(bits & (1 << p.bit)))) continue;
        read(`pin:${p.gpio}`, t);
        if (isFloating.get(p.gpio) && wired.has(p.gpio) && !floating.has(p.gpio)) {
          floating.add(p.gpio);
          push([t, "floating", p.gpio, p.name, 0]);
        }
      }
    },
    adc: (ch, t) => {
      read(`adc:${ch}`, t);
      if (inputs?.adc?.[ch]) return at(inputs.adc[ch], t, 0);
      return model ? readAdc(model, solveAt(t), ch).volts : 0;
    },
    serial: onSerial,
  });
  // Before the program starts every pin is an input without pull-up.
  for (const p of boardPins) pins[p.gpio] = { mode: "in", pull: 0 };
  refreshInputs(0);
  look(0);
  // An "unsimulated" event names its text by id: "sim.unsimulated.<id>" in data/i18n.
  if (model && (model.i2c.length || model.oneWire.length)) push([0, "unsimulated", "i2cOneWire", 0, 0]);

  let lookedVersion = live ? live.version() : -1;
  let lastBehind = 0;
  let ended = "time limit";
  let t = 0;
  try {
    while (t < limitUs) {
      let next = Math.min(t + SLICE_US, limitUs);
      const change = times.find((w) => w > t && w < next);
      if (change !== undefined) next = change;
      uno.runUntil(next);
      t = next;
      now = t;
      if (times.includes(t)) {
        refreshInputs(t);
        look(t);
      }
      if (live) {
        flush();
        if (live.pace(t) === "stop") {
          ended = "stopped";
          break;
        }
        const v = live.version();
        if (v !== lookedVersion) {
          lookedVersion = v;
          refreshInputs(t);
          look(t);
        }
        const behind = live.behind();
        if (behind > lastBehind + 1000) {
          lastBehind = behind;
          push([t, "slow", behind, 0, 0]);
        }
      }
      progress(t);
    }
    if (line.length) push([now, "print", String.fromCharCode(...line)]);
    push([now, "end", ended, 0, 0]);
  } catch (e) {
    push([now, "error", "SimulatorError", String(e?.message ?? e), String(e?.stack ?? e)]);
  }
  progress(now, true);
  flush();
  post({ type: "done" });
}
