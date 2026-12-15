// Seeded random sequence 1: 2 LED(s) on pins 2, 3; each step sets one pin, then waits.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, OUTPUT);
}

void loop() {
  digitalWrite(2, HIGH);
  delay(320);
  digitalWrite(2, HIGH);
  delay(100);
  digitalWrite(2, HIGH);
  delay(160);
  digitalWrite(2, HIGH);
  delay(20);
  digitalWrite(2, HIGH);
  delay(200);
}
