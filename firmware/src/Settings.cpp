#include "Settings.h"

#include <Preferences.h>

Settings settings;

namespace {
constexpr const char* NVS_NAMESPACE = "spike";
constexpr const char* NVS_KEY       = "cfg";

// Small helpers: read a key if present and clamp it into [lo, hi].
template <typename T, typename L>
void readClamped(JsonObjectConst obj, const char* key, T& target, L lo, L hi) {
  JsonVariantConst v = obj[key];
  if (!v.is<float>()) return;  // ArduinoJson: true for any number
  // Clamp in double precision so negative inputs never wrap unsigned targets.
  double value = v.as<double>();
  if (value < static_cast<double>(lo)) value = static_cast<double>(lo);
  if (value > static_cast<double>(hi)) value = static_cast<double>(hi);
  target = static_cast<T>(value);
}

void readBool(JsonObjectConst obj, const char* key, bool& target) {
  JsonVariantConst v = obj[key];
  if (v.is<bool>()) target = v.as<bool>();
}

void readString(JsonObjectConst obj, const char* key, String& target, size_t maxLen) {
  JsonVariantConst v = obj[key];
  if (!v.is<const char*>()) return;
  String s = v.as<const char*>();
  if (s.length() > maxLen) s = s.substring(0, maxLen);
  target = s;
}
}  // namespace

void Settings::load() {
  Preferences prefs;
  if (!prefs.begin(NVS_NAMESPACE, true)) {
    return;  // namespace does not exist yet: keep defaults
  }
  String raw = prefs.getString(NVS_KEY, "");
  prefs.end();
  if (raw.isEmpty()) return;

  JsonDocument doc;
  if (deserializeJson(doc, raw) != DeserializationError::Ok) {
    Serial.println(F("[settings] stored JSON corrupt, using defaults"));
    return;
  }
  applyJson(doc.as<JsonObjectConst>());
}

bool Settings::save() const {
  JsonDocument doc;
  toJson(doc.to<JsonObject>(), true);
  String raw;
  serializeJson(doc, raw);

  Preferences prefs;
  if (!prefs.begin(NVS_NAMESPACE, false)) return false;
  const size_t written = prefs.putString(NVS_KEY, raw);
  prefs.end();
  return written == raw.length();
}

void Settings::factoryReset() {
  Preferences prefs;
  if (prefs.begin(NVS_NAMESPACE, false)) {
    prefs.clear();
    prefs.end();
  }
}

void Settings::toJson(JsonObject o, bool includeSecrets) const {
  o["handle_center"]    = handleCenter;
  o["dead_zone"]        = deadZone;
  o["alpha"]            = alpha;
  o["invert_handle"]    = invertHandle;
  o["handle_angle_deg"] = handleAngleDeg;

  o["pwm_max"]   = pwmMax;
  o["pwm_start"] = pwmStart;
  o["ramp_rate"] = rampRate;
  o["invert_left_motor"]    = invertLeftMotor;
  o["invert_right_motor"]   = invertRightMotor;
  o["invert_left_encoder"]  = invertLeftEncoder;
  o["invert_right_encoder"] = invertRightEncoder;
  o["steering"]  = steering == Steering::Assisted ? "assisted" : "straight";
  o["turn_gain"] = turnGain;

  o["kp"]            = kp;
  o["ki"]            = ki;
  o["kff"]           = kff;
  o["rpm_max"]       = rpmMax;
  o["straight_gain"] = straightGain;

  o["counts_per_rev"]    = countsPerRev;
  o["wheel_diameter_mm"] = wheelDiameterMm;

  o["timeout_ms"] = timeoutMs;
  o["stall_pct"]  = stallPct;
  o["stall_ms"]   = stallMs;

  JsonObject p = o["presets"].to<JsonObject>();
  p["free_drive"]    = presetFreeDrive;
  p["drawing"]       = presetDrawing;
  p["numbers"]       = presetNumbers;
  p["colors"]        = presetColors;
  p["colors_target"] = presetColorsTarget;
  p["letters"]       = presetLetters;
  o["repeat_s"] = repeatSeconds;
  o["words"]    = words;

  o["log_period_ms"]  = logPeriodMs;
  o["flush_period_s"] = flushPeriodS;
  o["max_file_kb"]    = maxFileKB;
  o["rep_threshold"]  = repThreshold;

  o["robot_name"] = robotName;
  o["wifi_mode"]  = wifiStation ? "sta" : "ap";
  o["sta_ssid"]   = staSsid;
  if (includeSecrets) {
    o["ap_password"]  = apPassword;
    o["sta_password"] = staPassword;
    o["pin"]          = pin;
  } else {
    // Never leak secrets to the app; tell it whether they are set.
    o["sta_password_set"] = !staPassword.isEmpty();
  }
}

