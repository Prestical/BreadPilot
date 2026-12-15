// Seeded random sequence 0: 1 LED(s) on pins 2; each step sets one pin, then waits.
void setup() {
  pinMode(2, OUTPUT);
}

void loop() {
  digitalWrite(2, HIGH);
  delay(320);
  digitalWrite(2, HIGH);
  delay(200);
  digitalWrite(2, LOW);
  delay(20);
  digitalWrite(2, HIGH);
  delay(100);
  digitalWrite(2, HIGH);
  delay(180);
  digitalWrite(2, LOW);
  delay(140);
}
