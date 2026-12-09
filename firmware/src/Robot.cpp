#include "Robot.h"

#include "Config.h"
#include "EncoderReader.h"
#include "HandleInput.h"
#include "MotorController.h"
#include "Safety.h"
#include "SessionLogger.h"
#include "Settings.h"
#include "SpeedPID.h"

Robot robot;

namespace {
SpeedPID pid[2];
uint32_t g_rebootAtMs = 0;

inline bool is(const char* a, const char* b) { return a && b && strcmp(a, b) == 0; }
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

const char* sideName(Side s) { return s == Side::Left ? "left" : "right"; }

// Messages that change what the motors do: only the controlling client.
bool requiresControl(const char* type) {
  static const char* const kControl[] = {"mode", "drive", "speed", "motor_test", "enable",
                                         "calibrate", "preset", "session", "delete_session"};
  for (const char* t : kControl)
    if (strcmp(type, t) == 0) return true;
  return false;
}
}  // namespace

// ============================================================== lifecycle ===
void Robot::begin() {
  settings.load();
  motors.begin();     // outputs low before anything else: motors off at boot
  encoders.begin();
  handle.begin();
  if (!logger.begin()) Serial.println(F("[fs] LittleFS mount failed: logging disabled"));
  comms.begin(&Robot::onComms);

  const uint32_t now = millis();
  lastControlMs_ = lastSpeedMs_ = lastTelemetryMs_ = now;
  safety.reset(now);
  Serial.printf("[robot] ready. SSID %s  ->  http://%s  (http://%s.local)\n", comms.ssid().c_str(),
                comms.ip().c_str(), MDNS_HOST);
}

void Robot::loop() {
  // 1) STOP first, always, before anything else can move a motor.
  if (comms.takeEstopFlag()) estop();

  // 2) Commands from the apps.
  comms.poll();

  const uint32_t now = millis();

  // 3) Control loop (handle, mode mixing, ramp) at 50 Hz.
  if (now - lastControlMs_ >= CONTROL_PERIOD_MS) {
    const float dt = (now - lastControlMs_) / 1000.0f;
    lastControlMs_ = now;
    controlTick(now, dt);
  }

  // 4) Encoders / RPM / speed PI / stall at 10 Hz.
  if (now - lastSpeedMs_ >= SPEED_PERIOD_MS) {
    const float dt = (now - lastSpeedMs_) / 1000.0f;
    lastSpeedMs_ = now;
    speedTick(now, dt);
  }

  // 5) Heartbeat: no controller or no message for timeoutMs => stop.
  if (enabled_ && mode_ != Mode::Idle) {
    if (controller_ == 0) safetyStop("disconnect");
    else if (const char* r = safety.checkTimeout(now)) safetyStop(r);
  }

  // 6) Telemetry at 10 Hz.
  if (now - lastTelemetryMs_ >= TELEMETRY_PERIOD_MS) {
    lastTelemetryMs_ = now;
    sendTelemetry(now);
  }

  comms.loop(now);

  if (g_rebootAtMs && static_cast<int32_t>(now - g_rebootAtMs) >= 0) {
    motors.stopNow();
    ESP.restart();
  }
}

// ========================================================== periodic work ===
void Robot::mix(float throttle, float turn, float& left, float& right) {
  left  = throttle + turn;
  right = throttle - turn;
  // Keep the ratio between wheels when one side would exceed 100 %.
  const float m = max(1.0f, max(fabsf(left), fabsf(right)));
  left /= m;
  right /= m;
}

