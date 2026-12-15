// M22 U7: uploads a program to an Arduino Uno R3 through its bootloader, as avrdude's "arduino" programmer does: reset by the DTR line, sync, check the chip's signature, write 128-byte flash pages, read every page back, leave (STK500 version 1, the protocol Optiboot answers).
import { readHex, type FlashImage } from "./hex";

/** The serial line to the board; the web app gives one over Web Serial, the tests a simulated bootloader. */
export interface SerialLink {
  /** Opens the port at this speed (8 data bits, no parity, 1 stop bit), closing it first if it is open. */
  open(baud: number): Promise<void>;
  close(): Promise<void>;
  /** Sets the DTR and RTS lines; going from false to true resets an Uno. */
  setSignals(s: { dtr: boolean; rts: boolean }): Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  /** Reads exactly `n` bytes, or throws LinkTimeout after `ms`; any other throw means the line is gone. */
  read(n: number, ms: number): Promise<Uint8Array>;
  /** Drops what has arrived and not been read. */
  discard(): Promise<void>;
}

export class LinkTimeout extends Error {}

export type UploadErrorCode = "bad-hex" | "too-big" | "no-sync" | "wrong-chip" | "protocol" | "verify" | "lost";

/** What each failure says, in plain English ({places} filled from the values). */
const TEXTS: Record<string, string> = {
  "upload.badHex": "The compiled program can't be read ({detail}).",
  "upload.lost": "The connection to the board was lost. Is the USB cable still in? Try again.",
  "upload.noSync": "The board didn't answer. Check the USB cable, close the Arduino IDE or any serial monitor using the board, and try again.",
  "upload.protocol": "The board answered {got} to command {command}, which isn't the bootloader's answer. Try again.",
  "upload.stoppedAnswering": "The board stopped answering in the middle of the upload. Is the USB cable still in? Try again.",
  "upload.tooBig": "The program is {bytes} bytes; the Uno takes at most {max}.",
  "upload.verify": "The board kept a different byte at address {address} than was sent, so the program may not run. Try again; if it happens again, the board's flash may be worn.",
  "upload.wrongChip": "This board's chip answered {got}, not the ATmega328P's {want}, so it isn't an Arduino Uno R3. Nothing was written.",
};

/** An upload that failed: `code` says the kind, `message` what happened and what to do. */
export class UploadError extends Error {
  constructor(
    readonly code: UploadErrorCode,
    key: string,
    values: Record<string, string | number> = {},
  ) {
    super((TEXTS[key] ?? key).replace(/\{(\w+)\}/g, (whole, name: string) => (values[name] === undefined ? whole : String(values[name]))));
  }
}

export interface UploadProgress {
  stage: "reset" | "sync" | "write" | "verify" | "done";
  /** Bytes written or checked so far, and in all (write and verify). */
  done: number;
  total: number;
}

export interface UploadOptions {
  /** Speeds to try in order: Optiboot (the Uno's bootloader since 2011) at 115200, the older one some Uno R3 boards keep at 57600. */
  bauds?: number[];
  onProgress?: (p: UploadProgress) => void;
  /** Waiting between steps; the tests pass a quick one. */
  wait?: (ms: number) => Promise<void>;
  /** How long one answer may take (ms). */
  answerMs?: number;
}

export interface UploadResult {
  bytes: number;
  baud: number;
}

/** The ATmega328P's signature bytes (datasheet §28.3): the Uno's chip. */
export const ATMEGA328P = [0x1e, 0x95, 0x0f] as const;
/** Flash the Uno's boards.txt allows for a program (32 KB less Optiboot's 512 bytes). */
export const UNO_MAX_BYTES = 32256;
/** The ATmega328P's flash page in bytes (datasheet §28.5). */
export const PAGE = 128;

const STK = { ok: 0x10, insync: 0x14, eop: 0x20, getSync: 0x30, enterProg: 0x50, leaveProg: 0x51, loadAddress: 0x55, progPage: 0x64, readPage: 0x74, readSign: 0x75 } as const;
/** Sync tries per speed: Optiboot listens for about a second after the reset. */
const SYNC_TRIES = 5;

const hex2 = (b: number) => b.toString(16).toUpperCase().padStart(2, "0");

