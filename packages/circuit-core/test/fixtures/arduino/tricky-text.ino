// Braces and keywords inside strings and comments, a prototype written by hand, a multi-line header and functions used before they are defined.
#include <Arduino.h>

const char *greeting = "setup() { loop() } // not code";
char open = '{';
int pins[] = {2, 3, 4};
struct Reading { int value; unsigned long at; };

int twice(int x);

/* void notAFunction() { } */
void setup() {
  Serial.begin(9600);
  Serial.println(greeting);
  Serial.println(twice(add(1,
                           2)));
}

void loop() {
  Reading r = measure(A1);
  report(r);
  delay(250);
}

int twice(int x) { return 2 * x; }

int add(int a,
        int b) {
  return a + b;
}

Reading measure(int channel) {
  Reading r;
  r.value = analogRead(channel);
  r.at = millis();
  return r;
}

static void report(const Reading &r) {
  for (unsigned i = 0; i < sizeof(pins) / sizeof(pins[0]); i++) digitalWrite(pins[i], r.value > 512 ? HIGH : LOW);
  Serial.print(r.at);
  Serial.print(' ');
  Serial.println(r.value);
}
