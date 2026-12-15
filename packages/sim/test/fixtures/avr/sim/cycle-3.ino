// Three LEDs in a cycle: D2 for 2 s, D3 for 0.5 s, D4 for 2 s, then D2 again.
const int pins[] = {2, 3, 4};
const unsigned long times[] = {2000, 500, 2000};

void setup() {
  for (int i = 0; i < 3; i++) pinMode(pins[i], OUTPUT);
}

void loop() {
  for (int i = 0; i < 3; i++) {
    digitalWrite(pins[i], HIGH);
    delay(times[i]);
    digitalWrite(pins[i], LOW);
  }
}
