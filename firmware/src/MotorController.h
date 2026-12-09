// ============================================================================
//  MotorController — two DC motors on an L298N-style dual H-bridge.
//
//  * Signed command per side in PWM units (-255..255, + = forward).
//  * Hard cap: |command| never exceeds settings.pwmMax.
//  * Soft ramp: the applied duty moves toward the command at most
//    settings.rampRate PWM/s, so a spastic jerk on the handle becomes a
//    smooth acceleration of the car.
//  * stopNow() bypasses the ramp (emergency / safety stops).
// ============================================================================
#pragma once

#include <Arduino.h>

enum class Side : uint8_t { Left = 0, Right = 1 };

class MotorController {
 public:
  void begin();

  /// Set the desired signed PWM for both sides (clamped to ±pwmMax).
  void setTarget(float left, float right);
  void setTarget(Side side, float value);

  /// Advance the ramp and write the outputs. Call at a fixed rate.
  void update(float dtSeconds);

  /// Immediate stop, no ramp. Also clears targets.
  void stopNow();

  /// Applied (ramped) duty, signed, before the pwmStart remap.
  float applied(Side side) const { return applied_[idx(side)]; }
  /// Duty actually written to the EN pin, signed (what telemetry shows).
  int output(Side side) const { return output_[idx(side)]; }
  float target(Side side) const { return target_[idx(side)]; }

  /// When false, pwmStart compensation is skipped (closed-loop PID handles it).
  void setDeadbandCompensation(bool on) { deadbandComp_ = on; }

 private:
  static constexpr int idx(Side s) { return static_cast<int>(s); }
  void write(Side side, int signedDuty);

  float target_[2]  = {0, 0};
  float applied_[2] = {0, 0};
  int   output_[2]  = {0, 0};
  bool  deadbandComp_ = true;
};

extern MotorController motors;
