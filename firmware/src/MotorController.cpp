#include "MotorController.h"

#include "Config.h"
#include "Settings.h"

MotorController motors;

namespace {
struct MotorPins {
  uint8_t en, inA, inB;
};
constexpr MotorPins PINS[2] = {
    {Pins::LEFT_EN, Pins::LEFT_IN1, Pins::LEFT_IN2},
    {Pins::RIGHT_EN, Pins::RIGHT_IN3, Pins::RIGHT_IN4},
};

float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
}  // namespace

void MotorController::begin() {
  for (const MotorPins& p : PINS) {
    pinMode(p.inA, OUTPUT);
    pinMode(p.inB, OUTPUT);
    digitalWrite(p.inA, LOW);
    digitalWrite(p.inB, LOW);
    // Core 3.x LEDC API: channel is chosen automatically per pin.
    ledcAttach(p.en, MOTOR_PWM_FREQ_HZ, MOTOR_PWM_BITS);
    ledcWrite(p.en, 0);
  }
  stopNow();
}

void MotorController::setTarget(float left, float right) {
  setTarget(Side::Left, left);
  setTarget(Side::Right, right);
}

void MotorController::setTarget(Side side, float value) {
  const float cap = static_cast<float>(settings.pwmMax);
  target_[idx(side)] = clampf(value, -cap, cap);
}

void MotorController::update(float dt) {
  const float cap     = static_cast<float>(settings.pwmMax);
  const float maxStep = settings.rampRate * dt;

  for (int i = 0; i < 2; ++i) {
    // pwmMax may have been lowered from the app: re-clamp everything.
    target_[i] = clampf(target_[i], -cap, cap);
    const float delta = target_[i] - applied_[i];
    applied_[i] += clampf(delta, -maxStep, maxStep);
    applied_[i] = clampf(applied_[i], -cap, cap);

    // Snap tiny residuals to exactly zero so the car really stops.
    if (target_[i] == 0.0f && fabsf(applied_[i]) < 1.0f) applied_[i] = 0.0f;

    // Dead-band compensation: remap 0..cap to pwmStart..cap so small handle
    // movements still move the car (TT motors + L298N need ~60-90 PWM).
    float mag = fabsf(applied_[i]);
    if (deadbandComp_ && mag >= 1.0f && settings.pwmStart > 0) {
      const float start = static_cast<float>(settings.pwmStart);
      mag = start + mag * (cap - start) / cap;
    }
    const int duty = static_cast<int>(lroundf(clampf(mag, 0.0f, cap)));
    write(static_cast<Side>(i), applied_[i] < 0 ? -duty : duty);
  }
}

void MotorController::stopNow() {
  for (int i = 0; i < 2; ++i) {
    target_[i]  = 0;
    applied_[i] = 0;
    write(static_cast<Side>(i), 0);
  }
}

void MotorController::write(Side side, int signedDuty) {
  const int i = idx(side);
  output_[i]  = signedDuty;

  const bool invert = side == Side::Left ? settings.invertLeftMotor : settings.invertRightMotor;
  int duty = invert ? -signedDuty : signedDuty;

  const MotorPins& p = PINS[i];
  if (duty > 0) {
    digitalWrite(p.inA, HIGH);
    digitalWrite(p.inB, LOW);
  } else if (duty < 0) {
    digitalWrite(p.inA, LOW);
    digitalWrite(p.inB, HIGH);
    duty = -duty;
  } else {
    // Coast: both inputs low. Gentler than braking for a child-driven toy.
    digitalWrite(p.inA, LOW);
    digitalWrite(p.inB, LOW);
  }
  ledcWrite(p.en, static_cast<uint32_t>(duty));
}
