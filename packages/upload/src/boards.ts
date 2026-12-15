// USB ids of boards that take a program like the Uno R3 (the ATmega16U2 of Arduino's own board, and the USB-serial chips other Uno R3 boards use), to name the board the learner plugged in; apps/desktop/src/serial.mjs has the same table for choosing the port (a test keeps them equal).

export const USB_BOARDS: readonly { vendorId: number; productId: number; name: string }[] = [
  { vendorId: 0x2341, productId: 0x0043, name: "Arduino Uno R3" },
  { vendorId: 0x2341, productId: 0x0001, name: "Arduino Uno R3" },
  { vendorId: 0x2a03, productId: 0x0043, name: "Arduino Uno R3" },
  { vendorId: 0x1a86, productId: 0x7523, name: "Arduino Uno R3 (CH340 USB chip)" },
  { vendorId: 0x1a86, productId: 0x7522, name: "Arduino Uno R3 (CH340 USB chip)" },
  { vendorId: 0x1a86, productId: 0x55d4, name: "Arduino Uno R3 (CH9102 USB chip)" },
  { vendorId: 0x0403, productId: 0x6001, name: "Arduino Uno R3 (FTDI USB chip)" },
  { vendorId: 0x10c4, productId: 0xea60, name: "Arduino Uno R3 (CP2102 USB chip)" },
];

/** The board's name from its USB ids, or a plain name for a USB serial port we don't know. */
export function boardName(vendorId: number | undefined, productId: number | undefined): string {
  return USB_BOARDS.find((b) => b.vendorId === vendorId && b.productId === productId)?.name ?? "a USB serial device";
}
