// Connection to the robot. Two transports, one interface:
//   'ws'  — Wi-Fi: WebSocket ws://<robot>/ws + small HTTP API (/api/*).
//           Used when the app is opened from the robot (http://192.168.4.1).
//   'ble' — Bluetooth LE (Web Bluetooth, Nordic UART service). Used when the
//           app is opened over https (installed PWA / hosted copy): a secure
//           page cannot open ws:// to the robot, but it can use Bluetooth.
//           Session files come over the same link (list_sessions / read_file).
//
// Safety: while this device has control, a ping is sent every 200 ms. The
// robot stops the motors if it hears nothing for 1 s (app closed, phone
// asleep, Wi-Fi or Bluetooth lost...).

const HEARTBEAT_MS = 200;
const DEAD_LINK_MS = 3000;   // no message at all for this long => reconnect

export const BLE_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const BLE_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';   // app -> robot
const BLE_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';   // robot -> app

/** Can this page use Web Bluetooth at all? */
export const bleAvailable = () => !!(navigator.bluetooth && window.isSecureContext);
/** Can this page open ws:// to the robot? (not from an https page: mixed content) */
export const wsAvailable = () => location.protocol !== 'https:';

export class Connection {
  constructor({ host = null } = {}) {
    this.host = host || (location.protocol === 'http:' ? location.host : '') || '192.168.4.1';
    // Default transport: whatever this page can reach.
    const saved = localStorage.getItem('transport');
    this.transport = !wsAvailable() ? 'ble'
      : saved === 'ble' && bleAvailable() ? 'ble' : 'ws';
    this.device = null;                  // chosen Bluetooth device
    this.status = 'connecting';          // idle | connecting | open | closed
    this.clientId = 0;
    this.controllerId = 0;
    this.hello = null;
    this.settings = null;
    this.telemetry = null;
    this.authedPin = null;               // remembered for automatic re-auth
    this.listeners = new Map();
    this.pending = [];                   // [{type, resolve, timer}]
    this.ws = null;
    this.retryMs = 500;
    this.retryTimer = null;
    this.lastMsgAt = 0;
    setInterval(() => this.heartbeat(), HEARTBEAT_MS);
  }

