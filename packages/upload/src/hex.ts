// Intel HEX, the format avr-gcc's .hex files use: read into the flash image the board should end up with (bytes from address 0), every record's checksum checked.

export class HexError extends Error {}

export interface FlashImage {
  /** The program's bytes from address 0; gaps between records are 0xFF, as erased flash reads. */
  bytes: Uint8Array;
}

/** Reads an Intel HEX text (data, end, and segment or linear address records); throws HexError naming the line on anything wrong. */
export function readHex(text: string): FlashImage {
  const chunks: { at: number; data: number[] }[] = [];
  let base = 0;
  let ended = false;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || ended) return;
    const where = `line ${i + 1}`;
    if (!/^:([0-9A-Fa-f]{2})+$/.test(line)) throw new HexError(`${where}: not an Intel HEX record`);
    const b = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
    const n = b[0]!;
    if (b.length !== n + 5) throw new HexError(`${where}: the record says ${n} data bytes but has ${b.length - 5}`);
    if ((b.reduce((s, x) => s + x, 0) & 0xff) !== 0) throw new HexError(`${where}: wrong checksum`);
    const addr = (b[1]! << 8) | b[2]!;
    const type = b[3]!;
    const data = b.slice(4, 4 + n);
    if (type === 0x00) chunks.push({ at: base + addr, data });
    else if (type === 0x01) ended = true;
    else if (type === 0x02) base = ((data[0]! << 8) | data[1]!) * 16;
    else if (type === 0x04) base = ((data[0]! << 8) | data[1]!) * 65536;
    // 0x03 and 0x05 give a start address, which the Uno's bootloader doesn't use.
    else if (type !== 0x03 && type !== 0x05) throw new HexError(`${where}: unknown record type ${type}`);
  });
  if (!ended) throw new HexError("the file has no end record: it may be cut off");
  const size = chunks.reduce((m, c) => Math.max(m, c.at + c.data.length), 0);
  const bytes = new Uint8Array(size).fill(0xff);
  for (const c of chunks) bytes.set(c.data, c.at);
  return { bytes };
}
