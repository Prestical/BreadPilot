// A helper function defined after loop() and called from setup() and loop(), so it needs a prototype.
int led = 13;

void setup() {
  pinMode(led, OUTPUT);
  blinkTwice(200);
}

void loop() {
  blinkTwice(500);
}

void blinkTwice(int ms) {
  for (int i = 0; i < 2; i++) {
    digitalWrite(led, HIGH);
    delay(ms);
    digitalWrite(led, LOW);
    delay(ms);
  }
}
