// Three LEDs up and back down: D2, D3, D4, then D3 again, 1 s each.
const int steps[] = {2, 3, 4, 3};

void setup() {
  for (int pin = 2; pin <= 4; pin++) pinMode(pin, OUTPUT);
}

void loop() {
  for (int i = 0; i < 4; i++) {
    digitalWrite(steps[i], HIGH);
    delay(1000);
    digitalWrite(steps[i], LOW);
  }
}
