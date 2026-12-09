// ============================================================================
//  Comms — Wi-Fi (SoftAP / station with fallback), mDNS, HTTP server that
//  serves the app from LittleFS, a small JSON/REST API, the /ws WebSocket and
//  the Bluetooth LE link (BleLink). Both transports carry the same JSON
//  protocol; client ids tell them apart.
//
//  Threading: ESPAsyncWebServer callbacks run in the AsyncTCP task. Incoming
//  WebSocket events are copied into a FreeRTOS queue and handled in loop()
//  (Comms::poll), so all robot state is touched from a single task. The one
//  exception is STOP: an "estop" frame also raises an atomic flag directly,
//  so it is honoured even if the queue were ever full.
// ============================================================================
#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

class Comms {
 public:
  enum class EventKind : uint8_t { Connect, Disconnect, Message };
  using Handler = void (*)(EventKind kind, uint32_t clientId, JsonDocument* doc);

  void begin(Handler handler);
  /// Drain queued WebSocket events (call every loop iteration).
  void poll();
  /// Wi-Fi state machine + housekeeping (call every loop iteration).
  void loop(uint32_t nowMs);

  /// True once per STOP frame received (checked first thing in loop()).
  bool takeEstopFlag();

  /// Hand an event to loop() from any task (AsyncTCP, NimBLE host).
  /// Connection changes wait briefly if the queue is full; messages do not.
  static void enqueue(EventKind kind, uint32_t clientId, const uint8_t* data, size_t len);
  /// STOP fast path, callable from any task.
  static void flagEstop();

  /// Session list (same JSON as GET /api/sessions) as a message, for
  /// clients without HTTP access (Bluetooth).
  void sendSessionList(uint32_t clientId);
  /// One chunk of a session file: kind "csv" or "json", from byte offset.
  void sendFileChunk(uint32_t clientId, const String& base, const String& kind, size_t offset);

  void sendTo(uint32_t clientId, const JsonDocument& doc);
  void broadcast(const JsonDocument& doc);
  size_t clientCount() const;

  int     rssi() const;
  String  ssid() const { return ssid_; }
  String  ip() const;
  bool    stationMode() const { return staActive_; }

 private:
  void startAP();
  void startStation();
  void startMdns();
  void setupRoutes();
  static void fillSessionList(JsonDocument& doc);

  Handler  handler_ = nullptr;
  String   ssid_;
  bool     staActive_  = false;   // currently running as station
  bool     staPending_ = false;   // waiting for STA connection
  bool     mdnsUp_     = false;
  uint32_t staStartMs_ = 0;
  uint32_t lastCleanupMs_ = 0;
};

extern Comms comms;
