// The button's pin D3 read as INPUT without the pull-up: it floats while the button is released.
void setup() {
  pinMode(3, INPUT);
}

void loop() {
  digitalRead(3);
  delay(100);
}
