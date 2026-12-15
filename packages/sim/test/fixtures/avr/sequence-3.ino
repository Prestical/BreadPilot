// Seeded random sequence 3: 2 LED(s) on pins 2, 3; each step sets one pin, then waits.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, OUTPUT);
}

void loop() {
  digitalWrite(2, HIGH);
  delay(80);
  digitalWrite(3, LOW);
  delay(340);
  digitalWrite(2, LOW);
  delay(60);
  digitalWrite(2, LOW);
  delay(20);
  digitalWrite(2, LOW);
  delay(160);
  digitalWrite(3, HIGH);
  delay(320);
}
