#include "Comms.h"

#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <WiFi.h>
#include <esp_mac.h>
#include <esp_wifi.h>

#include "BleLink.h"
#include "Config.h"
#include "SessionLogger.h"
#include "Settings.h"

Comms comms;

namespace {
AsyncWebServer server(80);
AsyncWebSocket ws("/ws");

struct WsItem {
  Comms::EventKind kind;
  uint32_t         client;
  uint16_t         len;
  char             data[WS_MAX_MSG_BYTES];
};

QueueHandle_t     g_queue = nullptr;
SemaphoreHandle_t g_txLock = nullptr;  // guards g_item (AsyncTCP + NimBLE tasks)
WsItem            g_item;              // staging buffer for enqueue()
volatile bool     g_estop = false;
WsItem            g_rx;  // receive buffer used by poll() (loop task only)

// Shown when LittleFS holds no web app yet (firmware flashed, uploadfs not).
const char FALLBACK_HTML[] PROGMEM = R"HTML(<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SPIKE-Rehab Spark</title></head>
<body style="font-family:sans-serif;padding:2rem;max-width:40rem">
<h1>SPIKE-Rehab Spark</h1>
<p>El firmware funciona, pero la app no est&aacute; cargada en la memoria del robot.</p>
<p>Desde la carpeta <code>firmware/</code> ejecuta: <code>pio run -t uploadfs</code></p>
<hr><p lang="en">Firmware is running but the web app is missing. Run <code>pio run -t uploadfs</code>.</p>
</body></html>)HTML";

void onWsEvent(AsyncWebSocket*, AsyncWebSocketClient* client, AwsEventType type, void* arg,
               uint8_t* data, size_t len) {
  // Runs in the AsyncTCP task: copy and hand over to loop().
  switch (type) {
    case WS_EVT_CONNECT:
    case WS_EVT_DISCONNECT:
      Comms::enqueue(type == WS_EVT_CONNECT ? Comms::EventKind::Connect : Comms::EventKind::Disconnect,
                     client->id(), nullptr, 0);
      break;

    case WS_EVT_DATA: {
      const AwsFrameInfo* info = static_cast<const AwsFrameInfo*>(arg);
      // Only complete, single-frame text messages (all of ours are small).
      if (!info->final || info->index != 0 || info->len != len || info->opcode != WS_TEXT) break;
      if (len == 0 || len >= WS_MAX_MSG_BYTES) break;
      // STOP must never be lost, so it bypasses the queue.
      if (memmem(data, len, "\"estop\"", 7) != nullptr) Comms::flagEstop();
      Comms::enqueue(Comms::EventKind::Message, client->id(), data, len);
      break;
    }
    default:
      break;
  }
}

String sessionPath(const String& base, const char* ext) {
  return String(SESSIONS_DIR) + "/" + base + ext;
}

void sendJson(AsyncWebServerRequest* req, int code, const JsonDocument& doc) {
  AsyncResponseStream* resp = req->beginResponseStream("application/json");
  resp->setCode(code);
  resp->addHeader("Cache-Control", "no-store");
  serializeJson(doc, *resp);
  req->send(resp);
}

void sendError(AsyncWebServerRequest* req, int code, const char* error) {
  JsonDocument doc;
  doc["ok"]    = false;
  doc["error"] = error;
  sendJson(req, code, doc);
}
}  // namespace

// ------------------------------------------------------------------ setup ---
void Comms::begin(Handler handler) {
  handler_ = handler;
  g_queue  = xQueueCreate(8, sizeof(WsItem));
  g_txLock = xSemaphoreCreateMutex();

  uint8_t mac[6] = {0};
  esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP);
  char name[24];
  snprintf(name, sizeof(name), "SpikeRehab-%02X%02X", mac[4], mac[5]);
  ssid_ = name;

  WiFi.persistent(false);  // our own settings live in NVS; don't duplicate
  WiFi.setHostname(MDNS_HOST);
  if (settings.wifiStation && !settings.staSsid.isEmpty()) startStation();
  else startAP();

  ws.onEvent(onWsEvent);
  server.addHandler(&ws);
  setupRoutes();
  server.begin();

  // Bluetooth LE: same name as the Wi-Fi network, so the therapist sees one
  // robot name everywhere.
  ble.begin(ssid_);
}

