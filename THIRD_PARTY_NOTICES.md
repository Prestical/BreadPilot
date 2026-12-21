# Third-party notices

These parts of the repository are not covered by BreadPilot's Apache-2.0 license (`LICENSE`).
They keep their own licenses and owners.

| What | Where | Owner | License |
|---|---|---|---|
| MicroPython v1.29.0 firmware for the Pico 2 W | `data/firmware/RPI_PICO2_W-20260824-v1.29.0.uf2` | Damien P. George and the MicroPython contributors | MIT, see below; parts of other projects inside it keep their own licenses, listed in MicroPython's license text |
| MicroPython rp2 port source files (read as facts) | `docs/software/micropython-v1.29.0/` | Damien P. George and the MicroPython contributors | MIT (notice inside each file) |
| micropython-lib `dht`, `onewire`, `ds18x20` (read as facts; run unchanged by the behaviour simulator) | `docs/software/micropython-v1.29.0/micropython-lib__*`, `packages/sim/src/py/frozen/` | Damien P. George and the micropython-lib contributors | MIT |
| MicroPython WebAssembly build (npm `@micropython/micropython-webassembly-pyscript` 1.29.0-6), used by the behaviour simulator | installed by npm | Damien P. George and the MicroPython contributors | MIT |
| littlefs WebAssembly build (npm `littlefs` 0.1.0) | installed by npm | Uri Shaked / Wokwi; littlefs: Arm Limited | ISC; littlefs BSD-3-Clause |
| Packages built into the app's page (React, three.js, react-three-fiber, drei, zustand and others) | the page's code; every license text in `third-party-licenses.txt`, written by the build | Their authors | MIT, ISC |
| Electron (desktop app only), with Chromium, Node.js and FFmpeg inside | the app itself; `LICENSE.electron.txt` and `LICENSES.chromium.html` beside it | OpenJS Foundation and Electron contributors; the Chromium authors and others | MIT (Electron); the others in `LICENSES.chromium.html` |
| avr8js 0.21.1 (npm `avr8js`), the AVR emulator the behaviour simulator runs Arduino Uno R3 programs in | installed by npm; in the desktop app as `node_modules/avr8js`, with its license file | Uri Shaked | MIT, see below |
| Arduino AVR core 1.8.8 (desktop app only) | `compiler/avr-core/` in the app; `tools/arduino/fetch.mjs` downloads it | Arduino and its contributors | LGPL-2.1-or-later; a few files carry their own permissive notice (kept in the file) |
| avr-gcc 7.3.0-atmel3.6.1-arduino7: GCC and GNU binutils (desktop app only) | `compiler/avr-gcc/` in the app | Free Software Foundation, Atmel/Microchip, Arduino | GPL-3.0-or-later; GCC's runtime library (`libgcc`) and headers with the GCC Runtime Library Exception 3.1 |
| GMP 5.0.2, MPFR 3.1.0, MPC 0.9, linked into the compiler programs (desktop app only) | inside `compiler/avr-gcc/` | Free Software Foundation, the MPFR and MPC authors | LGPL-3.0-or-later (GMP, MPFR), LGPL-2.1-or-later (MPC) |
| avr-libc 2.0.0 and the AVR device headers (desktop app only) | `compiler/avr-gcc/.../avr/include`, `avr/lib` | the avr-libc authors, Atmel/Microchip | Modified BSD |
| mingw-w64 runtime 3.1.0, linked into the compiler programs, and winpthreads 5.0.3, `libwinpthread-1.dll` (Windows desktop app only) | `compiler/avr-gcc/` | the mingw-w64 project and contributors; parts of winpthreads Lockless Inc. | permissive licenses, in full in `mingw-w64-runtime.txt` and `mingw-w64-winpthreads.txt` |
| NSIS 3.0.4.1, the installer program (Windows desktop app only) | `BreadPilot-…-Setup.exe` | the NSIS contributors | zlib/libpng; LZMA module CPL-1.0 with its linking exception |
| AppImage type 2 runtime (Linux desktop app only) | the start of the `.AppImage` file; `--appimage-help` shows its notices and where its source is | the AppImage project; libfuse, squashfuse, zstd, zlib and musl authors | MIT; libfuse LGPL-2.1, the others permissive |
| Precompiled Arduino Uno R3 programs (`.hex`) | next to their sketches, each listed with its sketch's SHA-256 in a `hex-manifest.json` | built from BreadPilot's sketches and the Arduino AVR core 1.8.8 | the sketch: Apache-2.0; the core's code in it: LGPL-2.1-or-later. Each one is rebuilt from its sketch and the pinned core with `npm run gen:hex` |
| Arduino Uno R3 and ATmega328P facts (pins, voltages, current limits, dimensions) | `data/boards/arduino-uno-r3.json`, `docs/hardware/arduino-uno-r3/`, `docs/hardware/atmega328p/` | written for BreadPilot, citing Arduino's and Microchip's documents | Apache-2.0; the cited documents themselves are not in the repository |
| Raspberry Pi Pico 2 W datasheet | `docs/hardware/pico-2-w/pico-2-w-datasheet.pdf` | Raspberry Pi Ltd | CC BY-ND 4.0 (unchanged copy) |
| Raspberry Pi Pico 2 W pinout drawing | `docs/hardware/pico-2-w/pico-2-w-pinout.pdf` | Raspberry Pi Ltd | Their own terms; download from raspberrypi.com |
| Lessons (texts and pictures, desktop app only) | built into the page | BreadPilot contributors | CC BY 4.0 |
| npm packages the app runs (Fastify, PGlite, pdf.js, zod and what they need) | `node_modules/` in the app | Their authors | MIT, ISC, BSD-3-Clause, Apache-2.0, BlueOak-1.0.0: in each package's folder |
| npm packages used only to develop and build | installed by npm | Their authors | See each package's license |

