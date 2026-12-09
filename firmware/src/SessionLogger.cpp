#include "SessionLogger.h"

#include <LittleFS.h>
#include <sys/time.h>
#include <time.h>

#include "Settings.h"

SessionLogger logger;

namespace {
int  g_tzOffsetMin = 0;
bool g_clockSet    = false;

constexpr const char* CSV_HEADER =
    "Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der,"
    "Modo,Mango_raw,Mango_pos,Mango_norm,Mango_filtrado,Mango_grados,PWM_Izq,PWM_Der\n";

// Local time (UTC + app-provided offset) as a struct tm.
bool localNow(struct tm& out) {
  if (!g_clockSet) return false;
  time_t t = time(nullptr) + static_cast<time_t>(g_tzOffsetMin) * 60;
  gmtime_r(&t, &out);
  return true;
}

String sanitizeId(const String& in) {
  String out;
  for (size_t i = 0; i < in.length() && out.length() < 16; ++i) {
    const char c = in[i];
    if (isalnum(static_cast<unsigned char>(c)) || c == '-' || c == '_') out += c;
  }
  return out.isEmpty() ? String("anon") : out;
}
}  // namespace

// ----------------------------------------------------------------- clock ----
void SessionLogger::setClock(uint64_t epochMs, int tzOffsetMin) {
  if (epochMs < 1600000000000ULL) return;  // obviously wrong
  struct timeval tv;
  tv.tv_sec  = static_cast<time_t>(epochMs / 1000ULL);
  tv.tv_usec = static_cast<suseconds_t>((epochMs % 1000ULL) * 1000ULL);
  settimeofday(&tv, nullptr);
  g_tzOffsetMin = constrain(tzOffsetMin, -14 * 60, 14 * 60);
  g_clockSet    = true;
}

bool SessionLogger::clockValid() { return g_clockSet; }

// ------------------------------------------------------------ filesystem ----
bool SessionLogger::begin() {
  // formatOnFail=true: a blank/corrupt FS is formatted so sessions can still
  // be logged; the HTTP server then shows a hint to upload the web app.
  mounted_ = LittleFS.begin(true);
  if (mounted_ && !LittleFS.exists(SESSIONS_DIR)) LittleFS.mkdir(SESSIONS_DIR);
  return mounted_;
}

size_t SessionLogger::totalBytes() const { return mounted_ ? LittleFS.totalBytes() : 0; }
size_t SessionLogger::usedBytes() const { return mounted_ ? LittleFS.usedBytes() : 0; }

bool SessionLogger::enoughSpace() const {
  const size_t total = totalBytes();
  if (total == 0) return false;
  const float freeRatio = 1.0f - static_cast<float>(usedBytes()) / static_cast<float>(total);
  return freeRatio >= FS_MIN_FREE_RATIO;
}

bool SessionLogger::validName(const String& name) {
  if (name.isEmpty() || name.length() > 48) return false;
  for (size_t i = 0; i < name.length(); ++i) {
    const char c = name[i];
    if (!(isalnum(static_cast<unsigned char>(c)) || c == '-' || c == '_')) return false;
  }
  return true;
}

bool SessionLogger::remove(const String& base) {
  if (!mounted_ || !validName(base)) return false;
  if (active_ && base == baseName_) return false;  // never delete the live file
  const String csv  = String(SESSIONS_DIR) + "/" + base + ".csv";
  const String json = String(SESSIONS_DIR) + "/" + base + ".json";
  bool ok = false;
  if (LittleFS.exists(csv)) ok = LittleFS.remove(csv);
  if (LittleFS.exists(json)) ok = LittleFS.remove(json) || ok;
  return ok;
}

String SessionLogger::makeBaseName(const String& patientId) const {
  char date[16] = "sinfecha";
  struct tm tmNow;
  if (localNow(tmNow)) strftime(date, sizeof(date), "%Y%m%d", &tmNow);
  const String prefix = String(date) + "_" + sanitizeId(patientId) + "_";
  for (int n = 1; n < 1000; ++n) {
    const String base = prefix + n;
    if (!LittleFS.exists(String(SESSIONS_DIR) + "/" + base + ".csv")) return base;
  }
  return prefix + String(millis());
}

