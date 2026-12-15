# Arduino Uno R3: reference documents

The PDFs are **not in this repository, not in the app and not in the documentation search**: get them
from Arduino's Uno R3 page (https://docs.arduino.cc/hardware/uno-rev3/, product A000066) into this
folder and compare the checksums. `data/boards/arduino-uno-r3.json` cites them by file name and PDF
page; BreadPilot keeps only facts from them (pin names and order, voltages, current limits, sizes),
never their text, drawings or design files.

| File | What | SHA-256 |
|---|---|---|
| A000066-datasheet.pdf | Arduino UNO R3 product reference manual (14 pages) | f38961a52583e39793b9c088ec863ca06ac216e4043af393532f96ddb8734ea0 |
| A000066-full-pinout.pdf | Full pinout (5 pages) | 66b56b7b48acbb8215089756670e1a924abcf934e755baee7056fbc0ff0fb865 |
| A000066-schematics.pdf | Schematic, "Arduino UNO Rev3" (2 pages) | 2c1041200352485393108e03c5117a07d4ea03954654485526c2c56cd01f7a42 |

Pin current limits beyond the 20 mA per pin and 50 mA on 3.3 V of the full pinout come from the
ATmega328P datasheet (`../atmega328p/reference.md`).

"Arduino" and "UNO" are trademarks of Arduino S.r.l.; BreadPilot names the board only to say it works
with it and is not affiliated with or endorsed by Arduino.
