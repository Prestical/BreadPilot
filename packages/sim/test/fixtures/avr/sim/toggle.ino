// Each press of the button on D3 toggles the LED on D2.
const int LED = 2;
const int BUTTON = 3;
int was = HIGH;
bool on = false;

void setup() {
  pinMode(LED, OUTPUT);
  pinMode(BUTTON, INPUT_PULLUP);
}

void loop() {
  int v = digitalRead(BUTTON);
  if (v == LOW && was == HIGH) {
    on = !on;
    digitalWrite(LED, on ? HIGH : LOW);
  }
  was = v;
  delay(20);
}