The Raspberry Pi documents are included for the documentation search. Part datasheets whose owners
don't allow republishing aren't in the repository: each part's `reference.md` (in `parts/<id>/`) links
to them, with the pages used and a checksum.

## Lesson sources

The lessons are written for BreadPilot. No text, code, table or picture is copied from the works below:
they were used to check facts and to choose the order of the topics. Each course lists them in its
`SOURCES.md`, in the Lessons list and under Settings → Credits.

| Work | Author | License | Link |
|---|---|---|---|
| *Lessons In Electric Circuits*, volume I | Tony R. Kuphaldt | CC BY 4.0 | https://ibiblio.org/kuphaldt/electricCircuits/ |
| *College Physics* | OpenStax | CC BY 4.0 | https://openstax.org/books/college-physics/pages/preface |
| MicroPython documentation, RP2 quick reference | Damien P. George and contributors | MIT | https://docs.micropython.org/en/latest/rp2/quickref.html |
| Raspberry Pi Pico MicroPython examples | Raspberry Pi Ltd | BSD-3-Clause | https://github.com/raspberrypi/pico-micropython-examples |
| *Getting started with Raspberry Pi Pico*, *LED firefly*, *Sensory gadget* | Raspberry Pi Foundation | CC BY-SA 4.0 | https://projects.raspberrypi.org/en/projects |
| Arduino built-in examples | Arduino | CC0 1.0 | https://github.com/arduino/arduino-examples |
| Arduino documentation, built-in examples | Arduino | CC BY-SA 4.0 | https://docs.arduino.cc/built-in-examples/ |
| *SparkFun Inventor's Kit Experiment Guide*, v4.1 | SparkFun Electronics | CC BY-SA 4.0 | https://learn.sparkfun.com/tutorials/sparkfun-inventors-kit-experiment-guide---v41/all |

BreadPilot is not affiliated with or endorsed by these authors, OpenStax, the MicroPython project,
Raspberry Pi Ltd, the Raspberry Pi Foundation, Arduino or SparkFun.

## MicroPython license (MIT)

The MicroPython firmware is distributed under the MIT license. The full text, with the list of other
projects' parts and their licenses, is in `apps/web/licenses/micropython.txt` and in the app under
Help → Licenses; it is the LICENSE file of MicroPython v1.29.0:
https://github.com/micropython/micropython/blob/v1.29.0/LICENSE

> Copyright (c) 2013-2026 Damien P. George
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
> NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
> OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Arduino Uno R3 support

**Trademarks.** The names "Arduino" and "Uno" are trademarks of their owner. BreadPilot is not affiliated with,
sponsored or endorsed by Arduino. The names are used only to say which board BreadPilot works with.
The app shows no Arduino logo or wordmark, and its 3D board carries no maker's markings.

**License texts.** The desktop app has each one in full in `compiler/licenses/` and shows them under
Help → Licenses: `GPL-3.0.txt`, `GCC-exception-3.1.txt`, `LGPL-2.1.txt`, `LGPL-3.0.txt`,
`avr-libc.txt`, `mingw-w64-runtime.txt`, `mingw-w64-winpthreads.txt`. The same files are in the repository at `tools/arduino/licenses/`.

**Sources.** The compiler is the build Arduino publishes for its own tools, pinned by version and
SHA-256 in `tools/arduino/toolchain.json`. Its exact sources, also pinned by SHA-256, are attached
to every BreadPilot release that includes the compiler (`node tools/arduino/fetch.mjs --sources`
downloads and checks them; the build scripts and the core are packed again without their ready-made Windows DLLs and drivers):

| Source | From |
|---|---|
| GCC 7.3.0 | https://ftp.gnu.org/gnu/gcc/gcc-7.3.0/gcc-7.3.0.tar.xz |
| Atmel AVR 8-bit GNU Toolchain 3.6.1: binutils, avr-libc, device headers | https://downloads.arduino.cc/tools/opensource/Atmel-AVR-GNU-Toolchain/3.6.1/ |
| GMP 5.0.2, MPFR 3.1.0 | https://ftp.gnu.org/gnu/gmp/gmp-5.0.2.tar.bz2, https://ftp.gnu.org/gnu/mpfr/mpfr-3.1.0.tar.bz2 |
| MPC 0.9 | https://www.multiprecision.org/downloads/mpc-0.9.tar.gz |
| Build scripts and patches (toolchain-avr, tag 7.3.0-atmel3.6.1-arduino7) | https://github.com/arduino/toolchain-avr/tree/7.3.0-atmel3.6.1-arduino7 |
| Arduino AVR core 1.8.8 | https://github.com/arduino/ArduinoCore-avr/tree/1.8.8 |

The compiler runs as a separate program; none of its code is linked into BreadPilot.

## avr8js license (MIT)

The behaviour simulator runs Arduino Uno R3 programs in avr8js 0.21.1
(https://github.com/wokwi/avr8js/tree/v0.21.1).

> The MIT License (MIT)
>
> Copyright (c) 2019-2025 Uri Shaked
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
> THE SOFTWARE.