void Comms::enqueue(EventKind kind, uint32_t clientId, const uint8_t* data, size_t len) {
  if (!g_queue || !g_txLock) return;
  if (len >= WS_MAX_MSG_BYTES) len = 0;  // oversized: becomes bad_json (nack)
  const bool important = kind != EventKind::Message;
  if (xSemaphoreTake(g_txLock, pdMS_TO_TICKS(important ? 50 : 10)) != pdTRUE) return;
  g_item.kind   = kind;
  g_item.client = clientId;
  g_item.len    = static_cast<uint16_t>(len);
  if (len) memcpy(g_item.data, data, len);
  g_item.data[len] = '\0';
  // Connection changes matter for safety: wait a little if the queue is full.
  // Messages are dropped instead (pings and drive commands are repeated).
  xQueueSend(g_queue, &g_item, important ? pdMS_TO_TICKS(50) : 0);
  xSemaphoreGive(g_txLock);
}

void Comms::flagEstop() { g_estop = true; }

void Comms::startAP() {
  WiFi.disconnect(true);
  WiFi.mode(WIFI_AP);
  const String& pw = settings.apPassword.length() >= 8 ? settings.apPassword
                                                        : String(AP_PASSWORD_DEFAULT);
  WiFi.softAPConfig(IPAddress(192, 168, 4, 1), IPAddress(192, 168, 4, 1),
                    IPAddress(255, 255, 255, 0));
  WiFi.softAP(ssid_.c_str(), pw.c_str(), 6, 0, 4);
  WiFi.setSleep(false);  // lowest latency for control frames
  staActive_  = false;
  staPending_ = false;
  Serial.printf("[wifi] SoftAP \"%s\" at %s\n", ssid_.c_str(), WiFi.softAPIP().toString().c_str());
  startMdns();
}

void Comms::startStation() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(settings.staSsid.c_str(), settings.staPassword.c_str());
  staActive_  = true;
  staPending_ = true;
  staStartMs_ = millis();
  Serial.printf("[wifi] joining \"%s\" (fallback to SoftAP in %lus)\n", settings.staSsid.c_str(),
                static_cast<unsigned long>(STA_CONNECT_TIMEOUT_MS / 1000));
}

void Comms::startMdns() {
  if (mdnsUp_) MDNS.end();
  mdnsUp_ = MDNS.begin(MDNS_HOST);
  if (mdnsUp_) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("[wifi] mDNS: http://%s.local\n", MDNS_HOST);
  }
}