bool Settings::applyJson(JsonObjectConst o) {
  readClamped(o, "handle_center", handleCenter, 200, ADC_MAX - 200);
  readClamped(o, "dead_zone", deadZone, 0, 1000);
  readClamped(o, "alpha", alpha, 0.01f, 1.0f);
  readBool(o, "invert_handle", invertHandle);
  readClamped(o, "handle_angle_deg", handleAngleDeg, 10.0f, 360.0f);

  readClamped(o, "pwm_max", pwmMax, 30, PWM_ABSOLUTE_MAX);
  readClamped(o, "pwm_start", pwmStart, 0, 200);
  if (pwmStart > pwmMax) pwmStart = pwmMax;
  readClamped(o, "ramp_rate", rampRate, 20.0f, 5000.0f);
  readBool(o, "invert_left_motor", invertLeftMotor);
  readBool(o, "invert_right_motor", invertRightMotor);
  readBool(o, "invert_left_encoder", invertLeftEncoder);
  readBool(o, "invert_right_encoder", invertRightEncoder);
  if (o["steering"].is<const char*>()) {
    steering = strcmp(o["steering"].as<const char*>(), "assisted") == 0 ? Steering::Assisted
                                                                         : Steering::Straight;
  }
  readClamped(o, "turn_gain", turnGain, 0.0f, 1.0f);

  readClamped(o, "kp", kp, 0.0f, 50.0f);
  readClamped(o, "ki", ki, 0.0f, 50.0f);
  readClamped(o, "kff", kff, 0.0f, 10.0f);
  readClamped(o, "rpm_max", rpmMax, 5.0f, MOTOR_RATED_WHEEL_RPM);
  readClamped(o, "straight_gain", straightGain, 0.0f, 10.0f);

  readClamped(o, "counts_per_rev", countsPerRev, 10.0f, 10000.0f);
  readClamped(o, "wheel_diameter_mm", wheelDiameterMm, 10.0f, 300.0f);

  // Safety: the heartbeat timeout may be made stricter but never looser than 1 s.
  readClamped(o, "timeout_ms", timeoutMs, 250UL, 1000UL);
  readClamped(o, "stall_pct", stallPct, 20, 100);
  readClamped(o, "stall_ms", stallMs, 500UL, 10000UL);

  JsonObjectConst p = o["presets"];
  if (!p.isNull()) {
    readClamped(p, "free_drive", presetFreeDrive, 5, 100);
    readClamped(p, "drawing", presetDrawing, 5, 100);
    readClamped(p, "numbers", presetNumbers, 5, 100);
    readClamped(p, "colors", presetColors, 5, 100);
    readClamped(p, "colors_target", presetColorsTarget, 5, 100);
    readClamped(p, "letters", presetLetters, 5, 100);
  }
  readClamped(o, "repeat_s", repeatSeconds, 2, 60);
  readString(o, "words", words, 600);

  readClamped(o, "log_period_ms", logPeriodMs, 100UL, 2000UL);
  readClamped(o, "flush_period_s", flushPeriodS, 1UL, 60UL);
  readClamped(o, "max_file_kb", maxFileKB, 16UL, 2048UL);
  readClamped(o, "rep_threshold", repThreshold, 0.05f, 0.95f);

  readString(o, "robot_name", robotName, 32);
  if (o["pin"].is<const char*>()) {
    String newPin = o["pin"].as<const char*>();
    if (newPin.length() >= 4 && newPin.length() <= 8) pin = newPin;
  }

  // Wi-Fi: only takes effect after a reboot.
  bool wifiChanged = false;
  if (o["wifi_mode"].is<const char*>()) {
    const bool sta = strcmp(o["wifi_mode"].as<const char*>(), "sta") == 0;
    wifiChanged |= sta != wifiStation;
    wifiStation = sta;
  }
  if (o["ap_password"].is<const char*>()) {
    String pw = o["ap_password"].as<const char*>();
    if (pw.length() >= 8 && pw.length() <= 63 && pw != apPassword) {  // WPA2 limits
      apPassword  = pw;
      wifiChanged = true;
    }
  }
  if (o["sta_ssid"].is<const char*>()) {
    String s = o["sta_ssid"].as<const char*>();
    if (s.length() <= 32 && s != staSsid) {
      staSsid     = s;
      wifiChanged = true;
    }
  }
  if (o["sta_password"].is<const char*>()) {
    String s = o["sta_password"].as<const char*>();
    if (s.length() <= 63 && s != staPassword) {
      staPassword = s;
      wifiChanged = true;
    }
  }
  return wifiChanged;
}

float Settings::presetCap(const String& name, bool onTarget) const {
  int pct = -1;
  if (name == "free_drive") pct = presetFreeDrive;
  else if (name == "drawing") pct = presetDrawing;
  else if (name == "numbers") pct = presetNumbers;
  else if (name == "colors") pct = onTarget ? presetColorsTarget : presetColors;
  else if (name == "letters") pct = presetLetters;
  return pct < 0 ? -1.0f : pct / 100.0f;
}
