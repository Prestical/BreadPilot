// Settings → Credits: whose work BreadPilot is built with. Names and licences as in
// THIRD_PARTY_NOTICES.md; the full texts come from licenses.json (tools/page-licenses.ts).

export interface Credit {
  name: string;
  by: string;
  licence: string;
  url: string;
}

export const CREDITS: { title: string; items: Credit[] }[] = [
  {
    title: "The app",
    items: [
      { name: "Electron", by: "OpenJS Foundation and contributors", licence: "MIT", url: "https://www.electronjs.org" },
      { name: "React", by: "Meta Platforms and contributors", licence: "MIT", url: "https://react.dev" },
      { name: "three.js", by: "three.js authors", licence: "MIT", url: "https://threejs.org" },
      { name: "react-three-fiber and drei", by: "Poimandres", licence: "MIT", url: "https://github.com/pmndrs" },
      { name: "Fastify", by: "the Fastify team", licence: "MIT", url: "https://fastify.dev" },
      { name: "PGlite", by: "ElectricSQL", licence: "Apache-2.0", url: "https://pglite.dev" },
      { name: "PDF.js", by: "Mozilla and contributors", licence: "Apache-2.0", url: "https://mozilla.github.io/pdf.js/" },
    ],
  },
  {
    title: "Boards and simulation",
    items: [
      { name: "MicroPython", by: "Damien P. George and contributors", licence: "MIT", url: "https://micropython.org" },
      { name: "avr8js", by: "Uri Shaked", licence: "MIT", url: "https://github.com/wokwi/avr8js" },
      { name: "littlefs", by: "Arm Limited; WebAssembly build by Uri Shaked", licence: "BSD-3-Clause, ISC", url: "https://github.com/littlefs-project/littlefs" },
      { name: "Raspberry Pi Pico 2 W datasheet", by: "Raspberry Pi Ltd", licence: "CC BY-ND 4.0", url: "https://www.raspberrypi.com/documentation/microcontrollers/" },
    ],
  },
  {
    title: "Arduino compiler",
    items: [
      { name: "GCC and GNU binutils", by: "Free Software Foundation", licence: "GPL-3.0-or-later", url: "https://gcc.gnu.org" },
      { name: "Arduino AVR core", by: "Arduino and contributors", licence: "LGPL-2.1-or-later", url: "https://github.com/arduino/ArduinoCore-avr" },
      { name: "avr-libc", by: "the avr-libc authors", licence: "Modified BSD", url: "https://github.com/avrdudes/avr-libc" },
    ],
  },
];

/** Where the compiler's exact sources are: attached to each release (GPL-3.0, LGPL). */
export const SOURCES_URL = "https://github.com/Prestical/BreadPilot/releases";