void Robot::controlTick(uint32_t now, float dt) {
  handle.update(now);

  // Finished handle-center calibration?
  HandleInput::CalState cs;
  int center = 0, spread = 0;
  if (handle.takeCalResult(cs, center, spread)) {
    const bool ok = cs == HandleInput::CalState::Done;
    if (ok) {
      settings.handleCenter = center;
      settings.save();
      sendSettings(0, true);
    }
    JsonDocument ev;
    ev["type"]   = "event";
    ev["name"]   = "calibration";
    ev["what"]   = "handle_center";
    ev["ok"]     = ok;
    ev["center"] = center;
    ev["spread"] = spread;
    if (!ok) ev["error"] = handle.fault() ? "handle_fault" : "handle_moved";
    comms.broadcast(ev);
  }

  if (enabled_ && mode_ == Mode::Handle && handle.fault()) safetyStop("handle_fault");

  if (!enabled_) {
    motors.stopNow();
  } else {
    float cap = settings.presetCap(preset_, onTarget_);
    if (cap < 0) cap = 1.0f;
    const float pwmCap = settings.pwmMax * cap;
    const bool  fresh  = now - lastDriveMs_ < DRIVE_CMD_STALE_MS;
    float l = 0, r = 0;

    switch (mode_) {
      case Mode::Idle:
        break;
      case Mode::Handle: {
        // The child controls speed with the handle. In assisted steering the
        // therapist's turn is scaled by the current speed, so the car only
        // turns while the child is actually driving it.
        const float t = handle.filtered();
        const float u = (settings.steering == Steering::Assisted && fresh)
                            ? driveTurn_ * settings.turnGain * fabsf(t)
                            : 0.0f;
        mix(t, u, l, r);
        l *= pwmCap;
        r *= pwmCap;
        break;
      }
      case Mode::Joystick:
        if (fresh) mix(driveThrottle_, driveTurn_, l, r);
        l *= pwmCap;
        r *= pwmCap;
        break;
      case Mode::Speed:
        l = motors.target(Side::Left);   // set by the PI loop in speedTick()
        r = motors.target(Side::Right);
        break;
      case Mode::Test:
        l = static_cast<float>(testPwm_[0]);
        r = static_cast<float>(testPwm_[1]);
        break;
    }
    // Dead-band compensation only for proportional (open-loop) driving.
    motors.setDeadbandCompensation(mode_ == Mode::Handle || mode_ == Mode::Joystick);
    motors.setTarget(l, r);
    motors.update(dt);
  }

  LogSample s;
  fillSample(s);
  logger.tick(now, s);
}

void Robot::speedTick(uint32_t now, float dt) {
  encoders.sample(now);

  if (enabled_ && mode_ == Mode::Speed) {
    float l = pid[0].update(targetRpm_[0], encoders.rpm(Side::Left), dt);
    float r = pid[1].update(targetRpm_[1], encoders.rpm(Side::Right), dt);

    // Straight-line correction: equal targets => equalize travelled counts.
    if (syncStraight_ && targetRpm_[0] != 0.0f) {
      const float dl = static_cast<float>(encoders.counts(Side::Left) - syncBase_[0]);
      const float dr = static_cast<float>(encoders.counts(Side::Right) - syncBase_[1]);
      const float lim  = 0.3f * settings.pwmMax;
      const float corr = clampf(settings.straightGain * (dl - dr), -lim, lim);
      l -= corr;
      r += corr;
    }
    motors.setTarget(l, r);
  }

  if (enabled_ && mode_ != Mode::Idle) {
    Side side = Side::Left;
    if (const char* reason = safety.checkStall(now, side)) safetyStop(reason, sideName(side));
  }
}

void Robot::fillSample(LogSample& s) const {
  s.mode           = modeName(mode_);
  s.handleRaw      = handle.raw();
  s.handlePos      = handle.position();
  s.handleNorm     = handle.norm();
  s.handleFiltered = handle.filtered();
  s.handleAngleDeg = handle.angleDeg();
  s.pwmL    = motors.output(Side::Left);
  s.pwmR    = motors.output(Side::Right);
  s.rpmL    = encoders.rpm(Side::Left);
  s.rpmR    = encoders.rpm(Side::Right);
  s.revL    = encoders.revolutions(Side::Left);
  s.revR    = encoders.revolutions(Side::Right);
  s.countsL = encoders.counts(Side::Left);
  s.countsR = encoders.counts(Side::Right);
  s.odometerCm = encoders.odometerCm();
}

