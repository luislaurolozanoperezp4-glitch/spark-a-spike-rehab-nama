// ============================================================================
//  HandleInput — the ergonomic handle's potentiometer (GPIO 32, ADC1).
//
//  Pipeline (every CONTROL_PERIOD_MS):
//    raw     = average of HANDLE_OVERSAMPLE readings (0..4095)
//    pos     = (raw - center) / half-range, inverted if configured  (-1..1)
//    norm    = pos with the dead zone removed and rescaled          (-1..1)
//    filtered= α·norm + (1-α)·filtered  (exponential smoothing, as in v1)
//
//  Also handles the 3-second center calibration (non-blocking) and fault
//  detection (unplugged pot / reading stuck at a rail).
// ============================================================================
#pragma once

#include <Arduino.h>

class HandleInput {
 public:
  enum class CalState : uint8_t { Idle, Running, Done, Failed };

  void begin();
  void update(uint32_t nowMs);

  int   raw() const { return raw_; }
  /// Position relative to center, -1..1, no dead zone (for range-of-motion).
  float position() const { return pos_; }
  /// Dead-zone-corrected command, -1..1 (0 inside the dead zone).
  float norm() const { return norm_; }
  /// Smoothed command used to drive the car.
  float filtered() const { return filtered_; }
  /// Handle angle from center in degrees (uses settings.handleAngleDeg).
  float angleDeg() const;
  bool  insideDeadZone() const { return norm_ == 0.0f; }
  bool  fault() const { return fault_; }

  /// Reset the smoothing state (e.g. when (re-)enabling the motors).
  void resetFilter() { filtered_ = 0; }

  // --- center calibration ---------------------------------------------------
  void     startCenterCalibration(uint32_t nowMs);
  CalState calState() const { return calState_; }
  /// Consume a finished calibration result (returns true once per result).
  bool     takeCalResult(CalState& state, int& center, int& spread);
  float    calProgress(uint32_t nowMs) const;

 private:
  int   readOversampled() const;

  int   raw_      = 2048;
  float pos_      = 0;
  float norm_     = 0;
  float filtered_ = 0;
  bool  fault_    = false;
  uint32_t railSinceMs_ = 0;
  bool     onRail_      = false;

  CalState calState_ = CalState::Idle;
  bool     calResultPending_ = false;
  uint32_t calStartMs_ = 0;
  uint32_t calN_   = 0;
  uint64_t calSum_ = 0;
  int      calMin_ = 4095;
  int      calMax_ = 0;
  int      calCenter_ = 0;
  int      calSpread_ = 0;
};

extern HandleInput handle;
