// ============================================================================
//  SpeedPID — closed-loop wheel speed control (feed-forward + P or PI).
//
//    pwm = kff·target + kp·error + ki·∫error dt
//
//  Signed targets are supported (the original test sketch used abs() and
//  clamped to 0..MAX, so it could only drive forward). Setting ki = 0 gives a
//  pure P controller like the original KP = 2.0 sketch. The integrator is
//  clamped (anti-windup) so a blocked wheel does not wind up to full power.
// ============================================================================
#pragma once

#include <Arduino.h>

class SpeedPID {
 public:
  void  reset() { integral_ = 0; lastOutput_ = 0; }
  /// Returns a signed PWM command, clamped to ±pwmMax.
  float update(float targetRpm, float measuredRpm, float dtSeconds);
  float lastOutput() const { return lastOutput_; }

 private:
  float integral_   = 0;
  float lastOutput_ = 0;
};
