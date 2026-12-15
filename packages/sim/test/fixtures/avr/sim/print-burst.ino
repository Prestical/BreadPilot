// Fifty quick toggles of the LED on D2, one line on Serial, then a long wait.
void setup() {
  Serial.begin(9600);
  pinMode(2, OUTPUT);
  for (int i = 0; i < 50; i++) {
    digitalWrite(2, !digitalRead(2));
  }
  Serial.println("hello");
  delay(5000);
}

void loop() {
}