// ----------------------------------------------------------------- routes ---
void Comms::setupRoutes() {
  // --- the app itself (gzipped files are served transparently) --------------
  server.serveStatic("/", LittleFS, "/www/").setDefaultFile("index.html").setCacheControl("no-cache");

  // --- robot info -------------------------------------------------------------
  server.on("/api/info", HTTP_GET, [this](AsyncWebServerRequest* req) {
    JsonDocument doc;
    doc["name"]        = settings.robotName;
    doc["version"]     = FIRMWARE_VERSION;
    doc["ssid"]        = staActive_ ? settings.staSsid : ssid_;
    doc["ip"]          = ip();
    doc["wifi_mode"]   = staActive_ ? "sta" : "ap";
    doc["fs_total"]    = logger.totalBytes();
    doc["fs_used"]     = logger.usedBytes();
    doc["fs_ok"]       = logger.enoughSpace();
    doc["clock_valid"] = SessionLogger::clockValid();
    doc["uptime_s"]    = millis() / 1000;
    doc["heap"]        = ESP.getFreeHeap();
    sendJson(req, 200, doc);
  });

  // --- session list (CSV + summary when available) --------------------------
  server.on("/api/sessions", HTTP_GET, [](AsyncWebServerRequest* req) {
    JsonDocument doc;
    fillSessionList(doc);
    sendJson(req, 200, doc);
  });

  // --- CSV download -----------------------------------------------------------
  server.on("/api/download", HTTP_GET, [](AsyncWebServerRequest* req) {
    if (!req->hasParam("f")) return sendError(req, 400, "missing_f");
    const String base = req->getParam("f")->value();
    if (!SessionLogger::validName(base)) return sendError(req, 400, "bad_name");
    const String path = sessionPath(base, ".csv");
    if (!LittleFS.exists(path)) return sendError(req, 404, "not_found");
    // download=true adds Content-Disposition: attachment
    req->send(LittleFS, path, "text/csv", req->hasParam("dl"));
  });

  server.on("/api/summary", HTTP_GET, [](AsyncWebServerRequest* req) {
    if (!req->hasParam("f")) return sendError(req, 400, "missing_f");
    const String base = req->getParam("f")->value();
    if (!SessionLogger::validName(base)) return sendError(req, 400, "bad_name");
    const String path = sessionPath(base, ".json");
    if (!LittleFS.exists(path)) return sendError(req, 404, "not_found");
    req->send(LittleFS, path, "application/json");
  });

  server.onNotFound([](AsyncWebServerRequest* req) {
    if (req->url().startsWith("/api/")) return sendError(req, 404, "not_found");
    if (!LittleFS.exists("/www/index.html") && !LittleFS.exists("/www/index.html.gz")) {
      return req->send(200, "text/html", FALLBACK_HTML);
    }
    req->redirect("/");
  });
}

void Comms::fillSessionList(JsonDocument& doc) {
  JsonArray list = doc["sessions"].to<JsonArray>();
  File dir = LittleFS.open(SESSIONS_DIR);
  int count = 0;
  if (dir && dir.isDirectory()) {
    for (File f = dir.openNextFile(); f && count < 200; f = dir.openNextFile()) {
      String name = f.name();
      const size_t size = f.size();
      f.close();
      if (!name.endsWith(".csv")) continue;
      const String base = name.substring(0, name.length() - 4);
      JsonObject e = list.add<JsonObject>();
      e["name"]   = base;
      e["size"]   = size;
      e["active"] = logger.active() && logger.baseName() == base;
      File js = LittleFS.open(sessionPath(base, ".json"), "r");
      if (js) {
        JsonDocument summary;
        if (deserializeJson(summary, js) == DeserializationError::Ok) e["summary"] = summary;
        js.close();
      }
      ++count;
    }
  }
  doc["fs_total"] = logger.totalBytes();
  doc["fs_used"]  = logger.usedBytes();
  doc["fs_ok"]    = logger.enoughSpace();
}

void Comms::sendSessionList(uint32_t clientId) {
  JsonDocument doc;
  doc["type"] = "sessions";
  fillSessionList(doc);
  sendTo(clientId, doc);
}

void Comms::sendFileChunk(uint32_t clientId, const String& base, const String& kind,
                          size_t offset) {
  JsonDocument doc;
  doc["type"]   = "file";
  doc["f"]      = base;
  doc["kind"]   = kind;
  doc["offset"] = offset;
  const bool csv = kind == "csv";
  if (!SessionLogger::validName(base) || (!csv && kind != "json")) {
    doc["error"] = "bad_name";
    return sendTo(clientId, doc);
  }
  File f = LittleFS.open(sessionPath(base, csv ? ".csv" : ".json"), "r");
  if (!f) {
    doc["error"] = "not_found";
    return sendTo(clientId, doc);
  }
  const size_t total = f.size();
  doc["total"] = total;
  char buf[FILE_CHUNK_BYTES + 1];
  size_t n = 0;
  if (offset < total && f.seek(offset)) n = f.read(reinterpret_cast<uint8_t*>(buf), FILE_CHUNK_BYTES);
  f.close();
  // Never split a UTF-8 character (notes may contain accents): end the chunk
  // before an incomplete multi-byte sequence; the next chunk starts there.
  if (n == FILE_CHUNK_BYTES) {
    size_t k = n;
    while (k > 0 && (static_cast<uint8_t>(buf[k - 1]) & 0xC0) == 0x80) --k;  // continuation bytes
    if (k > 0 && (static_cast<uint8_t>(buf[k - 1]) & 0x80)) {
      const uint8_t lead = static_cast<uint8_t>(buf[k - 1]);
      const size_t need = (lead & 0xE0) == 0xC0 ? 2 : (lead & 0xF0) == 0xE0 ? 3 : 4;
      if (n - (k - 1) < need) n = k - 1;
    }
  }
  buf[n]      = '\0';
  doc["data"] = static_cast<const char*>(buf);  // UTF-8 text
  sendTo(clientId, doc);
}

