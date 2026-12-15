// Two LEDs swap: D2 on for 0.4 s, then D3 on for 0.6 s, over and over.
void setup() {
  pinMode(2, OUTPUT);
  pinMode(3, OUTPUT);
}

void loop() {
  digitalWrite(2, HIGH);
  delay(400);
  digitalWrite(2, LOW);
  digitalWrite(3, HIGH);
  delay(600);
  digitalWrite(3, LOW);
}
