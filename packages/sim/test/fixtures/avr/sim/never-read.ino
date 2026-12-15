// The LED on D2 is switched on once; the button on D3 is set up but never read.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, INPUT_PULLUP);
  digitalWrite(2, HIGH);
}

void loop() {
  delay(100);
}
