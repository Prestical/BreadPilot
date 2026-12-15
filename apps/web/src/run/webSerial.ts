// M22 U7: the Uno R3's USB serial line through Web Serial (the desktop app's main process answers the port request), as the uploader's SerialLink; plus finding and naming the board.
import { boardName, LinkTimeout, type SerialLink } from "@breadpilot/upload";

/** The few Web Serial types we use (TypeScript's DOM library doesn't have them yet). */
interface WebSerialPort {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}
interface WebSerial {
  requestPort(o?: object): Promise<WebSerialPort>;
}

const serial = (): WebSerial | undefined => (typeof navigator !== "undefined" ? (navigator as Navigator & { serial?: WebSerial }).serial : undefined);

/** Whether this page can reach a board at all (the desktop app, or a browser with Web Serial). */
export const canReachBoard = () => !!serial();

export type FoundBoard = { ok: true; port: WebSerialPort; name: string } | { ok: false; message: string };

/** Asks for the Uno's port (call it from a click: browsers ask for one); the desktop app picks it or lists the choices. */
export async function findBoard(): Promise<FoundBoard> {
  const s = serial();
  if (!s) return { ok: false, message: "Sending to the board needs the BreadPilot desktop app." };
  try {
    const port = await s.requestPort();
    const info = port.getInfo();
    return { ok: true, port, name: boardName(info.usbVendorId, info.usbProductId) };
  } catch (e) {
    // Nothing chosen: no USB board plugged in, or the list was closed.
    if (e instanceof DOMException && e.name === "NotFoundError") return { ok: false, message: "No Arduino Uno R3 found. Plug it in with its USB cable (a charging-only cable doesn't work) and try again." };
    return { ok: false, message: `The board can't be reached: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** A Web Serial port as the uploader's line: what arrives is kept until read; a closed or pulled-out port fails every call. */
export class WebSerialLink implements SerialLink {
  private buf: number[] = [];
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private pump: Promise<void> | null = null;
  private gone: Error | null = null;
  private wake: (() => void) | null = null;
  private opened = false;

  constructor(private readonly port: WebSerialPort) {}

  async open(baud: number) {
    if (this.opened) await this.close();
    this.gone = null;
    this.buf = [];
    await this.port.open({ baudRate: baud });
    this.opened = true;
    const reader = this.port.readable!.getReader();
    this.reader = reader;
    this.pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) this.buf.push(...value);
          this.wake?.();
        }
      } catch (e) {
        this.gone = e instanceof Error ? e : new Error(String(e));
        this.wake?.();
      }
    })();
  }

  async close() {
    if (!this.opened) return;
    this.opened = false;
    try {
      await this.reader?.cancel();
    } catch {
      // Already gone.
    }
    await this.pump?.catch(() => {});
    this.reader?.releaseLock();
    this.reader = null;
    await this.port.close().catch(() => {});
  }

  async setSignals(s: { dtr: boolean; rts: boolean }) {
    await this.port.setSignals({ dataTerminalReady: s.dtr, requestToSend: s.rts });
  }

  async write(bytes: Uint8Array) {
    if (this.gone) throw this.gone;
    const w = this.port.writable!.getWriter();
    try {
      await w.write(bytes);
    } finally {
      w.releaseLock();
    }
  }

  async read(n: number, ms: number) {
    const until = Date.now() + ms;
    while (this.buf.length < n) {
      if (this.gone) throw this.gone;
      const left = until - Date.now();
      if (left <= 0) throw new LinkTimeout(`waited ${ms} ms for ${n} bytes, got ${this.buf.length}`);
      await new Promise<void>((r) => {
        const t = setTimeout(r, left);
        this.wake = () => {
          clearTimeout(t);
          r();
        };
      });
      this.wake = null;
    }
    return Uint8Array.from(this.buf.splice(0, n));
  }

  async discard() {
    this.buf = [];
  }
}
