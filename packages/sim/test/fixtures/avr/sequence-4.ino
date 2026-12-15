// Seeded random sequence 4: 5 LED(s) on pins 2, 3, 4, 5, 6; each step sets one pin, then waits.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, OUTPUT);
  pinMode(4, OUTPUT);
  pinMode(5, OUTPUT);
  pinMode(6, OUTPUT);
}

void loop() {
  digitalWrite(4, HIGH);
  delay(180);
  digitalWrite(2, HIGH);
  delay(220);
  digitalWrite(4, HIGH);
  delay(20);
  digitalWrite(5, HIGH);
  delay(100);
}