void Robot::sendTelemetry(uint32_t now) {
  if (comms.clientCount() == 0) return;
  JsonDocument t;
  t["type"]    = "telemetry";
  t["t"]       = now;
  t["mode"]    = modeName(mode_);
  t["enabled"] = enabled_;
  t["preset"]  = preset_;
  t["on_target"] = onTarget_;
  const float cap = settings.presetCap(preset_, onTarget_);
  t["cap"] = cap < 0 ? 1.0f : cap;

  JsonObject h = t["handle"].to<JsonObject>();
  h["raw"]      = handle.raw();
  h["norm"]     = roundf(handle.norm() * 1000) / 1000;
  h["filtered"] = roundf(handle.filtered() * 1000) / 1000;
  h["pos"]      = roundf(handle.position() * 1000) / 1000;
  h["deg"]      = roundf(handle.angleDeg() * 10) / 10;
  h["fault"]    = handle.fault();

  for (int i = 0; i < 2; ++i) {
    const Side s = static_cast<Side>(i);
    JsonObject w = t[i == 0 ? "left" : "right"].to<JsonObject>();
    w["pwm"]    = motors.output(s);
    w["rpm"]    = roundf(encoders.rpm(s) * 10) / 10;
    w["rev"]    = roundf(encoders.revolutions(s) * 100) / 100;
    w["counts"] = encoders.counts(s);
    if (mode_ == Mode::Speed) w["target_rpm"] = targetRpm_[i];
  }
  t["distance_cm"] = roundf(encoders.distanceCm() * 10) / 10;
  t["odometer_cm"] = roundf(encoders.odometerCm() * 10) / 10;
  t["session_active"] = logger.active();
  if (logger.active()) logger.liveMetrics(now, t["session"].to<JsonObject>());
  t["rssi"] = comms.rssi();
  if (safety_) t["safety"] = safety_;
  else t["safety"] = nullptr;
  t["controller"] = controller_;
  t["clients"]    = comms.clientCount();
  t["battery"]    = nullptr;  // reserved: voltage divider not fitted yet

  if (handle.calState() == HandleInput::CalState::Running) {
    JsonObject c = t["cal"].to<JsonObject>();
    c["what"]     = "handle_center";
    c["progress"] = roundf(handle.calProgress(now) * 100) / 100;
  } else if (cprActive_) {
    JsonObject c = t["cal"].to<JsonObject>();
    c["what"]  = "counts_per_rev";
    c["left"]  = encoders.counts(Side::Left) - cprBase_[0];
    c["right"] = encoders.counts(Side::Right) - cprBase_[1];
  }
  comms.broadcast(t);
}

// ================================================================= actions ===
void Robot::safetyStop(const char* reason, const char* detail) {
  motors.stopNow();
  const bool wasActive = enabled_;
  enabled_ = false;
  safety_  = reason;
  driveThrottle_ = driveTurn_ = 0;
  targetRpm_[0] = targetRpm_[1] = 0;
  testPwm_[0] = testPwm_[1] = 0;
  pid[0].reset();
  pid[1].reset();
  if (is(reason, "estop")) mode_ = Mode::Idle;  // STOP => IDLE until re-enabled
  if (wasActive) logger.noteSafetyStop();

  Serial.printf("[safety] STOP: %s%s%s\n", reason, detail ? " " : "", detail ? detail : "");
  JsonDocument ev;
  ev["type"]   = "event";
  ev["name"]   = "safety_stop";
  ev["reason"] = reason;
  if (detail) ev["detail"] = detail;
  comms.broadcast(ev);
}

void Robot::estop() {
  // Idempotent: a STOP that is already in effect is not reported twice.
  if (!enabled_ && mode_ == Mode::Idle && is(safety_, "estop")) return;
  safetyStop("estop");
}

void Robot::enable() {
  const uint32_t now = millis();
  enabled_ = true;
  safety_  = nullptr;
  safety.reset(now);
  handle.resetFilter();
  pid[0].reset();
  pid[1].reset();
  lastDriveMs_ = 0;
  driveThrottle_ = driveTurn_ = 0;
  syncBase_[0] = encoders.counts(Side::Left);
  syncBase_[1] = encoders.counts(Side::Right);
}

void Robot::setMode(Mode m) {
  if (m == mode_) return;
  mode_ = m;
  // Every mode change starts from rest; the ramp brings the car up smoothly.
  driveThrottle_ = driveTurn_ = 0;
  targetRpm_[0] = targetRpm_[1] = 0;
  testPwm_[0] = testPwm_[1] = 0;
  pid[0].reset();
  pid[1].reset();
  handle.resetFilter();
  motors.setTarget(0, 0);
  if (m == Mode::Idle) motors.stopNow();
}

