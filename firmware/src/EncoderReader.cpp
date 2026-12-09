#include "EncoderReader.h"

#include <soc/gpio_struct.h>

#include "Config.h"
#include "Settings.h"

EncoderReader encoders;

namespace {
volatile int32_t   g_counts[2] = {0, 0};
portMUX_TYPE       g_mux       = portMUX_INITIALIZER_UNLOCKED;

// All four encoder pins are >= 32, so they live in GPIO_IN1_REG (bit = pin-32).
// Reading the register directly keeps the ISR in IRAM and safe to run while
// the flash cache is disabled (e.g. during a LittleFS write).
static_assert(Pins::LEFT_ENC_A >= 32 && Pins::LEFT_ENC_B >= 32 && Pins::RIGHT_ENC_A >= 32 &&
                  Pins::RIGHT_ENC_B >= 32,
              "encoder ISR assumes pins 32..39");

// (GPIO.in1 is the memory-mapped GPIO_IN1_REG; using the struct avoids the
// REG_READ macro's DPORT compile-time check, which warns inside an anonymous
// namespace.)
inline bool IRAM_ATTR readHighPin(uint8_t pin) {
  return (GPIO.in1.val >> (pin - 32)) & 0x1;
}

void IRAM_ATTR isrLeft() {
  const bool a = readHighPin(Pins::LEFT_ENC_A);
  const bool b = readHighPin(Pins::LEFT_ENC_B);
  portENTER_CRITICAL_ISR(&g_mux);
  g_counts[0] += (a != b) ? 1 : -1;
  portEXIT_CRITICAL_ISR(&g_mux);
}

void IRAM_ATTR isrRight() {
  const bool a = readHighPin(Pins::RIGHT_ENC_A);
  const bool b = readHighPin(Pins::RIGHT_ENC_B);
  portENTER_CRITICAL_ISR(&g_mux);
  g_counts[1] += (a != b) ? 1 : -1;
  portEXIT_CRITICAL_ISR(&g_mux);
}
}  // namespace

void EncoderReader::begin() {
  // Input-only pins without internal pull-ups; the encoder board has its own.
  pinMode(Pins::LEFT_ENC_A, INPUT);
  pinMode(Pins::LEFT_ENC_B, INPUT);
  pinMode(Pins::RIGHT_ENC_A, INPUT);
  pinMode(Pins::RIGHT_ENC_B, INPUT);
  attachInterrupt(digitalPinToInterrupt(Pins::LEFT_ENC_A), isrLeft, CHANGE);
  attachInterrupt(digitalPinToInterrupt(Pins::RIGHT_ENC_A), isrRight, CHANGE);
}

int32_t EncoderReader::counts(Side side) const {
  const int i = static_cast<int>(side);
  portENTER_CRITICAL(&g_mux);
  const int32_t c = g_counts[i];
  portEXIT_CRITICAL(&g_mux);
  const bool invert = side == Side::Left ? settings.invertLeftEncoder : settings.invertRightEncoder;
  return invert ? -c : c;
}

void EncoderReader::sample(uint32_t nowMs) {
  const int32_t c[2] = {counts(Side::Left), counts(Side::Right)};

  // Ring buffer: write the newest sample at head_, then advance. Once full,
  // head_ points at the oldest sample (the next one to be overwritten).
  const int newest   = head_;
  history_[0][newest] = c[0];
  history_[1][newest] = c[1];
  timeHist_[newest]   = nowMs;
  head_ = (head_ + 1) % WINDOW;
  if (filled_ < WINDOW) ++filled_;

  if (filled_ >= 2) {
    const int oldest = (filled_ < WINDOW) ? 0 : head_;
    const float dtMin = (nowMs - timeHist_[oldest]) / 60000.0f;
    for (int i = 0; i < 2; ++i) {
      const float dc = static_cast<float>(history_[i][newest] - history_[i][oldest]);
      rpm_[i] = dtMin > 0 ? (dc / settings.countsPerRev) / dtMin : 0.0f;
    }
  }

  // Odometer: unsigned path length (forward + backward both count).
  const float cmPerCount = (PI * settings.wheelDiameterMm / 10.0f) / settings.countsPerRev;
  const float d0 = fabsf(static_cast<float>(c[0] - lastForOdo_[0]));
  const float d1 = fabsf(static_cast<float>(c[1] - lastForOdo_[1]));
  odometerCm_ += 0.5f * (d0 + d1) * cmPerCount;
  lastForOdo_[0] = c[0];
  lastForOdo_[1] = c[1];
}

float EncoderReader::revolutions(Side side) const {
  return static_cast<float>(counts(side)) / settings.countsPerRev;
}

float EncoderReader::distanceCm() const {
  const float revs = 0.5f * (revolutions(Side::Left) + revolutions(Side::Right));
  return revs * PI * settings.wheelDiameterMm / 10.0f;
}
