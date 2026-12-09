// ============================================================================
//  Settings — every therapist-tunable parameter, persisted in NVS.
//
//  Stored as one JSON document in Preferences (namespace "spike", key "cfg").
//  JSON keeps the store forward-compatible: a newer firmware simply fills any
//  missing key with its default, an older one ignores unknown keys.
// ============================================================================
#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#include "Config.h"

enum class Steering : uint8_t { Straight, Assisted };

struct Settings {
  // --- handle -------------------------------------------------------------
  int   handleCenter   = 2048;   // ADC reading at rest
  int   deadZone       = 180;    // ± ADC counts ignored around the center
  float alpha          = 0.15f;  // exponential smoothing (0..1, lower = smoother)
  bool  invertHandle   = false;  // swap forward/backward
  float handleAngleDeg = 270.0f; // mechanical travel of the potentiometer

  // --- motion -------------------------------------------------------------
  int   pwmMax         = 150;    // global hard cap (0..255) no mode may exceed
  int   pwmStart       = 0;      // minimum PWM once moving (driver dead band)
  float rampRate       = 400.0f; // max PWM change per second (soft ramp)
  bool  invertLeftMotor   = false;
  bool  invertRightMotor  = false;
  bool  invertLeftEncoder = false;
  bool  invertRightEncoder = false;
  Steering steering    = Steering::Straight;
  float turnGain       = 0.5f;   // how strong app steering is (0..1)

  // --- closed loop ----------------------------------------------------------
  float kp           = 2.0f;     // PWM per RPM of error
  float ki           = 1.0f;     // PWM per (RPM·s) of integrated error
  float kff          = 1.2f;     // feed-forward PWM per target RPM
  float rpmMax       = 120.0f;   // max target allowed in speed mode
  float straightGain = 0.5f;     // PWM per count of L/R mismatch

  // --- encoders / geometry ----------------------------------------------------
  float countsPerRev    = COUNTS_PER_WHEEL_REV_DEFAULT;
  float wheelDiameterMm = WHEEL_DIAMETER_MM_DEFAULT;

  // --- safety ---------------------------------------------------------------
  uint32_t timeoutMs = 1000;     // heartbeat timeout (never above 1000)
  int      stallPct  = 60;       // % of pwmMax considered "pushing hard"
  uint32_t stallMs   = 1500;     // … with ~0 RPM for this long => stall

  // --- activity presets: speed cap as % of pwmMax ---------------------------
  int presetFreeDrive    = 80;
  int presetDrawing      = 20;
  int presetNumbers      = 40;
  int presetColors       = 60;
  int presetColorsTarget = 30;
  int presetLetters      = 40;
  int repeatSeconds      = 5;    // how often numbers/letters are re-announced
  String words = "MA,ME,MI,MO,MU,PA,PE,PI,PO,PU,SA,SE,SI,SO,SU,LA,LE,LI,LO,LU,"
                 "MAMÁ,PAPÁ,SOL,LUNA,CASA,MESA";

  // --- sessions -------------------------------------------------------------
  uint32_t logPeriodMs  = 200;
  uint32_t flushPeriodS = 5;
  uint32_t maxFileKB    = 512;
  float    repThreshold = 0.15f; // normalized handle position for repetitions

  // --- network & access -----------------------------------------------------
  String robotName = "SPIKE-Rehab Spark";
  bool   wifiStation = false;    // false = SoftAP (default), true = join clinic Wi-Fi
  String apPassword = AP_PASSWORD_DEFAULT;
  String staSsid;
  String staPassword;
  String pin = "1234";           // settings-screen PIN

  // ------------------------------------------------------------------------
  void load();                   // from NVS (defaults for anything missing)
  bool save() const;             // to NVS
  static void factoryReset();    // erase NVS namespace

  /// Serialize. Secrets (PIN, Wi-Fi passwords) are only included for NVS.
  void toJson(JsonObject obj, bool includeSecrets) const;

  /// Apply a partial update. Unknown keys are ignored, values are clamped to
  /// safe ranges. Returns true if Wi-Fi settings changed (reboot needed).
  bool applyJson(JsonObjectConst obj);

  /// Speed cap (fraction of pwmMax) for a preset name; -1 if unknown.
  float presetCap(const String& name, bool onTarget) const;
};

extern Settings settings;
