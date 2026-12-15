// The knob on A0 sets the brightness of the LED on D9 (PWM): turned up, brighter.
void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  analogWrite(9, analogRead(A0) / 4);
  delay(50);
}
