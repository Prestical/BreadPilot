// The knob on A0 is read once at the start; the LED on D9 then blinks at that brightness.
int level;

void setup() {
  pinMode(9, OUTPUT);
  level = analogRead(A0) / 4;
}

void loop() {
  analogWrite(9, level);
  delay(200);
  analogWrite(9, 0);
  delay(200);
}
