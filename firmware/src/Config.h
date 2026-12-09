// ============================================================================
//  SPIKE-Rehab Spark — compile-time configuration (pins and fixed constants)
//
//  Everything a therapist may want to tune lives in Settings (NVS) and is
//  editable from the app. Only wiring and hard engineering limits live here.
// ============================================================================
#pragma once

#include <Arduino.h>

#define FIRMWARE_VERSION "2.0.0"

// ---------------------------------------------------------------- pins ------
// Fixed hardware mapping (see README "Conexiones"). Do not change unless the
// robot is rewired.
namespace Pins {
constexpr uint8_t HANDLE_POT = 32;  // ADC1_CH4 — usable while Wi-Fi is on

constexpr uint8_t LEFT_EN  = 25;    // ENA (PWM)
constexpr uint8_t LEFT_IN1 = 26;
constexpr uint8_t LEFT_IN2 = 27;

constexpr uint8_t RIGHT_EN  = 14;   // ENB (PWM)
constexpr uint8_t RIGHT_IN3 = 18;
constexpr uint8_t RIGHT_IN4 = 19;

// Encoder pins are input-only (34..39) with no internal pull-ups; the motor's
// Hall board provides its own pull-ups (power it from 3.3 V!).
constexpr uint8_t LEFT_ENC_A  = 34;
constexpr uint8_t LEFT_ENC_B  = 35;
constexpr uint8_t RIGHT_ENC_A = 36;
constexpr uint8_t RIGHT_ENC_B = 39;

// Reserved for future hardware (buzzer, RGB LED, battery divider, TCS34725).
// -1 = not fitted. Kept here so the protocol/app can already advertise them.
constexpr int8_t BUZZER      = -1;
constexpr int8_t BATTERY_ADC = -1;
}  // namespace Pins

// ------------------------------------------------------------- motors -------
// L298N-style drivers are bipolar and switch slowly: ~1 kHz PWM gives the best
// torque at low speed (higher frequencies lose a lot of voltage in switching).
constexpr uint32_t MOTOR_PWM_FREQ_HZ = 1000;
constexpr uint8_t  MOTOR_PWM_BITS    = 8;      // duty 0..255
constexpr int      PWM_ABSOLUTE_MAX  = 255;

// ------------------------------------------------------------ encoders ------
// 3 pulses / motor rev per channel × 48 gearbox = 144 rising edges per wheel
// revolution. We count CHANGE on channel A -> 288 counts per wheel revolution.
constexpr float COUNTS_PER_WHEEL_REV_DEFAULT = 288.0f;
constexpr float WHEEL_DIAMETER_MM_DEFAULT    = 65.0f;
constexpr float MOTOR_RATED_WHEEL_RPM        = 155.0f;

// ---------------------------------------------------------- timing (ms) -----
constexpr uint32_t CONTROL_PERIOD_MS   = 20;    // handle read + ramp: 50 Hz
constexpr uint32_t SPEED_PERIOD_MS     = 100;   // RPM sample + PID: 10 Hz
constexpr uint32_t TELEMETRY_PERIOD_MS = 100;   // WebSocket telemetry: 10 Hz
constexpr uint32_t DRIVE_CMD_STALE_MS  = 500;   // joystick/turn cmd expires
constexpr uint32_t STA_CONNECT_TIMEOUT_MS = 15000;  // then fall back to SoftAP
constexpr uint32_t CENTER_CAL_MS       = 3000;  // handle center calibration

// ------------------------------------------------------------- handle -------
constexpr int ADC_MAX            = 4095;
constexpr int HANDLE_OVERSAMPLE  = 8;       // readings averaged per sample
constexpr int HANDLE_FAULT_LOW   = 25;      // stuck at the rails => fault
constexpr int HANDLE_FAULT_HIGH  = ADC_MAX - 25;
constexpr uint32_t HANDLE_FAULT_MS = 300;   // must persist this long

// ------------------------------------------------------------- logging ------
constexpr const char* SESSIONS_DIR      = "/sessions";
constexpr size_t      LOG_BUFFER_BYTES  = 6144;   // RAM buffer before flush
constexpr float       FS_MIN_FREE_RATIO = 0.10f;  // refuse sessions below 10%

// -------------------------------------------------------------- network -----
constexpr const char* MDNS_HOST          = "spikerehab";
constexpr const char* AP_PASSWORD_DEFAULT = "rehab1234";
constexpr size_t      WS_MAX_MSG_BYTES   = 1536;  // largest accepted command

// ------------------------------------------------------------ bluetooth -----
// Nordic UART Service UUIDs: the app (Web Bluetooth) and generic BLE terminal
// apps (nRF Connect, Serial Bluetooth Terminal...) can all talk to the robot.
#define BLE_SERVICE_UUID "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define BLE_RX_UUID      "6e400002-b5a3-f393-e0a9-e50e24dcca9e"  // app -> robot (write)
#define BLE_TX_UUID      "6e400003-b5a3-f393-e0a9-e50e24dcca9e"  // robot -> app (notify)
constexpr size_t BLE_TX_BUFFER     = 4096;  // outgoing bytes waiting for notify
constexpr size_t FILE_CHUNK_BYTES  = 768;   // session file chunk per message (BLE)
