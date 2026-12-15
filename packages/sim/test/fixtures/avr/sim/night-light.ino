// A night light: the button on D2 switches the LED on D9 on and off; while on, the knob on A0 sets its brightness.
bool on = false;
int was = HIGH;

void setup() {
  pinMode(9, OUTPUT);
  pinMode(2, INPUT_PULLUP);
  analogWrite(9, 0);
}

void loop() {
  int v = digitalRead(2);
  if (v == LOW && was == HIGH) {
    on = !on;
    delay(30);
  }
  was = v;
  analogWrite(9, on ? analogRead(A0) / 4 : 0);
  delay(30);
}
