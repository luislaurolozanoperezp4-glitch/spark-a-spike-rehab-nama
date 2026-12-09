#include "HandleInput.h"

#include "Config.h"
#include "Settings.h"

HandleInput handle;

void HandleInput::begin() {
  // 12-bit, default attenuation (full ~0..3.3 V range on core 3.x).
  analogReadResolution(12);
  pinMode(Pins::HANDLE_POT, INPUT);
  raw_ = readOversampled();
}

int HandleInput::readOversampled() const {
  uint32_t sum = 0;
  for (int i = 0; i < HANDLE_OVERSAMPLE; ++i) sum += analogRead(Pins::HANDLE_POT);
  return static_cast<int>(sum / HANDLE_OVERSAMPLE);
}

void HandleInput::update(uint32_t nowMs) {
  raw_ = readOversampled();

  // --- fault detection: reading pinned to a rail for HANDLE_FAULT_MS --------
  // (an unplugged pot with the recommended pull-down reads ~0; a broken
  // ground reads ~4095). The handle's mechanical travel never reaches the
  // ends of a 270° pot, so a rail reading is never a legitimate position.
  const bool rail = raw_ <= HANDLE_FAULT_LOW || raw_ >= HANDLE_FAULT_HIGH;
  if (rail) {
    if (!onRail_) {
      onRail_      = true;
      railSinceMs_ = nowMs;
    }
    if (nowMs - railSinceMs_ >= HANDLE_FAULT_MS) fault_ = true;
  } else {
    onRail_ = false;
    fault_  = false;
  }

  // --- position, dead zone, normalization ------------------------------------
  const int center = settings.handleCenter;
  int offset = raw_ - center;
  if (settings.invertHandle) offset = -offset;

  // Each side is normalized by its own span, so an off-center calibration
  // still reaches ±1 at both ends.
  const float spanPos = static_cast<float>(ADC_MAX - center);
  const float spanNeg = static_cast<float>(center);
  const float span    = offset >= 0 ? (settings.invertHandle ? spanNeg : spanPos)
                                    : (settings.invertHandle ? spanPos : spanNeg);
  pos_ = constrain(offset / span, -1.0f, 1.0f);

  const int dz = settings.deadZone;
  if (abs(offset) <= dz || fault_) {
    norm_ = 0.0f;
  } else {
    const float usable = max(span - static_cast<float>(dz), 1.0f);
    const float mag    = (abs(offset) - dz) / usable;
    norm_ = constrain(offset > 0 ? mag : -mag, -1.0f, 1.0f);
  }

  // --- exponential smoothing (α = 0.15 by default, as in the clinical v1) ---
  filtered_ = settings.alpha * norm_ + (1.0f - settings.alpha) * filtered_;
  // Snap to zero so the car never creeps after the handle is released.
  if (norm_ == 0.0f && fabsf(filtered_) < 0.02f) filtered_ = 0.0f;

  // --- center calibration accumulation ---------------------------------------
  if (calState_ == CalState::Running) {
    calSum_ += static_cast<uint64_t>(raw_);
    ++calN_;
    calMin_ = min(calMin_, raw_);
    calMax_ = max(calMax_, raw_);
    if (nowMs - calStartMs_ >= CENTER_CAL_MS) {
      calCenter_ = calN_ ? static_cast<int>(calSum_ / calN_) : center;
      calSpread_ = calMax_ - calMin_;
      // Reject if the handle moved during calibration (spread larger than the
      // dead zone) or if it is stuck at a rail.
      const bool ok = !fault_ && calSpread_ <= max(2 * settings.deadZone, 120) &&
                      calCenter_ > 200 && calCenter_ < ADC_MAX - 200;
      calState_ = ok ? CalState::Done : CalState::Failed;
      calResultPending_ = true;
    }
  }
}

float HandleInput::angleDeg() const {
  int offset = raw_ - settings.handleCenter;
  if (settings.invertHandle) offset = -offset;
  return offset * settings.handleAngleDeg / static_cast<float>(ADC_MAX);
}

void HandleInput::startCenterCalibration(uint32_t nowMs) {
  calState_   = CalState::Running;
  calResultPending_ = false;
  calStartMs_ = nowMs;
  calN_   = 0;
  calSum_ = 0;
  calMin_ = ADC_MAX;
  calMax_ = 0;
}

bool HandleInput::takeCalResult(CalState& state, int& center, int& spread) {
  if (!calResultPending_) return false;
  calResultPending_ = false;
  state  = calState_;
  center = calCenter_;
  spread = calSpread_;
  calState_ = CalState::Idle;
  return true;
}

float HandleInput::calProgress(uint32_t nowMs) const {
  if (calState_ != CalState::Running) return 0.0f;
  return constrain((nowMs - calStartMs_) / static_cast<float>(CENTER_CAL_MS), 0.0f, 1.0f);
}
