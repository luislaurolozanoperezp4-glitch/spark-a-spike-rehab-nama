// ============================================================================
//  Robot — the application: control modes, command handling, safety stops,
//  control authority (one controlling client) and telemetry.
//
//  All methods run in the Arduino loop task.
// ============================================================================
#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#include "Comms.h"

enum class Mode : uint8_t { Idle, Handle, Joystick, Speed, Test };

class Robot {
 public:
  void begin();
  void loop();

  /// Entry point for Comms events (connect / disconnect / message).
  static void onComms(Comms::EventKind kind, uint32_t clientId, JsonDocument* doc);

 private:
  struct Client {
    uint32_t id     = 0;
    bool     authed = false;  // entered the settings PIN
  };

  // --- event handling ---------------------------------------------------------
  void onConnect(uint32_t id);
  void onDisconnect(uint32_t id);
  void onMessage(uint32_t id, JsonDocument& msg);
  Client* findClient(uint32_t id);

  // --- actions ------------------------------------------------------------------
  void setMode(Mode m);
  void enable();
  void estop();
  void safetyStop(const char* reason, const char* detail = nullptr);
  void takeControl(uint32_t id);

  // --- periodic work ------------------------------------------------------------
  void controlTick(uint32_t now, float dt);
  void speedTick(uint32_t now, float dt);
  void sendTelemetry(uint32_t now);
  void fillSample(struct LogSample& s) const;

  // --- outgoing helpers -----------------------------------------------------------
  void ack(uint32_t id, const char* forType, bool ok, const char* error = nullptr);
  void sendSettings(uint32_t id, bool toAll);
  void sendHello(uint32_t id);

  static const char* modeName(Mode m);
  static bool        parseMode(const char* s, Mode& out);
  static void        mix(float throttle, float turn, float& left, float& right);

  // --- state --------------------------------------------------------------------
  Mode     mode_       = Mode::Idle;
  bool     enabled_    = false;     // motors disabled at boot
  const char* safety_  = nullptr;   // last safety stop reason (until enable)
  String   preset_     = "free_drive";
  bool     onTarget_   = false;     // colors preset: slow down near the target
  uint32_t controller_ = 0;         // WebSocket client id with control (0 = none)
  Client   clients_[8];

  // commands
  float    driveThrottle_ = 0, driveTurn_ = 0;
  uint32_t lastDriveMs_   = 0;
  float    targetRpm_[2]  = {0, 0};
  bool     syncStraight_  = false;
  int32_t  syncBase_[2]   = {0, 0};
  int      testPwm_[2]    = {0, 0};

  // counts-per-rev calibration
  bool     cprActive_     = false;
  int32_t  cprBase_[2]    = {0, 0};

  // timers
  uint32_t lastControlMs_ = 0, lastSpeedMs_ = 0, lastTelemetryMs_ = 0;
};

extern Robot robot;
