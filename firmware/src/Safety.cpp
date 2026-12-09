#include "Safety.h"

#include "EncoderReader.h"
#include "Settings.h"

Safety safety;

namespace {
constexpr float STALL_RPM = 3.0f;  // "~0 RPM"
}

void Safety::reset(uint32_t nowMs) {
  lastBeatMs_  = nowMs;
  stalling_[0] = stalling_[1] = false;
}

const char* Safety::checkTimeout(uint32_t nowMs) const {
  return (nowMs - lastBeatMs_ > settings.timeoutMs) ? "timeout" : nullptr;
}

const char* Safety::checkStall(uint32_t nowMs, Side& side) {
  const float threshold = settings.pwmMax * settings.stallPct / 100.0f;
  for (int i = 0; i < 2; ++i) {
    const Side s = static_cast<Side>(i);
    const bool pushing = fabsf(static_cast<float>(motors.output(s))) > threshold;
    const bool still   = fabsf(encoders.rpm(s)) < STALL_RPM;
    if (pushing && still) {
      if (!stalling_[i]) {
        stalling_[i]   = true;
        stallSince_[i] = nowMs;
      } else if (nowMs - stallSince_[i] > settings.stallMs) {
        stalling_[i] = false;
        side = s;
        return "stall";
      }
    } else {
      stalling_[i] = false;
    }
  }
  return nullptr;
}
