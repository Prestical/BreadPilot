// The LED on D2 toggles every 250 ms.
void setup() {
  pinMode(2, OUTPUT);
}

void loop() {
  digitalWrite(2, !digitalRead(2));
  delay(250);
}
