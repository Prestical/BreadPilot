// Four LEDs from an array: each pattern in the table is shown for a quarter second, one bit per LED.
const int pins[] = {2, 3, 4, 5};
const byte patterns[] = {0b0001, 0b0011, 0b0110, 0b1100, 0b1000, 0b1111, 0b0000};

void setup() {
  for (int i = 0; i < 4; i++) pinMode(pins[i], OUTPUT);
}

void show(byte pattern) {
  for (int i = 0; i < 4; i++) digitalWrite(pins[i], (pattern >> i) & 1 ? HIGH : LOW);
}

void loop() {
  for (unsigned k = 0; k < sizeof(patterns); k++) {
    show(patterns[k]);
    delay(250);
  }
}