void Robot::takeControl(uint32_t id) {
  if (controller_ == id) return;
  // Handing over control always disables the motors: the new controller must
  // press Start deliberately.
  if (enabled_) {
    motors.stopNow();
    enabled_ = false;
  }
  controller_ = id;
  JsonDocument ev;
  ev["type"]       = "event";
  ev["name"]       = "control";
  ev["controller"] = controller_;
  comms.broadcast(ev);
}

// ================================================================== events ===
void Robot::onComms(Comms::EventKind kind, uint32_t clientId, JsonDocument* doc) {
  switch (kind) {
    case Comms::EventKind::Connect:    robot.onConnect(clientId); break;
    case Comms::EventKind::Disconnect: robot.onDisconnect(clientId); break;
    case Comms::EventKind::Message:
      if (doc) robot.onMessage(clientId, *doc);
      break;
  }
}

Robot::Client* Robot::findClient(uint32_t id) {
  for (Client& c : clients_)
    if (c.id == id) return &c;
  return nullptr;
}

void Robot::onConnect(uint32_t id) {
  if (Client* slot = findClient(0)) {
    slot->id     = id;
    slot->authed = false;
  }
  // First device to connect gets control automatically; others view only.
  if (controller_ == 0) takeControl(id);
  sendHello(id);
  sendSettings(id, false);
}

void Robot::onDisconnect(uint32_t id) {
  if (Client* c = findClient(id)) *c = Client{};
  if (id == controller_) {
    controller_ = 0;
    if (enabled_) safetyStop("disconnect");
    JsonDocument ev;
    ev["type"]       = "event";
    ev["name"]       = "control";
    ev["controller"] = 0;
    comms.broadcast(ev);
  }
}

