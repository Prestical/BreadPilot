// Turns D2-D13 then A0-A5 on one at a time, 10 ms each, so a test can check each pin's port bit and the timing.
void setup() {
  for (int pin = 2; pin <= 19; pin++) pinMode(pin, OUTPUT);
}

void loop() {
  for (int pin = 2; pin <= 19; pin++) {
    digitalWrite(pin, HIGH);
    delay(10);
    digitalWrite(pin, LOW);
  }
}
