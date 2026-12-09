// ============================================================================
//  SessionLogger — CSV logging to LittleFS, only while a session is active,
//  plus the clinical metrics shown at the end of each session.
//
//  Flash wear: rows are buffered in RAM and appended every flushPeriodS
//  seconds (or when the buffer fills). Each file is capped at maxFileKB and
//  no session starts when less than 10 % of the filesystem is free.
//
//  Files:  /sessions/<yyyymmdd>_<patientId>_<n>.csv   (data, every 200 ms)
//          /sessions/<yyyymmdd>_<patientId>_<n>.json  (summary, at stop)
//
//  CSV columns: the 7 original v2 columns first (so old spreadsheets keep
//  working), then the new ones.
// ============================================================================
#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#include "Config.h"

struct LogSample {
  const char* mode;
  int   handleRaw;
  float handlePos;       // -1..1, no dead zone
  float handleNorm;      // -1..1, dead zone applied
  float handleFiltered;  // smoothed
  float handleAngleDeg;
  int   pwmL, pwmR;
  float rpmL, rpmR;
  float revL, revR;
  int32_t countsL, countsR;
  float odometerCm;
};

class SessionLogger {
 public:
  enum class StartResult : uint8_t { Ok, AlreadyActive, LowSpace, FsError };

  bool begin();  // mount LittleFS

  StartResult start(const String& patientId, const String& preset, const String& notes,
                    uint32_t nowMs, const LogSample& first);
  /// Stops, flushes, writes the summary JSON and fills `summary`.
  void stop(uint32_t nowMs, JsonObject summary);
  /// Call every loop iteration; samples at settings.logPeriodMs.
  void tick(uint32_t nowMs, const LogSample& s);

  void noteSafetyStop() { if (active_) ++safetyStops_; }
  void setPreset(const String& preset) { if (active_) preset_ = preset; }

  bool active() const { return active_; }
  bool logFull() const { return logFull_; }
  const String& baseName() const { return baseName_; }

  /// Live metrics for telemetry while the session runs.
  void liveMetrics(uint32_t nowMs, JsonObject out) const;

  // --- filesystem helpers (used by the HTTP API) -----------------------------
  size_t totalBytes() const;
  size_t usedBytes() const;
  bool   enoughSpace() const;
  /// Returns false if the name is not a valid session file name.
  static bool validName(const String& name);
  bool   remove(const String& baseName);

  /// Wall clock provided by the app (the ESP32 has no RTC).
  static void setClock(uint64_t epochMs, int tzOffsetMin);
  static bool clockValid();

 private:
  void   flush();
  void   fillSummary(uint32_t nowMs, JsonObject out) const;
  String makeBaseName(const String& patientId) const;

  bool   mounted_ = false;
  bool   active_  = false;
  bool   logFull_ = false;
  String baseName_;     // without extension, e.g. 20261208_P-001_1
  String patientId_, preset_, notes_, startedIso_;

  char   buffer_[LOG_BUFFER_BYTES];  // RAM buffer (logger is a global => BSS)
  size_t len_    = 0;
  size_t fileBytes_ = 0;

  uint32_t startMs_ = 0, lastLogMs_ = 0, lastFlushMs_ = 0;

  // metrics
  uint32_t activeMs_ = 0;
  float    minPos_ = 0, maxPos_ = 0, minDeg_ = 0, maxDeg_ = 0;
  int      repState_ = 0;      // -1, 0, +1 with hysteresis
  int      lastExtreme_ = 0;
  uint32_t halfCycles_ = 0;
  uint32_t excursions_ = 0;
  uint32_t safetyStops_ = 0;
  float    odoStart_ = 0, odoNow_ = 0;
  float    sumAbsRpm_ = 0;
  uint32_t samples_ = 0;
};

extern SessionLogger logger;
