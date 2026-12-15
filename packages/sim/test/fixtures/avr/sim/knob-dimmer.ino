// The knob on A0 dims the LED on D9 as it is turned up.
void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  analogWrite(9, 255 - analogRead(A0) / 4);
  delay(50);
}
