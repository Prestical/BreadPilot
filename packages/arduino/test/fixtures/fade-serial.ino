// An LED on a PWM pin fades up and down; every step's brightness is printed over Serial.
const int LED = 6;
int level = 0;
int step = 5;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  analogWrite(LED, level);
  Serial.print("level ");
  Serial.println(level);
  level += step;
  if (level <= 0 || level >= 255) step = -step;
  delay(20);
}