void Robot::onMessage(uint32_t id, JsonDocument& msg) {
  const char* type = msg["type"] | "";
  const uint32_t now = millis();
  const bool isController = id == controller_;

  // ---- always allowed ----------------------------------------------------------
  if (is(type, "estop")) {
    estop();  // usually already done via the fast-path flag; idempotent
    return ack(id, type, true);
  }
  if (is(type, "ping")) {
    if (isController) safety.feed(now);
    return;
  }
  if (is(type, "time")) {
    SessionLogger::setClock(msg["epoch_ms"] | 0ULL, msg["tz_offset_min"] | 0);
    return;
  }
  if (is(type, "get_settings")) return sendSettings(id, false);
  // Session files without HTTP (Bluetooth clients; also works over Wi-Fi).
  if (is(type, "list_sessions")) return comms.sendSessionList(id);
  if (is(type, "read_file")) {
    return comms.sendFileChunk(id, String(msg["f"] | ""), String(msg["kind"] | "csv"),
                               msg["offset"] | 0U);
  }
  if (is(type, "take_control")) {
    takeControl(id);
    return ack(id, type, true);
  }
  if (is(type, "release_control")) {
    if (isController) {
      if (enabled_) safetyStop("disconnect");
      takeControl(0);
    }
    return ack(id, type, true);
  }
  if (is(type, "auth")) {
    Client* c = findClient(id);
    const bool ok = c && settings.pin == String(msg["pin"] | "");
    if (c) c->authed = ok;
    return ack(id, type, ok, ok ? nullptr : "bad_pin");
  }

  // ---- settings (PIN required) -------------------------------------------------
  if (is(type, "set_settings") || is(type, "factory_reset") || is(type, "reboot")) {
    Client* c = findClient(id);
    if (!c || !c->authed) return ack(id, type, false, "pin_required");
    if (is(type, "set_settings")) {
      JsonObjectConst s = msg["settings"];
      if (s.isNull()) return ack(id, type, false, "missing_settings");
      const bool wifiChanged = settings.applyJson(s);
      const bool saved = settings.save();
      sendSettings(0, true);
      JsonDocument a;
      a["type"] = "ack";
      a["for"]  = type;
      a["ok"]   = saved;
      if (!saved) a["error"] = "nvs_write_failed";
      a["reboot_required"] = wifiChanged;
      return comms.sendTo(id, a);
    }
    if (is(type, "factory_reset")) Settings::factoryReset();
    motors.stopNow();
    enabled_ = false;
    g_rebootAtMs = now + 500;  // give the ack time to leave
    return ack(id, type, true);
  }

  // ---- control commands (controller only) -------------------------------------
  if (requiresControl(type) && !isController) return ack(id, type, false, "not_controller");
  if (isController) safety.feed(now);  // any command counts as a heartbeat

  if (is(type, "mode")) {
    Mode m;
    if (!parseMode(msg["value"] | "", m)) return ack(id, type, false, "bad_mode");
    setMode(m);
    return ack(id, type, true);
  }

  if (is(type, "enable")) {
    if (mode_ == Mode::Handle && handle.fault()) return ack(id, type, false, "handle_fault");
    if (mode_ == Mode::Handle && !handle.insideDeadZone())
      return ack(id, type, false, "handle_not_centered");
    if (handle.calState() == HandleInput::CalState::Running || cprActive_)
      return ack(id, type, false, "calibrating");
    enable();
    return ack(id, type, true);
  }

  if (is(type, "drive")) {
    driveThrottle_ = clampf(msg["throttle"] | 0.0f, -1.0f, 1.0f);
    driveTurn_     = clampf(msg["turn"] | 0.0f, -1.0f, 1.0f);
    lastDriveMs_   = now;
    return;  // high-rate message: no ack
  }

  if (is(type, "speed")) {
    const float lim = settings.rpmMax;
    const float l = clampf(msg["left_rpm"] | 0.0f, -lim, lim);
    const float r = clampf(msg["right_rpm"] | 0.0f, -lim, lim);
    const bool sync = msg["sync"] | (l == r);
    if (sync != syncStraight_ || l != targetRpm_[0] || r != targetRpm_[1]) {
      syncBase_[0] = encoders.counts(Side::Left);
      syncBase_[1] = encoders.counts(Side::Right);
    }
    targetRpm_[0] = l;
    targetRpm_[1] = sync ? l : r;
    syncStraight_ = sync;
    return ack(id, type, true);
  }

  if (is(type, "motor_test")) {
    if (mode_ != Mode::Test) return ack(id, type, false, "wrong_mode");
    const char* side = msg["side"] | "";
    const int pwm = constrain(msg["pwm"] | 0, -PWM_ABSOLUTE_MAX, PWM_ABSOLUTE_MAX);
    if (is(side, "left")) testPwm_[0] = pwm;
    else if (is(side, "right")) testPwm_[1] = pwm;
    else if (is(side, "both")) testPwm_[0] = testPwm_[1] = pwm;
    else return ack(id, type, false, "bad_side");
    return ack(id, type, true);
  }

  if (is(type, "preset")) {
    const String name = msg["name"] | "";
    if (settings.presetCap(name, false) < 0) return ack(id, type, false, "bad_preset");
    preset_   = name;
    onTarget_ = is(msg["phase"] | "", "target");
    logger.setPreset(preset_);
    return ack(id, type, true);
  }

  if (is(type, "calibrate")) {
    const char* what   = msg["what"] | "";
    const char* action = msg["action"] | "start";
    if (is(what, "handle_center")) {
      if (enabled_) {
        motors.stopNow();
        enabled_ = false;
      }
      handle.startCenterCalibration(now);
      return ack(id, type, true);
    }
    if (is(what, "counts_per_rev")) {
      if (is(action, "start")) {
        if (enabled_) {
          motors.stopNow();
          enabled_ = false;
        }
        cprBase_[0] = encoders.counts(Side::Left);
        cprBase_[1] = encoders.counts(Side::Right);
        cprActive_  = true;
        return ack(id, type, true);
      }
      if (is(action, "cancel")) {
        cprActive_ = false;
        return ack(id, type, true);
      }
      if (is(action, "finish")) {
        if (!cprActive_) return ack(id, type, false, "not_started");
        cprActive_ = false;
        const float turns = msg["turns"] | 10.0f;
        if (turns <= 0) return ack(id, type, false, "bad_turns");
        const float dl = fabsf(static_cast<float>(encoders.counts(Side::Left) - cprBase_[0]));
        const float dr = fabsf(static_cast<float>(encoders.counts(Side::Right) - cprBase_[1]));
        JsonDocument a;
        a["type"]      = "ack";
        a["for"]       = type;
        a["what"]      = what;
        a["left_cpr"]  = roundf(dl / turns * 10) / 10;
        a["right_cpr"] = roundf(dr / turns * 10) / 10;
        // Usually only one wheel is spun by hand: use the one that moved.
        const float best = max(dl, dr) / turns;
        a["ok"]  = best > 0;
        a["cpr"] = roundf(best * 10) / 10;
        if (best <= 0) a["error"] = "no_counts";
        return comms.sendTo(id, a);
      }
      return ack(id, type, false, "bad_action");
    }
    return ack(id, type, false, "bad_what");
  }

  if (is(type, "session")) {
    const char* action = msg["action"] | "";
    if (is(action, "start")) {
      if (msg["preset"].is<const char*>()) {
        const String p = msg["preset"].as<const char*>();
        if (settings.presetCap(p, false) >= 0) preset_ = p;
      }
      LogSample s;
      fillSample(s);
      const auto r = logger.start(msg["patient_id"] | "anon", preset_, msg["notes"] | "", now, s);
      if (r != SessionLogger::StartResult::Ok) {
        return ack(id, type, false,
                   r == SessionLogger::StartResult::LowSpace        ? "low_space"
                   : r == SessionLogger::StartResult::AlreadyActive ? "already_active"
                                                                    : "fs_error");
      }
      JsonDocument ev;
      ev["type"] = "event";
      ev["name"] = "session_started";
      ev["file"] = logger.baseName();
      comms.broadcast(ev);
      return ack(id, type, true);
    }
    if (is(action, "stop")) {
      if (!logger.active()) return ack(id, type, false, "not_active");
      JsonDocument ev;
      ev["type"] = "event";
      ev["name"] = "session_summary";
      logger.stop(now, ev["summary"].to<JsonObject>());
      comms.broadcast(ev);
      return ack(id, type, true);
    }
    return ack(id, type, false, "bad_action");
  }

  if (is(type, "delete_session")) {
    const bool ok = logger.remove(msg["name"] | "");
    return ack(id, type, ok, ok ? nullptr : "delete_failed");
  }

  ack(id, type, false, "unknown_type");
}

