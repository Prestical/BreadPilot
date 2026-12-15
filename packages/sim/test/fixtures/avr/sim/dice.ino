// A die: each press of the button on D3 rolls 1-6 with random(); the LED on D2 is lit unless a 1 was rolled.
int was = HIGH;

void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, INPUT_PULLUP);
}

void loop() {
  int v = digitalRead(3);
  if (v == LOW && was == HIGH) {
    digitalWrite(2, random(1, 7) > 1 ? HIGH : LOW);
  }
  was = v;
  delay(10);
}
