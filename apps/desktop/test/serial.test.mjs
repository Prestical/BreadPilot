// M22 U7: which serial port the page gets when it asks for the Uno R3, and the board names; the page's table (packages/upload) must be the same.
import { describe, expect, it } from "vitest";
import { boardName, pickPort, usbPorts, USB_BOARDS } from "../src/serial.mjs";
import { USB_BOARDS as PAGE_BOARDS } from "../../../packages/upload/src/boards.ts";

// Ports as Electron lists them (ids as decimal strings, as in Electron's own example: "9025" = 0x2341).
const CH340 = { portId: "1", portName: "cu.usbserial-1140", displayName: "USB Serial", vendorId: "6790", productId: "29987" };
const USB16U2 = { portId: "2", portName: "cu.usbmodem14201", displayName: "Arduino Uno R3", vendorId: "9025", productId: "67" };
const BLUETOOTH = { portId: "3", portName: "cu.Bluetooth-Incoming-Port" };
const OTHER_USB = { portId: "4", portName: "cu.usbmodem99", displayName: "Some Gadget", vendorId: "1234", productId: "5678" };

describe("choosing the Uno R3's port", () => {
  it("one known board is taken straight away, whatever else is plugged in", () => {
    expect(pickPort([BLUETOOTH, CH340])).toEqual({ kind: "port", portId: "1" });
    expect(pickPort([USB16U2, OTHER_USB, BLUETOOTH])).toEqual({ kind: "port", portId: "2" });
  });

  it("two boards, or only an unknown USB device: the learner chooses, known boards first", () => {
    expect(pickPort([OTHER_USB, CH340, USB16U2])).toEqual({
      kind: "choose",
      ports: [
        { portId: "1", known: true, label: "Arduino Uno R3 (CH340 USB chip) (cu.usbserial-1140)" },
        { portId: "2", known: true, label: "Arduino Uno R3 (cu.usbmodem14201)" },
        { portId: "4", known: false, label: "Some Gadget (cu.usbmodem99)" },
      ],
    });
    expect(pickPort([OTHER_USB])).toMatchObject({ kind: "choose", ports: [{ portId: "4", known: false }] });
  });

  it("nothing but Bluetooth (or nothing at all): none", () => {
    expect(pickPort([BLUETOOTH])).toEqual({ kind: "none" });
    expect(pickPort([])).toEqual({ kind: "none" });
  });

  it("ids given as hex strings still match", () => {
    expect(usbPorts([{ ...CH340, vendorId: "1a86", productId: "7523" }])[0]).toMatchObject({ known: true, label: "Arduino Uno R3 (CH340 USB chip) (cu.usbserial-1140)" });
  });

  it("names by USB ids, and the page's table is the same", () => {
    expect(boardName(0x1a86, 0x7523)).toBe("Arduino Uno R3 (CH340 USB chip)");
    expect(boardName(0x2341, 0x0043)).toBe("Arduino Uno R3");
    expect(boardName(0x1234, 0x5678)).toBeNull();
    expect(USB_BOARDS).toEqual(PAGE_BOARDS);
  });
});