// --------------------------------------------------------------- session ----
SessionLogger::StartResult SessionLogger::start(const String& patientId, const String& preset,
                                                const String& notes, uint32_t nowMs,
                                                const LogSample& first) {
  if (active_) return StartResult::AlreadyActive;
  if (!mounted_) return StartResult::FsError;
  if (!enoughSpace()) return StartResult::LowSpace;

  baseName_  = makeBaseName(patientId);
  patientId_ = sanitizeId(patientId);
  preset_    = preset;
  notes_     = notes.substring(0, 200);

  struct tm tmNow;
  char iso[24] = "";
  if (localNow(tmNow)) strftime(iso, sizeof(iso), "%Y-%m-%dT%H:%M:%S", &tmNow);
  startedIso_ = iso;

  File f = LittleFS.open(String(SESSIONS_DIR) + "/" + baseName_ + ".csv", "w");
  if (!f) return StartResult::FsError;
  fileBytes_ = f.print(CSV_HEADER);
  f.close();

  active_  = true;
  logFull_ = false;
  len_     = 0;
  startMs_ = lastLogMs_ = lastFlushMs_ = nowMs;

  activeMs_ = 0;
  minPos_ = maxPos_ = first.handlePos;
  minDeg_ = maxDeg_ = first.handleAngleDeg;
  repState_ = lastExtreme_ = 0;
  halfCycles_ = excursions_ = safetyStops_ = 0;
  odoStart_ = odoNow_ = first.odometerCm;
  sumAbsRpm_ = 0;
  samples_   = 0;
  return StartResult::Ok;
}

void SessionLogger::tick(uint32_t nowMs, const LogSample& s) {
  if (!active_) return;

  if (nowMs - lastLogMs_ >= settings.logPeriodMs) {
    const uint32_t dt = nowMs - lastLogMs_;
    lastLogMs_ = nowMs;

    // ---- metrics --------------------------------------------------------
    if (s.handleNorm != 0.0f) activeMs_ += dt;  // outside the dead zone
    minPos_ = min(minPos_, s.handlePos);
    maxPos_ = max(maxPos_, s.handlePos);
    minDeg_ = min(minDeg_, s.handleAngleDeg);
    maxDeg_ = max(maxDeg_, s.handleAngleDeg);
    odoNow_ = s.odometerCm;
    sumAbsRpm_ += 0.5f * (fabsf(s.rpmL) + fabsf(s.rpmR));
    ++samples_;

    // Repetitions with hysteresis: enter a side beyond ±th, return to neutral
    // only below th/2. A full forward<->backward cycle = 2 side changes.
    const float th = settings.repThreshold;
    int zone = repState_;
    if (s.handlePos > th) zone = 1;
    else if (s.handlePos < -th) zone = -1;
    else if (fabsf(s.handlePos) < th * 0.5f) zone = 0;
    if (zone != repState_) {
      if (zone != 0) {
        if (repState_ == 0) ++excursions_;               // left neutral
        if (lastExtreme_ != 0 && zone != lastExtreme_) ++halfCycles_;
        lastExtreme_ = zone;
      }
      repState_ = zone;
    }

    // ---- CSV row --------------------------------------------------------
    if (!logFull_) {
      char row[200];
      const int n = snprintf(row, sizeof(row),
                             "%lu,%.2f,%.2f,%.3f,%.3f,%ld,%ld,%s,%d,%.3f,%.3f,%.3f,%.1f,%d,%d\n",
                             static_cast<unsigned long>(nowMs - startMs_), s.rpmL, s.rpmR, s.revL,
                             s.revR, static_cast<long>(s.countsL), static_cast<long>(s.countsR),
                             s.mode, s.handleRaw, s.handlePos, s.handleNorm, s.handleFiltered,
                             s.handleAngleDeg, s.pwmL, s.pwmR);
      if (n > 0 && static_cast<size_t>(n) < sizeof(row)) {
        if (len_ + static_cast<size_t>(n) >= LOG_BUFFER_BYTES) flush();
        memcpy(buffer_ + len_, row, static_cast<size_t>(n));
        len_ += static_cast<size_t>(n);
      }
    }
  }

  if (nowMs - lastFlushMs_ >= settings.flushPeriodS * 1000UL) flush();
}