// ================================================================ outgoing ===
void Robot::ack(uint32_t id, const char* forType, bool ok, const char* error) {
  JsonDocument a;
  a["type"] = "ack";
  a["for"]  = forType;
  a["ok"]   = ok;
  if (error) a["error"] = error;
  comms.sendTo(id, a);
}

void Robot::sendSettings(uint32_t id, bool toAll) {
  JsonDocument doc;
  doc["type"] = "settings";
  settings.toJson(doc["settings"].to<JsonObject>(), false);
  if (toAll) comms.broadcast(doc);
  else comms.sendTo(id, doc);
}

void Robot::sendHello(uint32_t id) {
  JsonDocument doc;
  doc["type"]       = "hello";
  doc["client_id"]  = id;
  doc["controller"] = controller_;
  doc["version"]    = FIRMWARE_VERSION;
  doc["robot_name"] = settings.robotName;
  doc["ssid"]       = comms.ssid();
  doc["wifi_mode"]  = comms.stationMode() ? "sta" : "ap";
  JsonObject hw = doc["hardware"].to<JsonObject>();  // future add-ons
  hw["buzzer"]        = Pins::BUZZER >= 0;
  hw["battery"]       = Pins::BATTERY_ADC >= 0;
  hw["color_sensor"]  = false;
  comms.sendTo(id, doc);
}

// ================================================================= helpers ===
const char* Robot::modeName(Mode m) {
  switch (m) {
    case Mode::Handle:   return "handle";
    case Mode::Joystick: return "joystick";
    case Mode::Speed:    return "speed";
    case Mode::Test:     return "test";
    case Mode::Idle:     break;
  }
  return "idle";
}

bool Robot::parseMode(const char* s, Mode& out) {
  if (is(s, "idle")) out = Mode::Idle;
  else if (is(s, "handle")) out = Mode::Handle;
  else if (is(s, "joystick")) out = Mode::Joystick;
  else if (is(s, "speed")) out = Mode::Speed;
  else if (is(s, "test")) out = Mode::Test;
  else return false;
  return true;
}
