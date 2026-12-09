#include "SpeedPID.h"

#include "Settings.h"

float SpeedPID::update(float targetRpm, float measuredRpm, float dt) {
  const float cap = static_cast<float>(settings.pwmMax);

  if (targetRpm == 0.0f) {
    // Stopping: don't let a stale integral push the wheel around.
    reset();
    return 0.0f;
  }

  const float error = targetRpm - measuredRpm;
  const float ff    = settings.kff * targetRpm;
  const float p     = settings.kp * error;

  // Conditional integration (anti-windup): only integrate while the output
  // is not saturated in the direction the error is pushing.
  const float tentative = ff + p + settings.ki * integral_;
  const bool  saturatedHigh = tentative >= cap && error > 0;
  const bool  saturatedLow  = tentative <= -cap && error < 0;
  if (!saturatedHigh && !saturatedLow) integral_ += error * dt;

  // Hard bound on the integral contribution as a second line of defense.
  if (settings.ki > 0) {
    const float iMax = cap / settings.ki;
    integral_ = constrain(integral_, -iMax, iMax);
  }

  float out = ff + p + settings.ki * integral_;
  out = constrain(out, -cap, cap);
  lastOutput_ = out;
  return out;
}