void SessionLogger::flush() {
  lastFlushMs_ = millis();
  if (len_ == 0 || logFull_) {
    len_ = 0;
    return;
  }
  // Caps: per-file size and a little global headroom so the FS never fills.
  const size_t cap = settings.maxFileKB * 1024UL;
  const bool fsNearlyFull = usedBytes() + len_ > totalBytes() * 95 / 100;
  if (fileBytes_ + len_ > cap || fsNearlyFull) {
    logFull_ = true;
    len_     = 0;
    Serial.println(F("[log] file cap reached, logging paused for this session"));
    return;
  }
  File f = LittleFS.open(String(SESSIONS_DIR) + "/" + baseName_ + ".csv", "a");
  if (f) {
    fileBytes_ += f.write(reinterpret_cast<const uint8_t*>(buffer_), len_);
    f.close();
  }
  len_ = 0;
}

void SessionLogger::stop(uint32_t nowMs, JsonObject summary) {
  if (!active_) return;
  flush();
  active_ = false;

  fillSummary(nowMs, summary);

  File f = LittleFS.open(String(SESSIONS_DIR) + "/" + baseName_ + ".json", "w");
  if (f) {
    serializeJson(summary, f);
    f.close();
  }
}

// --------------------------------------------------------------- metrics ----
void SessionLogger::fillSummary(uint32_t nowMs, JsonObject o) const {
  const float durationS = (nowMs - startMs_) / 1000.0f;
  const float distance  = odoNow_ - odoStart_;
  o["file"]         = baseName_;
  o["patient_id"]   = patientId_;
  o["preset"]       = preset_;
  o["notes"]        = notes_;
  o["started"]      = startedIso_;
  o["duration_s"]   = roundf(durationS * 10) / 10;
  o["active_s"]     = roundf(activeMs_ / 100.0f) / 10;
  o["active_pct"]   = durationS > 0 ? roundf(activeMs_ / 10.0f / durationS) : 0;
  o["rom_min"]      = roundf(minPos_ * 1000) / 1000;
  o["rom_max"]      = roundf(maxPos_ * 1000) / 1000;
  o["rom_deg_min"]  = roundf(minDeg_ * 10) / 10;
  o["rom_deg_max"]  = roundf(maxDeg_ * 10) / 10;
  o["rom_deg"]      = roundf((maxDeg_ - minDeg_) * 10) / 10;
  o["repetitions"]  = halfCycles_ / 2;
  o["excursions"]   = excursions_;
  o["distance_cm"]  = roundf(distance * 10) / 10;
  o["avg_speed_cm_s"] = durationS > 0 ? roundf(distance / durationS * 10) / 10 : 0;
  o["avg_rpm"]      = samples_ ? roundf(sumAbsRpm_ / samples_ * 10) / 10 : 0;
  o["safety_stops"] = safetyStops_;
  o["samples"]      = samples_;
  o["log_truncated"] = logFull_;
}

void SessionLogger::liveMetrics(uint32_t nowMs, JsonObject o) const {
  o["file"]        = baseName_;
  o["patient_id"]  = patientId_;
  o["elapsed_s"]   = (nowMs - startMs_) / 1000;
  o["active_s"]    = activeMs_ / 1000;
  o["repetitions"] = halfCycles_ / 2;
  o["excursions"]  = excursions_;
  o["rom_deg"]     = roundf((maxDeg_ - minDeg_) * 10) / 10;
  o["distance_cm"] = roundf((odoNow_ - odoStart_) * 10) / 10;
  o["safety_stops"] = safetyStops_;
  o["log_full"]    = logFull_;
}
