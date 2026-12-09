#include "BleLink.h"

#include <NimBLEDevice.h>

#include "Comms.h"
#include "Config.h"

BleLink ble;

namespace {
NimBLEServer*         g_server = nullptr;
NimBLECharacteristic* g_tx     = nullptr;

// Shared between the NimBLE host task and the loop task (single words).
volatile uint16_t g_conn       = BLE_HS_CONN_HANDLE_NONE;
volatile uint16_t g_mtu        = 23;
volatile bool     g_subscribed = false;

// Incoming line reassembly: NimBLE host task only.
char   g_line[WS_MAX_MSG_BYTES];
size_t g_lineLen  = 0;
bool   g_overflow = false;

// Outgoing ring buffer: loop task only.
uint8_t g_txBuf[BLE_TX_BUFFER];
size_t  g_txHead = 0, g_txLen = 0;

void resetRx() {
  g_lineLen  = 0;
  g_overflow = false;
}

void subscriptionChanged(bool on) {
  if (on == g_subscribed) return;
  g_subscribed = on;
  Comms::enqueue(on ? Comms::EventKind::Connect : Comms::EventKind::Disconnect, BleLink::CLIENT_ID,
                 nullptr, 0);
}

void onBytes(const uint8_t* data, size_t len) {
  // STOP fast path (a split "estop" is still caught when the line completes).
  if (len >= 7 && memmem(data, len, "\"estop\"", 7) != nullptr) Comms::flagEstop();
  for (size_t i = 0; i < len; ++i) {
    const char c = static_cast<char>(data[i]);
    if (c == '\n') {
      if (g_overflow) {
        Comms::enqueue(Comms::EventKind::Message, BleLink::CLIENT_ID, nullptr, 0);  // too_large
      } else if (g_lineLen > 0) {
        if (memmem(g_line, g_lineLen, "\"estop\"", 7) != nullptr) Comms::flagEstop();
        Comms::enqueue(Comms::EventKind::Message, BleLink::CLIENT_ID,
                       reinterpret_cast<const uint8_t*>(g_line), g_lineLen);
      }
      resetRx();
    } else if (c == '\r') {
      continue;
    } else if (g_lineLen < sizeof(g_line) - 1) {
      g_line[g_lineLen++] = c;
    } else {
      g_overflow = true;
    }
  }
}

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* server, NimBLEConnInfo& info) override {
    if (g_conn != BLE_HS_CONN_HANDLE_NONE) {  // one BLE app at a time
      server->disconnect(info.getConnHandle());
      return;
    }
    g_conn = info.getConnHandle();
    g_mtu  = info.getMTU();
    resetRx();
    // Short connection interval (7.5-15 ms) for responsive control,
    // supervision timeout 2 s (the 1 s heartbeat still stops the motors first).
    server->updateConnParams(info.getConnHandle(), 6, 12, 0, 200);
    Serial.println(F("[ble] app connected"));
  }

  void onDisconnect(NimBLEServer*, NimBLEConnInfo& info, int reason) override {
    if (info.getConnHandle() != g_conn) return;
    g_conn = BLE_HS_CONN_HANDLE_NONE;
    g_mtu  = 23;
    subscriptionChanged(false);
    Serial.printf("[ble] app disconnected (reason %d)\n", reason);
    NimBLEDevice::startAdvertising();
  }

  void onMTUChange(uint16_t mtu, NimBLEConnInfo& info) override {
    if (info.getConnHandle() == g_conn) g_mtu = mtu;
  }
};

class RxCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo& info) override {
    if (info.getConnHandle() != g_conn) return;
    const NimBLEAttValue v = c->getValue();
    onBytes(v.data(), v.length());
  }
};

class TxCallbacks : public NimBLECharacteristicCallbacks {
  void onSubscribe(NimBLECharacteristic*, NimBLEConnInfo& info, uint16_t subValue) override {
    if (info.getConnHandle() != g_conn) return;
    subscriptionChanged(subValue != 0);
  }
};

ServerCallbacks g_serverCb;
RxCallbacks     g_rxCb;
TxCallbacks     g_txCb;
}  // namespace

void BleLink::begin(const String& name) {
  NimBLEDevice::init(name.c_str());
  NimBLEDevice::setMTU(247);

  g_server = NimBLEDevice::createServer();
  g_server->setCallbacks(&g_serverCb, false);

  NimBLEService* svc = g_server->createService(BLE_SERVICE_UUID);
  NimBLECharacteristic* rx =
      svc->createCharacteristic(BLE_RX_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR, 512);
  rx->setCallbacks(&g_rxCb);
  g_tx = svc->createCharacteristic(BLE_TX_UUID, NIMBLE_PROPERTY::NOTIFY);
  g_tx->setCallbacks(&g_txCb);

  // 128-bit UUID + name do not fit together in 31 bytes: name in the scan response.
  NimBLEAdvertisementData adv;
  adv.setFlags(BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP);
  adv.addServiceUUID(NimBLEUUID(BLE_SERVICE_UUID));
  NimBLEAdvertisementData scan;
  scan.setName(name.c_str());
  NimBLEAdvertising* a = NimBLEDevice::getAdvertising();
  a->setAdvertisementData(adv);
  a->setScanResponseData(scan);
  a->start();
  Serial.printf("[ble] advertising as \"%s\"\n", name.c_str());
}

bool BleLink::subscribed() const { return g_subscribed; }

void BleLink::reset() {
  g_txHead = 0;
  g_txLen  = 0;
}

bool BleLink::send(const String& json) {
  if (!g_subscribed) return false;
  const size_t n = json.length() + 1;
  if (n > BLE_TX_BUFFER - g_txLen) return false;  // drop whole messages only
  size_t tail = (g_txHead + g_txLen) % BLE_TX_BUFFER;
  for (size_t i = 0; i < n; ++i) {
    g_txBuf[tail] = i + 1 < n ? static_cast<uint8_t>(json[i]) : '\n';
    tail          = (tail + 1) % BLE_TX_BUFFER;
  }
  g_txLen += n;
  return true;
}

void BleLink::loop() {
  if (!g_subscribed || g_conn == BLE_HS_CONN_HANDLE_NONE || g_txLen == 0) return;
  const size_t chunkMax = g_mtu > 3 ? g_mtu - 3 : 20;
  uint8_t chunk[512];
  for (int k = 0; k < 6 && g_txLen > 0; ++k) {
    const size_t n = min(min(chunkMax, sizeof(chunk)), g_txLen);
    for (size_t i = 0; i < n; ++i) chunk[i] = g_txBuf[(g_txHead + i) % BLE_TX_BUFFER];
    if (!g_tx->notify(chunk, n, g_conn)) break;  // stack busy: retry next loop
    g_txHead = (g_txHead + n) % BLE_TX_BUFFER;
    g_txLen -= n;
  }
}
