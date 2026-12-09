// ============================================================================
//  BleLink: Bluetooth LE transport for the JSON protocol (NimBLE).
//
//  One GATT service with two characteristics:
//    RX (write / write without response): app -> robot
//    TX (notify):                         robot -> app
//  Messages are UTF-8 JSON terminated by '\n' in both directions, split into
//  as many writes / notifications as needed.
//
//  One BLE app at a time. It becomes a normal protocol client (same rules as
//  a WebSocket client: control, heartbeat, PIN) once it subscribes to TX.
//  Received lines are pushed into the same queue as WebSocket messages, so
//  all robot state is still touched only from the loop task. STOP is also
//  flagged directly from the BLE task (fast path), like for WebSocket.
// ============================================================================
#pragma once

#include <Arduino.h>

class BleLink {
 public:
  /// Client ids used for BLE never collide with WebSocket ids (small counter).
  static constexpr uint32_t CLIENT_ID = 0x40000001u;
  static bool isBleId(uint32_t id) { return id == CLIENT_ID; }

  void begin(const String& name);
  /// Send pending notifications (loop task).
  void loop();
  /// Queue one message (a '\n' is appended). Dropped whole if it does not fit.
  bool send(const String& json);
  bool subscribed() const;
  /// Drop pending output (new / closed BLE client; loop task).
  void reset();
};

extern BleLink ble;
