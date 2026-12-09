// ============================================================================
//  Safety — the non-negotiable rules. Each check returns the reason a safety
//  stop is required (or nullptr). The Robot performs the actual stop.
//
//   * timeout      no command/ping from the controlling app for timeoutMs
//   * stall        PWM above stallPct of pwmMax with ~0 RPM for stallMs
//   * handle_fault potentiometer stuck at a rail (unplugged/broken) in
//                  handle mode
//   * disconnect   the controlling app's WebSocket closed
//   * estop        STOP pressed in any connected app
// ============================================================================
#pragma once

#include <Arduino.h>

#include "MotorController.h"

class Safety {
 public:
  /// Heartbeat from the controlling client (any valid command or ping).
  void feed(uint32_t nowMs) { lastBeatMs_ = nowMs; }
  /// Restart all timers (call when motors are (re)enabled).
  void reset(uint32_t nowMs);

  const char* checkTimeout(uint32_t nowMs) const;
  /// Call at SPEED_PERIOD_MS with fresh RPM. Returns "stall" if blocked;
  /// `side` tells which wheel.
  const char* checkStall(uint32_t nowMs, Side& side);

  uint32_t msSinceBeat(uint32_t nowMs) const { return nowMs - lastBeatMs_; }

 private:
  uint32_t lastBeatMs_ = 0;
  uint32_t stallSince_[2] = {0, 0};
  bool     stalling_[2]   = {false, false};
};

extern Safety safety;
