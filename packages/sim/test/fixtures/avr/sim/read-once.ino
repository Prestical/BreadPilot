// The button on D3 is read once at the start; the LED on D2 then blinks fast or slow for ever.
bool fast;

void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, INPUT_PULLUP);
  fast = digitalRead(3) == LOW;
}

void loop() {
  digitalWrite(2, !digitalRead(2));
  delay(fast ? 100 : 500);
}