  get isOpen() { return this.status === 'open'; }
  get isController() { return this.isOpen && this.clientId !== 0 && this.controllerId === this.clientId; }
  get deviceName() { return this.device?.name || ''; }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  emit(type, data) { this.listeners.get(type)?.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); }

  /** Open the current transport (reconnects automatically afterwards). */
  connect() {
    clearTimeout(this.retryTimer);
    if (this.transport === 'ble' && !this.device) {
      this.tryKnownBleDevice();
      this.setStatus('idle');            // waiting for the user to pick a robot
      return;
    }
    this.setStatus('connecting');
    let ws;
    if (this.transport === 'ble') ws = new BleSocket(this.device);
    else ws = new WebSocket(`ws://${this.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.retryMs = 500;
      this.lastMsgAt = Date.now();
      this.setStatus('open');
      // The ESP32 has no clock: give it ours (for session file names/dates).
      this.send({ type: 'time', epoch_ms: Date.now(), tz_offset_min: -new Date().getTimezoneOffset() });
      if (this.authedPin) this.request({ type: 'auth', pin: this.authedPin }).catch(() => {});
    };
    ws.onmessage = (ev) => { if (this.ws === ws) this.onMessage(ev.data); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clientId = 0;
      this.setStatus('closed');
      this.pending.forEach((p) => { clearTimeout(p.timer); p.reject(new Error('disconnected')); });
      this.pending = [];
      this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 1.6, 3000);
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  /** Close the link; the automatic reconnection opens it again. */
  reconnect() {
    if (this.ws) { try { this.ws.close(); } catch { /* ignore */ } } else this.connect();
  }

  /** Stop using the current link without reconnecting. */
  disconnect() {
    clearTimeout(this.retryTimer);
    const ws = this.ws; this.ws = null;
    try { ws?.close(); } catch { /* ignore */ }
    this.clientId = 0;
    this.setStatus(this.transport === 'ble' && !this.device ? 'idle' : 'closed');
  }

  /** Switch transport ('ws' | 'ble'); remembered on this device. */
  useTransport(kind) {
    if (this.transport === kind) return;
    this.disconnect();
    this.transport = kind;
    localStorage.setItem('transport', kind);
    this.connect();
  }

  /**
   * Ask the user to pick the robot (browser Bluetooth chooser). Must run from
   * a click handler. Throws if the user cancels or Bluetooth is unavailable.
   */
  async chooseBleDevice() {
    if (!bleAvailable()) throw new Error('ble_unavailable');
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [BLE_SERVICE] }, { namePrefix: 'SpikeRehab' }],
      optionalServices: [BLE_SERVICE],
    });
    this.disconnect();
    this.transport = 'ble';
    localStorage.setItem('transport', 'ble');
    this.device = device;
    this.retryMs = 500;
    this.connect();
  }

  /** Chrome can return robots this site was allowed before (no chooser needed). */
  async tryKnownBleDevice() {
    if (this.triedKnown || !navigator.bluetooth?.getDevices) return;
    this.triedKnown = true;
    try {
      const devices = await navigator.bluetooth.getDevices();
      const robot = devices.find((d) => (d.name || '').startsWith('SpikeRehab'));
      if (robot && !this.device && this.transport === 'ble') { this.device = robot; this.connect(); }
    } catch { /* not supported: the user picks the robot */ }
  }

  setStatus(s) { this.status = s; this.emit('status', s); }

  onMessage(raw) {
    this.lastMsgAt = Date.now();
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case 'hello':
        this.hello = msg; this.clientId = msg.client_id; this.controllerId = msg.controller;
        this.emit('control', this.controllerId);
        break;
      case 'telemetry':
        this.telemetry = msg;
        if (msg.controller !== this.controllerId) { this.controllerId = msg.controller; this.emit('control', this.controllerId); }
        break;
      case 'settings':
        this.settings = msg.settings; break;
      case 'event':
        if (msg.name === 'control') { this.controllerId = msg.controller; this.emit('control', this.controllerId); }
        this.emit(`event:${msg.name}`, msg);
        break;
      case 'ack': {
        const i = this.pending.findIndex((p) => p.type === msg.for);
        if (i >= 0) {
          const [p] = this.pending.splice(i, 1);
          clearTimeout(p.timer);
          p.resolve(msg);
        }
        break;
      }
      default: break;
    }
    this.emit(msg.type, msg);
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }

  /** Send and wait for the matching ack. Resolves with the ack (check .ok). */
  request(obj, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      if (!this.send(obj)) { reject(new Error('disconnected')); return; }
      const entry = { type: obj.type, resolve, reject };
      entry.timer = setTimeout(() => {
        this.pending = this.pending.filter((p) => p !== entry);
        reject(new Error('timeout'));
      }, timeoutMs);
      this.pending.push(entry);
    });
  }

  /** Send, then wait for the first message of `type` that matches `match`. */
  query(obj, type, match = () => true, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      let off = null;
      const timer = setTimeout(() => { off?.(); reject(new Error('timeout')); }, timeoutMs);
      off = this.on(type, (m) => { if (match(m)) { clearTimeout(timer); off(); resolve(m); } });
      if (!this.send(obj)) { clearTimeout(timer); off(); reject(new Error('disconnected')); }
    });
  }

  heartbeat() {
    if (!this.isOpen) return;
    if (Date.now() - this.lastMsgAt > DEAD_LINK_MS) { this.reconnect(); return; }
    if (this.isController) this.send({ type: 'ping' });
  }

  // ------------------------------------------------- session files (HTTP or messages) --
  get viaMessages() { return this.transport === 'ble'; }

  async readFile(name, kind) {
    let out = ''; let offset = 0; let total = Infinity;
    while (offset < total) {
      const m = await this.query({ type: 'read_file', f: name, kind, offset }, 'file',
        (x) => x.f === name && x.kind === kind && x.offset === offset);
      if (m.error) throw new Error(m.error);
      total = m.total;
      if (!m.data) break;
      out += m.data; offset += new TextEncoder().encode(m.data).length;   // byte offset
      this.emit('file-progress', { name, offset, total });
    }
    return out;
  }

  async getJSON(path) {
    if (this.viaMessages) {
      const u = new URL(path, 'http://x');
      if (u.pathname === '/api/sessions') return this.query({ type: 'list_sessions' }, 'sessions');
      if (u.pathname === '/api/summary') return JSON.parse(await this.readFile(u.searchParams.get('f'), 'json'));
      throw new Error('unsupported');
    }
    const r = await fetch(`http://${this.host}${path}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  async getText(path) {
    if (this.viaMessages) {
      const u = new URL(path, 'http://x');
      if (u.pathname === '/api/download') return this.readFile(u.searchParams.get('f'), 'csv');
      throw new Error('unsupported');
    }
    const r = await fetch(`http://${this.host}${path}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  }

  /** Trigger a CSV download in the browser. */
  async downloadCsv(name) {
    if (this.viaMessages) {
      const text = await this.getText(`/api/download?f=${encodeURIComponent(name)}`);
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
      triggerDownload(url, `${name}.csv`);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return;
    }
    triggerDownload(`http://${this.host}/api/download?f=${encodeURIComponent(name)}&dl=1`, `${name}.csv`);
  }
}

function triggerDownload(href, filename) {
  const a = document.createElement('a');
  a.href = href; a.download = filename; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
}

/**
 * WebSocket-like wrapper around the robot's Bluetooth LE UART service.
 * Messages are JSON lines ('\n'-terminated), split into GATT writes /
 * notifications. Writes are serialized (GATT allows one at a time); while
 * the link is busy, newer pings and drive commands replace older queued
 * ones, and STOP always jumps to the front of the queue.
 */
class BleSocket {
  constructor(device) {
    this.device = device;
    this.readyState = 0;                 // 0 connecting, 1 open, 3 closed
    this.queue = [];                     // [{type, bytes}]
    this.writing = false;
    this.chunk = 180;                    // bytes per write; falls back to 20
    this.rxText = '';
    this.decoder = new TextDecoder();
    this.encoder = new TextEncoder();
    this.onGone = () => this.closed();
    device.addEventListener('gattserverdisconnected', this.onGone);
    this.open().catch(() => this.closed());
  }

  async open() {
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(BLE_SERVICE);
    this.rx = await svc.getCharacteristic(BLE_RX);
    this.tx = await svc.getCharacteristic(BLE_TX);
    this.onNotify = (ev) => this.received(ev.target.value);
    this.tx.addEventListener('characteristicvaluechanged', this.onNotify);
    await this.tx.startNotifications();   // the robot treats this as "connect"
    if (this.readyState !== 0) return;
    this.readyState = 1;
    this.onopen?.();
  }

  received(view) {
    this.rxText += this.decoder.decode(view, { stream: true });
    let i;
    while ((i = this.rxText.indexOf('\n')) >= 0) {
      const line = this.rxText.slice(0, i).trim();
      this.rxText = this.rxText.slice(i + 1);
      if (line) this.onmessage?.({ data: line });
    }
    if (this.rxText.length > 65536) this.rxText = '';   // corrupt stream guard
  }

  send(text) {
    if (this.readyState !== 1) return;
    let type = '';
    try { type = JSON.parse(text).type; } catch { /* keep raw */ }
    const item = { type, bytes: this.encoder.encode(`${text}\n`) };
    if (type === 'estop') {
      this.queue = this.queue.filter((q) => q.type !== 'drive');  // no driving after STOP
      this.queue.unshift(item);
    } else if (type === 'ping' || type === 'drive') {
      const i = this.queue.findIndex((q) => q.type === type);
      if (i >= 0) this.queue[i] = item; else this.queue.push(item);
    } else this.queue.push(item);
    this.pump();
  }

  async pump() {
    if (this.writing) return;
    this.writing = true;
    try {
      while (this.queue.length && this.readyState === 1) {
        const { bytes } = this.queue.shift();
        for (let o = 0; o < bytes.length;) {
          const part = bytes.subarray(o, o + this.chunk);
          try {
            await (this.rx.writeValueWithoutResponse ? this.rx.writeValueWithoutResponse(part) : this.rx.writeValue(part));
            o += part.length;
          } catch (e) {
            if (this.chunk > 20 && this.readyState === 1) { this.chunk = 20; continue; }  // small MTU
            throw e;
          }
        }
      }
    } catch { this.close(); }
    this.writing = false;
  }

  close() {
    try { this.device.gatt.disconnect(); } catch { /* ignore */ }
    this.closed();
  }

  closed() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.device.removeEventListener('gattserverdisconnected', this.onGone);
    try { this.tx?.removeEventListener('characteristicvaluechanged', this.onNotify); } catch { /* ignore */ }
    this.queue = [];
    this.onclose?.();
  }
}
