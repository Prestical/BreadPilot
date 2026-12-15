// While the button on D3 is held, the knob on A0 sets the brightness of the LED on D9; released, the LED is off.
void setup() {
  pinMode(9, OUTPUT);
  pinMode(3, INPUT_PULLUP);
}

void loop() {
  analogWrite(9, digitalRead(3) == LOW ? analogRead(A0) / 4 : 0);
  delay(20);
}
