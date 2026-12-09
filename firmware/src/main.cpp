// ============================================================================
//  SPIKE-Rehab Spark — firmware entry point
//
//  ESP32 rehabilitation robot car for children with cerebral palsy
//  (MACS II–III), Instituto Nuevo Amanecer. The child moves an ergonomic
//  handle (potentiometer) and the car moves proportionally; a therapist
//  supervises and configures everything from a phone/tablet over Wi-Fi or
//  Bluetooth LE.
//
//  Module map:
//    Config.h          pins and fixed constants
//    Settings          tunable parameters, persisted in NVS
//    MotorController   signed PWM, soft ramp, global pwmMax cap
//    EncoderReader     quadrature ISRs, RPM, revolutions, distance
//    SpeedPID          closed-loop wheel speed (FF + PI)
//    HandleInput       pot oversampling, dead zone, smoothing, calibration
//    SessionLogger     CSV sessions on LittleFS + clinical metrics
//    Safety            heartbeat timeout, stall detection
//    Comms             Wi-Fi/mDNS/HTTP/WebSocket + Bluetooth LE (BleLink)
//    Robot             modes, commands, safety stops, telemetry
//
//  The loop never blocks: every task runs on its own millis() schedule.
// ============================================================================
#include <Arduino.h>

#include "Config.h"
#include "Robot.h"

void setup() {
  Serial.begin(115200);
  Serial.println();
  Serial.println(F("SPIKE REHAB INICIADO"));  // same banner as the original sketch
  Serial.printf("SPIKE-Rehab Spark firmware %s\n", FIRMWARE_VERSION);

  robot.begin();

  // If loop() ever hangs, the task watchdog resets the ESP32, and the motors
  // are off again at boot.
  enableLoopWDT();
}

void loop() {
  robot.loop();
  // Give up the CPU for one RTOS tick so lower-priority tasks get time. This
  // is a scheduler yield, not a timing delay: every job in robot.loop()
  // runs on its own millis() schedule.
  vTaskDelay(1);
}