// ------------------------------------------------------------------- loop ---
void Comms::poll() {
  while (g_queue && xQueueReceive(g_queue, &g_rx, 0) == pdTRUE) {
    if (g_rx.kind != EventKind::Message) {
      if (BleLink::isBleId(g_rx.client)) ble.reset();  // fresh output for a new/closed app
      handler_(g_rx.kind, g_rx.client, nullptr);
      continue;
    }
    JsonDocument doc;
    const DeserializationError err = deserializeJson(doc, g_rx.data, g_rx.len);
    if (err || !doc["type"].is<const char*>()) {
      JsonDocument nack;
      nack["type"]  = "ack";
      nack["for"]   = "unknown";
      nack["ok"]    = false;
      nack["error"] = "bad_json";
      sendTo(g_rx.client, nack);
      continue;
    }
    handler_(EventKind::Message, g_rx.client, &doc);
  }
}

bool Comms::takeEstopFlag() {
  if (!g_estop) return false;
  g_estop = false;
  return true;
}

void Comms::loop(uint32_t nowMs) {
  // Station mode: fall back to SoftAP if the clinic Wi-Fi is not reachable.
  if (staPending_) {
    if (WiFi.status() == WL_CONNECTED) {
      staPending_ = false;
      Serial.printf("[wifi] connected, IP %s\n", WiFi.localIP().toString().c_str());
      startMdns();
    } else if (nowMs - staStartMs_ > STA_CONNECT_TIMEOUT_MS) {
      Serial.println(F("[wifi] station failed, falling back to SoftAP"));
      startAP();
    }
  }

  if (nowMs - lastCleanupMs_ > 1000) {
    lastCleanupMs_ = nowMs;
    ws.cleanupClients(4);  // AP allows 4 stations; keep resources bounded
  }
  ble.loop();
}

void Comms::sendTo(uint32_t clientId, const JsonDocument& doc) {
  String out;
  serializeJson(doc, out);
  if (BleLink::isBleId(clientId)) ble.send(out);
  else ws.text(clientId, out.c_str(), out.length());
}

void Comms::broadcast(const JsonDocument& doc) {
  if (clientCount() == 0) return;
  String out;
  serializeJson(doc, out);
  if (ws.count()) ws.textAll(out.c_str(), out.length());
  if (ble.subscribed()) ble.send(out);
}

size_t Comms::clientCount() const { return ws.count() + (ble.subscribed() ? 1 : 0); }

String Comms::ip() const {
  return staActive_ && !staPending_ ? WiFi.localIP().toString() : WiFi.softAPIP().toString();
}

int Comms::rssi() const {
  if (staActive_) return WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0;
  // SoftAP: report the weakest connected phone (the one most likely to drop).
  wifi_sta_list_t list;
  if (esp_wifi_ap_get_sta_list(&list) != ESP_OK || list.num == 0) return 0;
  int worst = 0;
  for (int i = 0; i < list.num; ++i) worst = min(worst, static_cast<int>(list.sta[i].rssi));
  return worst;
}