/** A connection to the board's bootloader: one command at a time, and the reset-and-sync that opens it. */
function bootloader(link: SerialLink, opts: UploadOptions, total: number) {
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const answerMs = opts.answerMs ?? 500;
  const progress = opts.onProgress ?? (() => {});

  /** Sends a command (its end mark added) and reads `n` answer bytes between "in sync" and "ok". */
  const ask = async (cmd: number[], n = 0): Promise<Uint8Array> => {
    try {
      await link.write(Uint8Array.from([...cmd, STK.eop]));
      const got = await link.read(n + 2, answerMs);
      if (got[0] !== STK.insync || got[n + 1] !== STK.ok) throw new UploadError("protocol", "upload.protocol", { got: [...got].map(hex2).join(" "), command: hex2(cmd[0]!) });
      return got.slice(1, n + 1);
    } catch (e) {
      if (e instanceof UploadError) throw e;
      if (e instanceof LinkTimeout) throw new UploadError("lost", "upload.stoppedAnswering");
      throw new UploadError("lost", "upload.lost");
    }
  };

  /** Resets the board into its bootloader and syncs with it; false when it doesn't answer at this speed. */
  const connectAt = async (baud: number): Promise<boolean> => {
    progress({ stage: "reset", done: 0, total });
    await link.open(baud);
    // As avrdude: both lines off, then on; the Uno's reset circuit turns the edge into a short reset.
    await link.setSignals({ dtr: false, rts: false });
    await wait(250);
    await link.setSignals({ dtr: true, rts: true });
    await wait(50);
    await link.discard();
    progress({ stage: "sync", done: 0, total });
    for (let i = 0; i < SYNC_TRIES; i++) {
      try {
        await link.write(Uint8Array.from([STK.getSync, STK.eop]));
        const got = await link.read(2, 200);
        if (got[0] === STK.insync && got[1] === STK.ok) return true;
      } catch (e) {
        if (!(e instanceof LinkTimeout)) throw new UploadError("lost", "upload.lost");
      }
      await link.discard();
    }
    await link.close();
    return false;
  };

  /** Tries each speed in turn; the speed that answered, or throws no-sync. */
  const connect = async (): Promise<number> => {
    for (const b of opts.bauds ?? [115200, 57600]) if (await connectAt(b)) return b;
    throw new UploadError("no-sync", "upload.noSync");
  };

  /** Reads the chip's signature and refuses anything but the ATmega328P. */
  const checkChip = async (): Promise<void> => {
    const sig = [...(await ask([STK.readSign], 3))];
    if (sig.some((b, i) => b !== ATMEGA328P[i])) throw new UploadError("wrong-chip", "upload.wrongChip", { got: sig.map(hex2).join(" "), want: ATMEGA328P.map(hex2).join(" ") });
  };

  return { ask, connect, checkChip, progress };
}

/** Wakes the board's bootloader and checks its chip, writing nothing (the board then restarts its own program); resolves with the speed that answered. */
export async function checkUno(link: SerialLink, opts: UploadOptions = {}): Promise<{ baud: number }> {
  const b = bootloader(link, opts, 0);
  const baud = await b.connect();
  try {
    await b.checkChip();
    await b.ask([STK.leaveProg]);
    return { baud };
  } finally {
    await link.close().catch(() => {});
  }
}

/** Sends a program (Intel HEX text, or its flash image) to an Uno on `link`; resolves when it is written and read back the same, else throws UploadError. */
export async function uploadToUno(link: SerialLink, program: string | FlashImage, opts: UploadOptions = {}): Promise<UploadResult> {
  let image: FlashImage;
  try {
    image = typeof program === "string" ? readHex(program) : program;
  } catch (e) {
    throw new UploadError("bad-hex", "upload.badHex", { detail: e instanceof Error ? e.message : String(e) });
  }
  if (image.bytes.length > UNO_MAX_BYTES) throw new UploadError("too-big", "upload.tooBig", { bytes: image.bytes.length, max: UNO_MAX_BYTES });
  const total = image.bytes.length * 2;
  const { ask, connect, checkChip, progress } = bootloader(link, opts, total);
  const baud = await connect();

  try {
    await checkChip();
    await ask([STK.enterProg]);
    const pages: number[] = [];
    for (let at = 0; at < image.bytes.length; at += PAGE) pages.push(at);
    const pageBytes = (at: number) => {
      const p = new Uint8Array(PAGE).fill(0xff);
      p.set(image.bytes.subarray(at, Math.min(at + PAGE, image.bytes.length)));
      return p;
    };
    // The address is in 16-bit words, low byte first.
    const address = (at: number) => ask([STK.loadAddress, (at >> 1) & 0xff, (at >> 9) & 0xff]);
    let done = 0;
    for (const at of pages) {
      await address(at);
      await ask([STK.progPage, PAGE >> 8, PAGE & 0xff, 0x46, ...pageBytes(at)]);
      done += Math.min(PAGE, image.bytes.length - at);
      progress({ stage: "write", done, total });
    }
    for (const at of pages) {
      await address(at);
      const got = await ask([STK.readPage, PAGE >> 8, PAGE & 0xff, 0x46], PAGE);
      const want = pageBytes(at);
      const bad = want.findIndex((b, i) => got[i] !== b);
      if (bad >= 0) throw new UploadError("verify", "upload.verify", { address: at + bad });
      done += Math.min(PAGE, image.bytes.length - at);
      progress({ stage: "verify", done, total });
    }
    await ask([STK.leaveProg]);
    progress({ stage: "done", done: total, total });
    return { bytes: image.bytes.length, baud };
  } finally {
    await link.close().catch(() => {});
  }
}
