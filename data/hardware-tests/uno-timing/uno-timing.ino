// Measures how long common Arduino calls take on this Uno and prints them over Serial at 9600 baud.
// Nothing needs to be wired to the board. "L" (pin 13) blinks while it works.
// Each line is "name microseconds"; the same program runs in BreadPilot's simulator for comparison.

const int LED_PIN = 13;
const int PWM_PIN = 9;
const int INPUT_PIN = 2;
const int ROUNDS = 3;
const int TICKS = 31;

volatile long whole = 12345;
volatile float real = 1.2345;
volatile int seen = 0;

void report(const char *name, unsigned long us) {
  Serial.print(name);
  Serial.print(' ');
  Serial.println(us);
  Serial.flush();  // no Serial interrupts during the next measurement
}

void measure() {
  unsigned long t;

  t = micros();
  delay(1000);
  report("delay_1000ms", micros() - t);

  t = micros();
  for (int i = 0; i < 100; i++) delayMicroseconds(100);
  report("delayMicroseconds_100us_x100", micros() - t);

  t = micros();
  for (int i = 0; i < 1000; i++) {
    digitalWrite(LED_PIN, HIGH);
    digitalWrite(LED_PIN, LOW);
  }
  report("digitalWrite_x2000", micros() - t);

  t = micros();
  for (int i = 0; i < 2000; i++) seen = digitalRead(INPUT_PIN);
  report("digitalRead_x2000", micros() - t);

  t = micros();
  for (int i = 0; i < 200; i++) seen = analogRead(A0);
  report("analogRead_x200", micros() - t);

  t = micros();
  for (int i = 0; i < 2000; i++) analogWrite(PWM_PIN, 64 + (i & 63));
  report("analogWrite_x2000", micros() - t);

  t = micros();
  for (int i = 0; i < 2000; i++) whole = whole * 31 + i;
  report("long_math_x2000", micros() - t);

  t = micros();
  for (int i = 0; i < 1000; i++) real = real * 1.01 / 1.0099;
  report("float_math_x1000", micros() - t);

  // The PWM signal on pin 9, read back on the same pin: 191 of 255 on.
  analogWrite(PWM_PIN, 191);
  delay(10);
  report("pwm_191_high", pulseIn(PWM_PIN, HIGH));
  report("pwm_191_low", pulseIn(PWM_PIN, LOW));
  analogWrite(PWM_PIN, 0);

  t = micros();
  Serial.println("serial ----------------------------------------------------------------------------------------");
  Serial.flush();
  report("serial_97_bytes", micros() - t);
}

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(PWM_PIN, OUTPUT);
  pinMode(INPUT_PIN, INPUT_PULLUP);
  Serial.begin(9600);
  Serial.println("START");
  Serial.flush();
  for (int i = 0; i < ROUNDS; i++) measure();
  Serial.println("MEASURED");
  // A line every two seconds for a minute, so a computer can compare the board's clock with its own.
  unsigned long start = millis();
  for (int i = 0; i < TICKS; i++) {
    while (millis() - start < i * 2000UL) {}
    digitalWrite(LED_PIN, i % 2);
    report("tick", micros());
  }
  Serial.println("DONE");
}

void loop() {}
