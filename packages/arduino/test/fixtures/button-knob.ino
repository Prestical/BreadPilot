// A button on pin 7 (internal pull-up) and a knob on A0 set an LED on pin 9: off while pressed, otherwise as bright as the knob.
const int BUTTON = 7;
const int KNOB = A0;
const int LED = 9;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(KNOB);
  if (digitalRead(BUTTON) == LOW) {
    analogWrite(LED, 0);
  } else {
    analogWrite(LED, map(raw, 0, 1023, 0, 255));
  }
  Serial.println(raw);
  delay(50);
}
