// A simulated Uno on the far end of the serial line, written from the STK500 v1 protocol as Optiboot answers it (the commands an upload uses), with faults to switch on: a silent board, the older bootloader's speed, another chip, a flash byte that doesn't take, a cable pulled out.
import { LinkTimeout, type SerialLink } from "../src";

export interface BoardFaults {
  /** The speed the bootloader listens at (the older one on some Uno R3 boards: 57600). */
  baud?: number;
  /** Never answers (no bootloader, wrong port, port held by another program). */
  silent?: boolean;
  signature?: [number, number, number];
  /** A flash address whose written byte comes out wrong. */
  badByteAt?: number;
  /** The cable is pulled out after this many page writes. */
  cutAfterPages?: number;
}

export class SimulatedUno implements SerialLink {
  readonly flash = new Uint8Array(32768).fill(0xff);
  /** Every command byte the board took, for tests that look at the conversation. */
  readonly commands: number[] = [];
  baud = 0;
  isOpen = false;
  resets = 0;
  /** The bootloader is listening (after a reset, until "leave programming"). */
  inBootloader = false;
  programStarted = false;
  pagesWritten = 0;
  private dtr = false;
  private inbox: number[] = [];
  private outbox: number[] = [];
  private addressWords = 0;
  private cut = false;

  constructor(private readonly faults: BoardFaults = {}) {}

  async open(baud: number) {
    if (this.cut) throw new Error("device gone");
    this.baud = baud;
    this.isOpen = true;
  }
  async close() {
    this.isOpen = false;
  }
  async setSignals(s: { dtr: boolean; rts: boolean }) {
    if (this.cut) throw new Error("device gone");
    // The Uno's 100 nF capacitor turns DTR's rising edge into a short reset pulse.
    if (s.dtr && !this.dtr) {
      this.resets++;
      this.inBootloader = true;
      this.programStarted = false;
      this.inbox = [];
    }
    this.dtr = s.dtr;
  }
  async discard() {
    this.outbox = [];
  }
  async write(bytes: Uint8Array) {
    if (this.cut || !this.isOpen) throw new Error("device gone");
    // At another speed the bootloader sees noise, not commands.
    if (this.faults.silent || !this.inBootloader || this.baud !== (this.faults.baud ?? 115200)) return;
    this.inbox.push(...bytes);
    this.handle();
  }
  async read(n: number, _ms: number) {
    if (this.cut) throw new Error("device gone");
    if (this.outbox.length < n) throw new LinkTimeout(`waited for ${n} bytes, got ${this.outbox.length}`);
    return Uint8Array.from(this.outbox.splice(0, n));
  }

  /** Answers every whole command in the inbox (STK500 v1: a command, its arguments, then 0x20). */
  private handle() {
    for (;;) {
      const cmd = this.inbox[0];
      if (cmd === undefined) return;
      const len = this.lengthOf(cmd);
      if (len === null || this.inbox.length < len) return;
      const c = this.inbox.splice(0, len);
      this.commands.push(cmd);
      if (c[len - 1] !== 0x20) {
        this.outbox.push(0x15); // STK_NOSYNC
        continue;
      }
      const ok = (...data: number[]) => this.outbox.push(0x14, ...data, 0x10);
      switch (cmd) {
        case 0x30:
        case 0x50:
          ok();
          break;
        case 0x51:
          ok();
          this.inBootloader = false;
          this.programStarted = true;
          break;
        case 0x75:
          ok(...(this.faults.signature ?? [0x1e, 0x95, 0x0f]));
          break;
        case 0x55:
          this.addressWords = c[1]! | (c[2]! << 8);
          ok();
          break;
        case 0x64: {
          if (this.faults.cutAfterPages !== undefined && this.pagesWritten >= this.faults.cutAfterPages) {
            this.cut = true;
            return;
          }
          const size = (c[1]! << 8) | c[2]!;
          const at = this.addressWords * 2;
          for (let i = 0; i < size; i++) this.flash[at + i] = c[4 + i]! ^ (at + i === this.faults.badByteAt ? 0x01 : 0);
          this.pagesWritten++;
          ok();
          break;
        }
        case 0x74: {
          const size = (c[1]! << 8) | c[2]!;
          const at = this.addressWords * 2;
          ok(...this.flash.subarray(at, at + size));
          break;
        }
        default:
          ok();
      }
    }
  }

  /** A command's length in bytes with its 0x20, once enough has arrived to know it. */
  private lengthOf(cmd: number): number | null {
    if (cmd === 0x64) return this.inbox.length >= 3 ? 5 + ((this.inbox[1]! << 8) | this.inbox[2]!) : null;
    if (cmd === 0x74) return 5;
    if (cmd === 0x55) return 4;
    return 2;
  }
}

/** The flash's first `size` bytes as Intel HEX (16-byte records), so the emulator can run what the board holds. */
export function flashAsHex(flash: Uint8Array, size: number): string {
  const rec = (addr: number, type: number, data: number[]) => {
    const b = [data.length, addr >> 8, addr & 0xff, type, ...data];
    const sum = (0x100 - (b.reduce((s, x) => s + x, 0) & 0xff)) & 0xff;
    return ":" + [...b, sum].map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join("");
  };
  const lines: string[] = [];
  for (let at = 0; at < size; at += 16) lines.push(rec(at, 0, [...flash.subarray(at, Math.min(at + 16, size))]));
  lines.push(rec(0, 1, []));
  return lines.join("\n") + "\n";
}
