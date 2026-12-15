// The inverted button: the LED on D2 follows the pin's raw level, so it is lit while the button on D3 is NOT pressed.
const int LED = 2;
const int BUTTON = 3;

void setup() {
  pinMode(LED, OUTPUT);
  pinMode(BUTTON, INPUT_PULLUP);
}

void loop() {
  digitalWrite(LED, digitalRead(BUTTON));
  delay(20);
}
