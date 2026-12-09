// ============================================================================
//  EncoderReader — quadrature Hall encoders on both wheels.
//
//  Counting: interrupt on CHANGE of channel A, direction from channel B
//  (same scheme as the original sketch) => 288 counts / wheel rev by default.
//
//  RPM is computed from a sliding window of count samples taken every
//  SPEED_PERIOD_MS, which gives ~1.4 RPM resolution with ~300 ms latency at
//  288 counts/rev: smooth enough for display and for the speed PI loop.
// ============================================================================
#pragma once

#include <Arduino.h>

#include "MotorController.h"  // Side

class EncoderReader {
 public:
  void begin();

  /// Sample counts and update RPM. Call every SPEED_PERIOD_MS.
  void sample(uint32_t nowMs);

  /// Atomic read of the signed count (already corrected by invert setting).
  int32_t counts(Side side) const;
  float   rpm(Side side) const { return rpm_[static_cast<int>(side)]; }
  float   revolutions(Side side) const;
  /// Average distance travelled by both wheels, signed, in cm.
  float   distanceCm() const;
  /// Total (unsigned) path length travelled since boot, in cm.
  float   odometerCm() const { return odometerCm_; }

 private:
  static constexpr int WINDOW = 4;  // samples => window of 3 periods
  int32_t  history_[2][WINDOW] = {};
  uint32_t timeHist_[WINDOW]   = {};
  int      head_  = 0;
  int      filled_ = 0;
  float    rpm_[2] = {0, 0};
  float    odometerCm_ = 0;
  int32_t  lastForOdo_[2] = {0, 0};
};

extern EncoderReader encoders;
