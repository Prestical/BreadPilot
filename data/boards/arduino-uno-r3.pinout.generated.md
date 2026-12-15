# Arduino Uno R3 pinout (generated from verified data, do not edit)

The Uno lies beside the breadboard; each jumper wire goes from a breadboard hole into one of its header sockets (one wire per socket). Its programs are written in Arduino C++. Logic level 5 V.
Socket numbering (BreadPilot's): POWER = sockets 1-8, ANALOG IN = sockets 9-14, DIGITAL (PWM ~) = sockets 15-32.

## Summary
- Analog input pins: A0, A1, A2, A3, A4, A5 (analogRead, 0-1023 for 0-5 V). They also work as digital pins.
- PWM pins (analogWrite): D3, D5, D6, D9, D10, D11.
- Digital pins: D0, D1, D2, D3, D4, D5, D6, D7, D8, D9, D10, D11, D12, D13. D0 and D1 are shared with the USB serial link; D13 also lights the on-board LED.
- Ground (GND) sockets: 6, 7, 29. All are connected together on the board.
- Power sockets: IOREF (socket 2), 3.3V (socket 4), 5V (socket 5), VIN (socket 8).
- Current: at most 20 mA per I/O pin (absolute maximum 40 mA), at most 200 mA through the chip's supply pins. Inputs have internal pull-ups (20-50 kΩ) and no pull-downs.

## Sockets
- Socket 1 (POWER header) is NC. It is not connected. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG)
- Socket 2 (POWER header) is IOREF. It is a power pin. Voltage: 5 V. Reference for the board's logic voltage; connected to 5V. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG)
- Socket 3 (POWER header) is RESET. It is a control pin. Resets the ATmega328P when pulled to GND (the reset button does the same). (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 4 (POWER header) is 3.3V / 3V3 / +3V3. It is a power pin. Voltage: 3.3 V. At most 50 mA. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 5 (POWER header) is 5V / +5V. It is a power pin. Voltage: 5 V. 5 V supply rail of the board (from USB or the regulator). (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG)
- Socket 6 (POWER header) is GND. It is a ground (GND) pin. Use it for the minus (−) side of parts. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG)
- Socket 7 (POWER header) is GND. It is a ground (GND) pin. Use it for the minus (−) side of parts. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG)
- Socket 8 (POWER header) is VIN. It is a power pin. Allowed range: 7-12 V. Input voltage when powered from the barrel jack (7-12 V); not a supply for parts. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-datasheet.pdf p.5 §2.2; A000066-full-pinout.pdf p.1)
- Socket 9 (ANALOG IN header) is A0 / D14. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is A0: analogRead(A0) reads 0-1023, and it also works as digital pin 14. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 10 (ANALOG IN header) is A1 / D15. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is A1: analogRead(A1) reads 0-1023, and it also works as digital pin 15. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 11 (ANALOG IN header) is A2 / D16. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is A2: analogRead(A2) reads 0-1023, and it also works as digital pin 16. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 12 (ANALOG IN header) is A3 / D17. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is A3: analogRead(A3) reads 0-1023, and it also works as digital pin 17. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 13 (ANALOG IN header) is A4 / D18 / SDA. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is A4: analogRead(A4) reads 0-1023, and it also works as digital pin 18. Other functions: I2C0 SDA. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 14 (ANALOG IN header) is A5 / D19 / SCL. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is A5: analogRead(A5) reads 0-1023, and it also works as digital pin 19. Other functions: I2C0 SCL. (Source: A000066-datasheet.pdf p.10 §5.1 JANALOG; A000066-full-pinout.pdf p.1)
- Socket 15 (DIGITAL (PWM ~) header) is D0. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 0, e.g. digitalWrite(0, HIGH). Other functions: UART0 RX. Shared with the USB serial link to the computer (uploading and Serial). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 16 (DIGITAL (PWM ~) header) is D1. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 1, e.g. digitalWrite(1, HIGH). Other functions: UART0 TX. Shared with the USB serial link to the computer (uploading and Serial). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 17 (DIGITAL (PWM ~) header) is D2. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 2, e.g. digitalWrite(2, HIGH). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 18 (DIGITAL (PWM ~) header) is D3. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 3, e.g. digitalWrite(3, HIGH). It has PWM: analogWrite(3, 0-255). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 19 (DIGITAL (PWM ~) header) is D4. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 4, e.g. digitalWrite(4, HIGH). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 20 (DIGITAL (PWM ~) header) is D5. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 5, e.g. digitalWrite(5, HIGH). It has PWM: analogWrite(5, 0-255). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 21 (DIGITAL (PWM ~) header) is D6. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 6, e.g. digitalWrite(6, HIGH). It has PWM: analogWrite(6, 0-255). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 22 (DIGITAL (PWM ~) header) is D7. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 7, e.g. digitalWrite(7, HIGH). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 23 (DIGITAL (PWM ~) header) is D8. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 8, e.g. digitalWrite(8, HIGH). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 24 (DIGITAL (PWM ~) header) is D9. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 9, e.g. digitalWrite(9, HIGH). It has PWM: analogWrite(9, 0-255). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 25 (DIGITAL (PWM ~) header) is D10. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 10, e.g. digitalWrite(10, HIGH). It has PWM: analogWrite(10, 0-255). Other functions: SPI0 SS. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 26 (DIGITAL (PWM ~) header) is D11. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 11, e.g. digitalWrite(11, HIGH). It has PWM: analogWrite(11, 0-255). Other functions: SPI0 COPI. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 27 (DIGITAL (PWM ~) header) is D12. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 12, e.g. digitalWrite(12, HIGH). Other functions: SPI0 CIPO. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 28 (DIGITAL (PWM ~) header) is D13. It is a general-purpose input/output (GPIO) pin. In Arduino C++ it is pin 13, e.g. digitalWrite(13, HIGH). Other functions: SPI0 SCK, LED BUILTIN. Also drives the on-board LED "L" (through an LMV358 buffer in the A000066 schematic). (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1; A000066-schematics.pdf p.1)
- Socket 29 (DIGITAL (PWM ~) header) is GND. It is a ground (GND) pin. Use it for the minus (−) side of parts. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL)
- Socket 30 (DIGITAL (PWM ~) header) is AREF. It is a reference-voltage pin. ADC reference input; only connect an external reference voltage here. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1; atmega328p-datasheet.pdf p.252 §24.5.2)
- Socket 31 (DIGITAL (PWM ~) header) is SDA. It is a general-purpose input/output (GPIO) pin. It carries the same signal as socket 13 (A4). The same signal as A4 (I2C data), duplicated near AREF. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
- Socket 32 (DIGITAL (PWM ~) header) is SCL. It is a general-purpose input/output (GPIO) pin. It carries the same signal as socket 14 (A5). The same signal as A5 (I2C clock), duplicated near AREF. (Source: A000066-datasheet.pdf p.10 §5.2 JDIGITAL; A000066-full-pinout.pdf p.1)
