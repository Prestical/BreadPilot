// A lock: every press of the button on D3 toggles the LED on D4, and the seventh lights the LED on D2 for good.
int presses = 0;
int was = HIGH;

void setup() {
  pinMode(2, OUTPUT);
  pinMode(4, OUTPUT);
  pinMode(3, INPUT_PULLUP);
}

void loop() {
  int v = digitalRead(3);
  if (v == LOW && was == HIGH) {
    presses++;
    digitalWrite(4, !digitalRead(4));
  }
  if (presses == 7) {
    digitalWrite(2, HIGH);
  }
  was = v;
  delay(20);
}
