// No delay at all: loop() reads the button on D3 and sets the LED on D2 as fast as the chip runs.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, INPUT_PULLUP);
}

void loop() {
  digitalWrite(2, !digitalRead(3));
}
