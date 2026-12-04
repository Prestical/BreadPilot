// 20.6b: a running program's buzzers are heard (Web Audio, quiet, with a mute in the run bar). Each
// buzzer gets one oscillator that follows the simulator: a passive buzzer plays the PWM frequency it
// is driven at (loudest at 50 % duty, silent when held on with no tone, like the real part); an
// active buzzer plays its own fixed pitch (the pack's toneHz) while switched on. Nothing sounds once
// the run stops, is closed or is muted.
import { PACKS } from "@breadpilot/circuit-core";

export type BuzzerKind = "passive-buzzer" | "active-buzzer";
export interface Buzzer {
  kind: BuzzerKind;
  /** An active buzzer's own pitch. */
  toneHz: number;
}
export interface Tone {
  freq: number;
  /** 0-1 before the master volume. */
  level: number;
}

/** The pitch small active buzzers have when their pack records none. */
export const ACTIVE_TONE_HZ = 2300;
/** The master volume: quiet, a square wave is loud. */
export const VOLUME = 0.05;
/** Pitches outside hearing are not played. */
const AUDIBLE: [number, number] = [20, 20000];

/** The buzzers among a circuit's actuators (motors and the like make no sound here). */
export function buzzersOf(actuators: { ref: string; name: string }[]): Record<string, Buzzer> {
  const out: Record<string, Buzzer> = {};
  for (const a of actuators) {
    if (a.name !== "passive-buzzer" && a.name !== "active-buzzer") continue;
    const raw = PACKS.find((p) => p.part.id === a.name)?.part.specs?.toneHz as unknown;
    const hz = Number(raw && typeof raw === "object" ? (raw as { value?: unknown }).value : raw);
    out[a.ref] = { kind: a.name, toneHz: hz > 0 ? hz : ACTIVE_TONE_HZ };
  }
  return out;
}

/** What one buzzer plays for the simulator's state of it (on 0-1, freq of its PWM), or null. */
export function toneOf(b: Buzzer, s: { on: number; freq: number } | undefined): Tone | null {
  const on = s?.on ?? 0;
  if (on <= 0) return null;
  if (b.kind === "active-buzzer") return { freq: b.toneHz, level: on };
  // A passive buzzer needs a tone; a square wave's pitch is strongest at 50 % duty.
  const freq = s?.freq ?? 0;
  if (on >= 1 || freq < AUDIBLE[0] || freq > AUDIBLE[1]) return null;
  return { freq, level: Math.sin(Math.PI * on) };
}

/** Every buzzer's tone right now; empty when nothing should be heard. */
export function tonesOf(buzzers: Record<string, Buzzer>, modules: Record<string, { on: number; freq: number }>, playing: boolean): Record<string, Tone> {
  const out: Record<string, Tone> = {};
  if (!playing) return out;
  for (const [ref, b] of Object.entries(buzzers)) {
    const t = toneOf(b, modules[ref]);
    if (t) out[ref] = t;
  }
  return out;
}

/** The speakers: one oscillator per sounding buzzer, faded in and out so changes don't click. */
export class BuzzerOut {
  private ctx: AudioContext | null = null;
  private voices = new Map<string, { osc: OscillatorNode; gain: GainNode }>();

  play(tones: Record<string, Tone>) {
    if (Object.keys(tones).length === 0 && this.voices.size === 0) return;
    const ctx = this.context();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [ref, v] of this.voices) {
      if (tones[ref]) continue;
      v.gain.gain.setTargetAtTime(0, now, 0.01);
      v.osc.stop(now + 0.08);
      this.voices.delete(ref);
    }
    for (const [ref, t] of Object.entries(tones)) {
      let v = this.voices.get(ref);
      if (!v) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        gain.gain.value = 0;
        osc.connect(gain).connect(ctx.destination);
        osc.frequency.value = t.freq;
        osc.start();
        v = { osc, gain };
        this.voices.set(ref, v);
      }
      v.osc.frequency.setTargetAtTime(t.freq, now, 0.005);
      v.gain.gain.setTargetAtTime(VOLUME * t.level, now, 0.01);
    }
  }

  private context(): AudioContext | null {
    if (!this.ctx) {
      if (typeof AudioContext === "undefined") return null;
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }
}
