// Seeded random sequence 2: 4 LED(s) on pins 2, 3, 4, 5; each step sets one pin, then waits.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, OUTPUT);
  pinMode(4, OUTPUT);
  pinMode(5, OUTPUT);
}

void loop() {
  digitalWrite(5, LOW);
  delay(200);
  digitalWrite(3, LOW);
  delay(220);
  digitalWrite(4, LOW);
  delay(320);
  digitalWrite(2, HIGH);
  delay(300);
}
