// Seeded random sequence 5: 3 LED(s) on pins 2, 3, 4; each step sets one pin, then waits.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, OUTPUT);
  pinMode(4, OUTPUT);
}

void loop() {
  digitalWrite(2, HIGH);
  delay(200);
  digitalWrite(3, LOW);
  delay(80);
  digitalWrite(4, LOW);
  delay(60);
  digitalWrite(4, HIGH);
  delay(120);
  digitalWrite(3, HIGH);
  delay(280);
  digitalWrite(2, LOW);
  delay(340);
  digitalWrite(2, LOW);
  delay(180);
  digitalWrite(4, LOW);
  delay(20);
}
