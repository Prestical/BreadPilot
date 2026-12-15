// M22 U7: which USB serial port the app's page gets when it asks for the Arduino Uno R3 (automatic when exactly one Uno-like board is plugged in, else a short list), and the board's name from its USB ids; packages/upload/src/boards.ts holds the same table for the page (a test keeps them equal).

/** USB ids of boards that take a program like the Uno R3: the ATmega16U2 of Arduino's own board, and the USB-serial chips other Uno R3 boards use. */
export const USB_BOARDS = [
  { vendorId: 0x2341, productId: 0x0043, name: "Arduino Uno R3" },
  { vendorId: 0x2341, productId: 0x0001, name: "Arduino Uno R3" },
  { vendorId: 0x2a03, productId: 0x0043, name: "Arduino Uno R3" },
  { vendorId: 0x1a86, productId: 0x7523, name: "Arduino Uno R3 (CH340 USB chip)" },
  { vendorId: 0x1a86, productId: 0x7522, name: "Arduino Uno R3 (CH340 USB chip)" },
  { vendorId: 0x1a86, productId: 0x55d4, name: "Arduino Uno R3 (CH9102 USB chip)" },
  { vendorId: 0x0403, productId: 0x6001, name: "Arduino Uno R3 (FTDI USB chip)" },
  { vendorId: 0x10c4, productId: 0xea60, name: "Arduino Uno R3 (CP2102 USB chip)" },
];

/** A USB id as Electron gives it: a string, decimal in Electron's own example ("9025" = 0x2341); read both ways so a hex string still matches; null when missing (Bluetooth ports). */
const idsOf = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const t = String(v).trim();
  return [Number.parseInt(t, 10), Number.parseInt(t, 16)].filter((n) => Number.isFinite(n));
};

/** A board's name from its USB ids (numbers), or null for a USB serial port we don't know. */
export function boardName(vendorId, productId) {
  return USB_BOARDS.find((b) => b.vendorId === vendorId && b.productId === productId)?.name ?? null;
}

/** A port's board name from Electron's id strings, or null. */
const nameOfPort = (p) => {
  const vs = idsOf(p.vendorId);
  const ps = idsOf(p.productId) ?? [];
  if (!vs) return null;
  for (const v of vs) for (const pr of ps) if (boardName(v, pr)) return boardName(v, pr);
  return null;
};

/**
 * Ports for the list, known boards first: USB ports only (a Bluetooth port can't be an Uno).
 * @param {{ portId: string, portName?: string, displayName?: string, vendorId?: string, productId?: string }[]} ports
 * @param {string} [unknown] the name of a USB device with no name
 */
export function usbPorts(ports, unknown = "Unknown USB device") {
  const out = [];
  for (const p of ports) {
    if (idsOf(p.vendorId) === null) continue;
    const name = nameOfPort(p);
    out.push({ portId: p.portId, known: !!name, label: `${name ?? p.displayName ?? unknown}${p.portName ? ` (${p.portName})` : ""}` });
  }
  return [...out.filter((p) => p.known), ...out.filter((p) => !p.known)];
}

/**
 * The answer to the page's port request: one known board is taken straight away; otherwise the user
 * chooses from the list (unknown USB ports last); with no USB port, none.
 * @returns {{ kind: "port", portId: string } | { kind: "choose", ports: ReturnType<typeof usbPorts> } | { kind: "none" }}
 */
export function pickPort(ports, unknown) {
  const list = usbPorts(ports, unknown);
  const known = list.filter((p) => p.known);
  if (known.length === 1) return { kind: "port", portId: known[0].portId };
  if (list.length) return { kind: "choose", ports: list };
  return { kind: "none" };
}
