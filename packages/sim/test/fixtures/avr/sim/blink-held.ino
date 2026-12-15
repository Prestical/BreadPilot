// The LED on D2 blinks while the button on D3 is held, and is off otherwise.
const int LED = 2;
const int BUTTON = 3;
bool on = false;

void setup() {
  pinMode(LED, OUTPUT);
  pinMode(BUTTON, INPUT_PULLUP);
}

void loop() {
  if (digitalRead(BUTTON) == LOW) {
    on = !on;
  } else {
    on = false;
  }
  digitalWrite(LED, on ? HIGH : LOW);
  delay(100);
}
