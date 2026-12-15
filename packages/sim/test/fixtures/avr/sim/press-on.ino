// The LED on D2 is on while the button on D3 (to GND, internal pull-up) is held.
const int LED = 2;
const int BUTTON = 3;

void setup() {
  pinMode(LED, OUTPUT);
  pinMode(BUTTON, INPUT_PULLUP);
}

void loop() {
  digitalWrite(LED, digitalRead(BUTTON) == LOW ? HIGH : LOW);
  delay(20);
}
