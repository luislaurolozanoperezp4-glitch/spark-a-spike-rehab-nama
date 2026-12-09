// Browser-only robot simulator (tools/simulator/serve.py). Never shipped with the app. It implements the same WebSocket
// protocol and HTTP API as the firmware (see PROTOCOL.md), including the
// safety rules, so the whole UI can be tested without hardware.
//
// The handle is simulated by a slider in a small floating panel; with "auto"
// on, it performs slow flexion/extension cycles like a child would.

const DEFAULTS = {
  handle_center: 2048, dead_zone: 180, alpha: 0.15, invert_handle: false, handle_angle_deg: 270,
  pwm_max: 150, pwm_start: 0, ramp_rate: 400, invert_left_motor: false, invert_right_motor: false,
  invert_left_encoder: false, invert_right_encoder: false, steering: 'straight', turn_gain: 0.5,
  kp: 2.0, ki: 1.0, kff: 1.2, rpm_max: 120, straight_gain: 0.5,
  counts_per_rev: 288, wheel_diameter_mm: 65,
  timeout_ms: 1000, stall_pct: 60, stall_ms: 1500,
  presets: { free_drive: 80, drawing: 20, numbers: 40, colors: 60, colors_target: 30, letters: 40 },
  repeat_s: 5, words: 'MA,ME,MI,MO,MU,PA,PE,PI,PO,PU,SA,SE,SI,SO,SU,LA,LE,LI,LO,LU,MAMÁ,PAPÁ,SOL,LUNA,CASA,MESA',
  log_period_ms: 200, flush_period_s: 5, max_file_kb: 512, rep_threshold: 0.15,
  robot_name: 'SPIKE-Rehab Spark (sim)', wifi_mode: 'ap', sta_ssid: '', sta_password_set: false,
};
const SECRETS = { pin: '1234', ap_password: 'rehab1234', sta_password: '' };
const CSV_HEADER = 'Tiempo_ms,RPM_Izq,RPM_Der,Rev_Izq,Rev_Der,Pulsos_Izq,Pulsos_Der,Modo,Mango_raw,Mango_pos,Mango_norm,Mango_filtrado,Mango_grados,PWM_Izq,PWM_Der';
const FS_TOTAL = 1441792;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class SimRobot {
  constructor() {
    this.settings = JSON.parse(localStorage.getItem('sim.settings') || 'null') || structuredClone(DEFAULTS);
    this.secrets = { ...SECRETS };
    this.clients = new Map();       // id -> {socket, authed}
    this.nextId = 1;
    this.controller = 0;
    this.mode = 'idle'; this.enabled = false; this.safety = null;
    this.preset = 'free_drive'; this.onTarget = false;
    this.drive = { throttle: 0, turn: 0, at: 0 };
    this.targetRpm = [0, 0]; this.sync = false; this.syncBase = [0, 0];
    this.testPwm = [0, 0];
    this.motor = { target: [0, 0], applied: [0, 0], out: [0, 0] };
    this.speed = [0, 0];           // true wheel RPM (with inertia)
    this.counts = [0, 0];          // float counts
    this.rpm = [0, 0];
    this.odometer = 0;
    this.pid = [{ i: 0 }, { i: 0 }];
    this.handle = { raw: 2048, pos: 0, norm: 0, filtered: 0, fault: false };
    this.handleInput = 0;          // -1..1 from the sim panel
    this.autoHandle = false;       // handle at rest until moved in the panel
    this.unplugged = false;
    this.blockLeft = false;
    this.lastBeat = 0;
    this.cal = null;               // {what, start, ...}
    this.cprBase = null;
    this.session = null;
    this.sessions = JSON.parse(localStorage.getItem('sim.sessions') || 'null') || this.demoSessions();
    this.t0 = performance.now();
    this.lastTick = this.now();
    setInterval(() => this.tick(), 20);
    setInterval(() => this.telemetry(), 100);
    this.buildPanel();
  }

  now() { return Math.round(performance.now() - this.t0); }

  // ------------------------------------------------------------ transport --
  openSocket() {
    const robot = this;
    const id = this.nextId++;
    const sock = {
      readyState: 0,
      send(text) { if (sock.readyState === 1) setTimeout(() => robot.onMessage(id, text), 5); },
      close() {
        if (sock.readyState === 3) return;
        sock.readyState = 3; robot.onDisconnect(id); setTimeout(() => sock.onclose?.({}), 0);
      },
    };
    setTimeout(() => {
      sock.readyState = 1;
      sock.onopen?.({});
      this.clients.set(id, { socket: sock, authed: false });
      if (!this.controller) this.takeControl(id);
      this.sendTo(id, { type: 'hello', client_id: id, controller: this.controller, version: '2.0.0-sim', robot_name: this.settings.robot_name, ssid: 'SpikeRehab-SIM0', wifi_mode: 'ap', hardware: { buzzer: false, battery: false, color_sensor: false } });
      this.sendSettings(id);
    }, 300);
    return sock;
  }

  sendTo(id, obj) {
    const c = this.clients.get(id);
    if (c && c.socket.readyState === 1) c.socket.onmessage?.({ data: JSON.stringify(obj) });
  }
  broadcast(obj) { for (const id of this.clients.keys()) this.sendTo(id, obj); }
  ack(id, type, ok, error, extra = {}) { this.sendTo(id, { type: 'ack', for: type, ok, ...(error ? { error } : {}), ...extra }); }
  sendSettings(id) {
    const msg = { type: 'settings', settings: structuredClone(this.settings) };
    if (id) this.sendTo(id, msg); else this.broadcast(msg);
  }

  onDisconnect(id) {
    this.clients.delete(id);
    if (id === this.controller) {
      this.controller = 0;
      if (this.enabled) this.safetyStop('disconnect');
      this.broadcast({ type: 'event', name: 'control', controller: 0 });
    }
  }

  takeControl(id) {
    if (this.controller === id) return;
    if (this.enabled) { this.stopNow(); this.enabled = false; }
    this.controller = id;
    this.broadcast({ type: 'event', name: 'control', controller: id });
  }

  // ------------------------------------------------------------- protocol --
  onMessage(id, text) {
    let m; try { m = JSON.parse(text); } catch { this.ack(id, 'unknown', false, 'bad_json'); return; }
    const type = m.type || '';
    const isCtl = id === this.controller;
    const s = this.settings;
    const now = this.now();
    // Same as firmware: session files over messages (Bluetooth clients).
    if (type === 'list_sessions') { this.httpJSON('/api/sessions').then((d) => this.sendTo(id, { type: 'sessions', ...d })); return; }
    if (type === 'read_file') {
      const path = m.kind === 'json' ? `/api/summary?f=${m.f}` : `/api/download?f=${m.f}`;
      (m.kind === 'json' ? this.httpJSON(path).then((j) => JSON.stringify(j)) : this.httpText(path))
        .then((text) => { const off = m.offset || 0; this.sendTo(id, { type: 'file', f: m.f, kind: m.kind, offset: off, total: text.length, data: text.slice(off, off + 768) }); })
        .catch(() => this.sendTo(id, { type: 'file', f: m.f, kind: m.kind, offset: m.offset, error: 'not_found' }));
      return;
    }

    if (type === 'estop') { this.estop(); return this.ack(id, type, true); }
    if (type === 'ping') { if (isCtl) this.lastBeat = now; return; }
    if (type === 'time') return;
    if (type === 'get_settings') return this.sendSettings(id);
    if (type === 'take_control') { this.takeControl(id); return this.ack(id, type, true); }
    if (type === 'release_control') { if (isCtl) { if (this.enabled) this.safetyStop('disconnect'); this.takeControl(0); } return this.ack(id, type, true); }
    if (type === 'auth') { const ok = String(m.pin) === this.secrets.pin; this.clients.get(id).authed = ok; return this.ack(id, type, ok, ok ? null : 'bad_pin'); }

    if (['set_settings', 'factory_reset', 'reboot'].includes(type)) {
      if (!this.clients.get(id)?.authed) return this.ack(id, type, false, 'pin_required');
      if (type === 'set_settings') {
        const wifi = this.applySettings(m.settings || {});
        this.sendSettings();
        return this.ack(id, type, true, null, { reboot_required: wifi });
      }
      if (type === 'factory_reset') { this.settings = structuredClone(DEFAULTS); this.secrets = { ...SECRETS }; localStorage.removeItem('sim.settings'); }
      this.stopNow(); this.enabled = false;
      this.ack(id, type, true);
      // Simulate a reboot: drop every connection, apps reconnect by themselves.
      setTimeout(() => { for (const c of [...this.clients.values()]) c.socket.close(); this.mode = 'idle'; this.safety = null; }, 300);
      return;
    }

    const control = ['mode', 'drive', 'speed', 'motor_test', 'enable', 'calibrate', 'preset', 'session', 'delete_session'];
    if (control.includes(type) && !isCtl) return this.ack(id, type, false, 'not_controller');
    if (isCtl) this.lastBeat = now;

    switch (type) {
      case 'mode':
        if (!['idle', 'handle', 'joystick', 'speed', 'test'].includes(m.value)) return this.ack(id, type, false, 'bad_mode');
        if (m.value !== this.mode) {
          this.mode = m.value; this.drive = { throttle: 0, turn: 0, at: 0 }; this.targetRpm = [0, 0]; this.testPwm = [0, 0];
          this.pid.forEach((p) => { p.i = 0; }); this.handle.filtered = 0; this.motor.target = [0, 0];
          if (m.value === 'idle') this.stopNow();
        }
        return this.ack(id, type, true);
      case 'enable':
        if (this.mode === 'handle' && this.handle.fault) return this.ack(id, type, false, 'handle_fault');
        if (this.mode === 'handle' && this.handle.norm !== 0) return this.ack(id, type, false, 'handle_not_centered');
        if (this.cal) return this.ack(id, type, false, 'calibrating');
        this.enabled = true; this.safety = null; this.lastBeat = now; this.handle.filtered = 0;
        this.syncBase = [...this.counts];
        return this.ack(id, type, true);
      case 'drive':
        this.drive = { throttle: clamp(+m.throttle || 0, -1, 1), turn: clamp(+m.turn || 0, -1, 1), at: now };
        return;
      case 'speed': {
        const lim = s.rpm_max; const l = clamp(+m.left_rpm || 0, -lim, lim); const r = clamp(+m.right_rpm || 0, -lim, lim);
        const sync = m.sync ?? (l === r);
        this.syncBase = [...this.counts];
        this.targetRpm = [l, sync ? l : r]; this.sync = sync;
        return this.ack(id, type, true);
      }
      case 'motor_test': {
        if (this.mode !== 'test') return this.ack(id, type, false, 'wrong_mode');
        const pwm = clamp(Math.round(+m.pwm || 0), -255, 255);
        if (m.side === 'left') this.testPwm[0] = pwm; else if (m.side === 'right') this.testPwm[1] = pwm;
        else if (m.side === 'both') this.testPwm = [pwm, pwm]; else return this.ack(id, type, false, 'bad_side');
        return this.ack(id, type, true);
      }
      case 'preset':
        if (!(m.name in s.presets)) return this.ack(id, type, false, 'bad_preset');
        this.preset = m.name; this.onTarget = m.phase === 'target';
        if (this.session) this.session.preset = m.name;
        return this.ack(id, type, true);
      case 'calibrate':
        if (m.what === 'handle_center') {
          if (this.enabled) { this.stopNow(); this.enabled = false; }
          this.cal = { what: 'handle_center', start: now, sum: 0, n: 0, min: 4095, max: 0 };
          return this.ack(id, type, true);
        }
        if (m.what === 'counts_per_rev') {
          const action = m.action || 'start';
          if (action === 'start') { if (this.enabled) { this.stopNow(); this.enabled = false; } this.cprBase = [...this.counts]; return this.ack(id, type, true); }
          if (action === 'cancel') { this.cprBase = null; return this.ack(id, type, true); }
          if (action === 'finish') {
            if (!this.cprBase) return this.ack(id, type, false, 'not_started');
            const turns = +m.turns || 10;
            const dl = Math.abs(this.counts[0] - this.cprBase[0]); const dr = Math.abs(this.counts[1] - this.cprBase[1]);
            this.cprBase = null;
            const best = Math.max(dl, dr) / turns;
            return this.ack(id, type, best > 0, best > 0 ? null : 'no_counts', { what: 'counts_per_rev', left_cpr: +(dl / turns).toFixed(1), right_cpr: +(dr / turns).toFixed(1), cpr: +best.toFixed(1) });
          }
          return this.ack(id, type, false, 'bad_action');
        }
        return this.ack(id, type, false, 'bad_what');
      case 'session':
        if (m.action === 'start') {
          if (this.session) return this.ack(id, type, false, 'already_active');
          if (this.fsUsed() / FS_TOTAL > 0.9) return this.ack(id, type, false, 'low_space');
          if (m.preset && m.preset in s.presets) this.preset = m.preset;
          this.startSession(m.patient_id || 'anon', m.notes || '');
          this.broadcast({ type: 'event', name: 'session_started', file: this.session.file });
          return this.ack(id, type, true);
        }
        if (m.action === 'stop') {
          if (!this.session) return this.ack(id, type, false, 'not_active');
          const summary = this.stopSession();
          this.broadcast({ type: 'event', name: 'session_summary', summary });
          return this.ack(id, type, true);
        }
        return this.ack(id, type, false, 'bad_action');
      case 'delete_session': {
        const ok = !!this.sessions[m.name] && !(this.session && this.session.file === m.name);
        if (ok) { delete this.sessions[m.name]; this.persistSessions(); }
        return this.ack(id, type, ok, ok ? null : 'delete_failed');
      }
      default:
        return this.ack(id, type, false, 'unknown_type');
    }
  }

  applySettings(o) {
    const s = this.settings; let wifi = false;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'presets') Object.assign(s.presets, v);
      else if (k === 'pin') { if (String(v).length >= 4) this.secrets.pin = String(v); }
      else if (k === 'ap_password') { if (String(v).length >= 8) { this.secrets.ap_password = v; wifi = true; } }
      else if (k === 'sta_password') { this.secrets.sta_password = v; s.sta_password_set = !!v; wifi = true; }
      else if (k in s) { if ((k === 'wifi_mode' || k === 'sta_ssid') && s[k] !== v) wifi = true; s[k] = v; }
    }
    s.timeout_ms = clamp(s.timeout_ms, 250, 1000);
    s.pwm_max = clamp(s.pwm_max, 30, 255);
    localStorage.setItem('sim.settings', JSON.stringify(s));
    return wifi;
  }

  // --------------------------------------------------------------- safety --
  stopNow() { this.motor.target = [0, 0]; this.motor.applied = [0, 0]; this.motor.out = [0, 0]; }
  estop() {
    if (!this.enabled && this.mode === 'idle' && this.safety === 'estop') return;
    this.safetyStop('estop');
  }
  safetyStop(reason, detail) {
    const was = this.enabled;
    this.stopNow(); this.enabled = false; this.safety = reason;
    this.drive = { throttle: 0, turn: 0, at: 0 }; this.targetRpm = [0, 0]; this.testPwm = [0, 0];
    if (reason === 'estop') this.mode = 'idle';
    if (was && this.session) this.session.safetyStops++;
    this.broadcast({ type: 'event', name: 'safety_stop', reason, ...(detail ? { detail } : {}) });
  }

  // ---------------------------------------------------------- simulation --
  tick() {
    const now = this.now(); const dt = (now - this.lastTick) / 1000; this.lastTick = now;
    const s = this.settings;

    // ---- handle ----
    let input = this.handleInput;
    if (this.autoHandle) {
      const t = now / 1000;
      // 6 s cycle: forward, rest, backward, rest (with a little tremor)
      const phase = (t % 6) / 6;
      const base = phase < 0.35 ? Math.sin(phase / 0.35 * Math.PI) * 0.7 : phase < 0.5 ? 0 : phase < 0.85 ? -Math.sin((phase - 0.5) / 0.35 * Math.PI) * 0.55 : 0;
      input = base + Math.sin(t * 37) * 0.02;
    }
    const raw = this.unplugged ? 0 : Math.round(clamp(s.handle_center + input * 1500 + (Math.random() - 0.5) * 12, 0, 4095));
    const h = this.handle; h.raw = raw;
    h.fault = raw <= 25 || raw >= 4070;
    let offset = raw - s.handle_center; if (s.invert_handle) offset = -offset;
    const span = offset >= 0 ? 4095 - s.handle_center : s.handle_center;
    h.pos = clamp(offset / span, -1, 1);
    h.norm = (Math.abs(offset) <= s.dead_zone || h.fault) ? 0 : clamp(Math.sign(offset) * (Math.abs(offset) - s.dead_zone) / (span - s.dead_zone), -1, 1);
    h.filtered = s.alpha * h.norm + (1 - s.alpha) * h.filtered;
    if (h.norm === 0 && Math.abs(h.filtered) < 0.02) h.filtered = 0;
    h.deg = offset * s.handle_angle_deg / 4095;

    if (this.cal?.what === 'handle_center') {
      const c = this.cal; c.sum += raw; c.n++; c.min = Math.min(c.min, raw); c.max = Math.max(c.max, raw);
      if (now - c.start >= 3000) {
        const center = Math.round(c.sum / c.n); const spread = c.max - c.min;
        const ok = spread <= Math.max(2 * s.dead_zone, 120) && !h.fault;
        if (ok) { s.handle_center = center; this.applySettings({}); this.sendSettings(); }
        this.broadcast({ type: 'event', name: 'calibration', what: 'handle_center', ok, center, spread, ...(ok ? {} : { error: h.fault ? 'handle_fault' : 'handle_moved' }) });
        this.cal = null;
      }
    }

    if (this.enabled && this.mode === 'handle' && h.fault) this.safetyStop('handle_fault');
    if (this.enabled && this.mode !== 'idle') {
      if (!this.controller) this.safetyStop('disconnect');
      else if (now - this.lastBeat > s.timeout_ms) this.safetyStop('timeout');
    }

    // ---- mode -> motor targets ----
    const capPct = (this.preset === 'colors' && this.onTarget ? s.presets.colors_target : s.presets[this.preset] ?? 100) / 100;
    const cap = s.pwm_max * capPct;
    const fresh = now - this.drive.at < 500;
    const mix = (t, u) => { let l = t + u; let r = t - u; const m = Math.max(1, Math.abs(l), Math.abs(r)); return [l / m, r / m]; };
    let tgt = [0, 0];
    if (this.enabled) {
      if (this.mode === 'handle') {
        const u = s.steering === 'assisted' && fresh ? this.drive.turn * s.turn_gain * Math.abs(h.filtered) : 0;
        tgt = mix(h.filtered, u).map((v) => v * cap);
      } else if (this.mode === 'joystick') {
        tgt = fresh ? mix(this.drive.throttle, this.drive.turn).map((v) => v * cap) : [0, 0];
      } else if (this.mode === 'speed') {
        tgt = this.motor.target;
      } else if (this.mode === 'test') {
        tgt = this.testPwm.map((v) => clamp(v, -s.pwm_max, s.pwm_max));
      }
    }
    const step = s.ramp_rate * dt;
    for (let i = 0; i < 2; i++) {
      this.motor.target[i] = clamp(tgt[i], -s.pwm_max, s.pwm_max);
      if (!this.enabled) { this.motor.applied[i] = 0; }
      else this.motor.applied[i] += clamp(this.motor.target[i] - this.motor.applied[i], -step, step);
      let mag = Math.abs(this.motor.applied[i]);
      if ((this.mode === 'handle' || this.mode === 'joystick') && mag >= 1 && s.pwm_start > 0) mag = s.pwm_start + mag * (s.pwm_max - s.pwm_start) / s.pwm_max;
      this.motor.out[i] = Math.round(Math.sign(this.motor.applied[i]) * mag);

      // physics: TT motor ~ 0 RPM below PWM 40, ~155 RPM at 255, with inertia
      const o = this.motor.out[i];
      const eff = Math.abs(o) < 40 ? 0 : Math.sign(o) * (Math.abs(o) - 40) / 215 * 165 * (i === 1 ? 0.94 : 1);
      const blocked = i === 0 && this.blockLeft;
      this.speed[i] += ((blocked ? 0 : eff) - this.speed[i]) * Math.min(1, dt * 8);
      const dc = this.speed[i] / 60 * s.counts_per_rev * dt;
      this.counts[i] += dc;
      this.odometer += Math.abs(dc) / 2 * (Math.PI * s.wheel_diameter_mm / 10) / s.counts_per_rev;
    }

    if (!this._lastSpeed || now - this._lastSpeed >= 100) {
      const sdt = (now - (this._lastSpeed || now)) / 1000 || 0.1; this._lastSpeed = now;
      this.rpm = this.speed.map((v) => v + (Math.random() - 0.5) * (Math.abs(v) > 1 ? 1.2 : 0));
      if (this.enabled && this.mode === 'speed') {
        const out = [0, 1].map((i) => {
          const tr = this.targetRpm[i]; const p = this.pid[i];
          if (tr === 0) { p.i = 0; return 0; }
          const e = tr - this.rpm[i]; p.i = clamp(p.i + e * sdt, -s.pwm_max / Math.max(s.ki, 0.01), s.pwm_max / Math.max(s.ki, 0.01));
          return clamp(s.kff * tr + s.kp * e + s.ki * p.i, -s.pwm_max, s.pwm_max);
        });
        if (this.sync && this.targetRpm[0] !== 0) {
          const corr = clamp(s.straight_gain * ((this.counts[0] - this.syncBase[0]) - (this.counts[1] - this.syncBase[1])), -0.3 * s.pwm_max, 0.3 * s.pwm_max);
          out[0] -= corr; out[1] += corr;
        }
        this.motor.target = out;
      }
      // stall detection
      if (this.enabled && this.mode !== 'idle') {
        this._stall ??= [0, 0];
        for (let i = 0; i < 2; i++) {
          const pushing = Math.abs(this.motor.out[i]) > s.pwm_max * s.stall_pct / 100;
          if (pushing && Math.abs(this.rpm[i]) < 3) {
            this._stall[i] = this._stall[i] || now;
            if (now - this._stall[i] > s.stall_ms) { this._stall[i] = 0; this.safetyStop('stall', i ? 'right' : 'left'); }
          } else this._stall[i] = 0;
        }
      }
    }

    if (this.session) this.logTick(now);
  }

  // ------------------------------------------------------------- sessions --
  startSession(patientId, notes) {
    const d = new Date();
    const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const pid = (patientId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16)) || 'anon';
    let n = 1; while (this.sessions[`${date}_${pid}_${n}`]) n++;
    const file = `${date}_${pid}_${n}`;
    const h = this.handle;
    this.session = {
      file, pid, notes: notes.slice(0, 200), preset: this.preset, started: d.toISOString().slice(0, 19),
      start: this.now(), lastLog: this.now(), rows: [CSV_HEADER], activeMs: 0,
      minPos: h.pos, maxPos: h.pos, minDeg: h.deg || 0, maxDeg: h.deg || 0,
      zone: 0, lastExtreme: 0, half: 0, excursions: 0, safetyStops: 0, odoStart: this.odometer, sumRpm: 0, samples: 0,
    };
    this.sessions[file] = { csv: '', summary: null };
  }

  logTick(now) {
    const S = this.session; const s = this.settings; const h = this.handle;
    if (now - S.lastLog < s.log_period_ms) return;
    const dt = now - S.lastLog; S.lastLog = now;
    if (h.norm !== 0) S.activeMs += dt;
    S.minPos = Math.min(S.minPos, h.pos); S.maxPos = Math.max(S.maxPos, h.pos);
    S.minDeg = Math.min(S.minDeg, h.deg); S.maxDeg = Math.max(S.maxDeg, h.deg);
    S.sumRpm += (Math.abs(this.rpm[0]) + Math.abs(this.rpm[1])) / 2; S.samples++;
    const th = s.rep_threshold; let zone = S.zone;
    if (h.pos > th) zone = 1; else if (h.pos < -th) zone = -1; else if (Math.abs(h.pos) < th / 2) zone = 0;
    if (zone !== S.zone) {
      if (zone !== 0) { if (S.zone === 0) S.excursions++; if (S.lastExtreme !== 0 && zone !== S.lastExtreme) S.half++; S.lastExtreme = zone; }
      S.zone = zone;
    }
    const c = this.counts.map(Math.round); const cpr = s.counts_per_rev;
    S.rows.push([now - S.start, this.rpm[0].toFixed(2), this.rpm[1].toFixed(2), (c[0] / cpr).toFixed(3), (c[1] / cpr).toFixed(3), c[0], c[1],
      this.mode, h.raw, h.pos.toFixed(3), h.norm.toFixed(3), h.filtered.toFixed(3), h.deg.toFixed(1), this.motor.out[0], this.motor.out[1]].join(','));
  }

  summary(S, now) {
    const dur = (now - S.start) / 1000; const dist = this.odometer - S.odoStart;
    return {
      file: S.file, patient_id: S.pid, preset: S.preset, notes: S.notes, started: S.started,
      duration_s: +dur.toFixed(1), active_s: +(S.activeMs / 1000).toFixed(1), active_pct: dur ? Math.round(S.activeMs / 10 / dur) : 0,
      rom_min: +S.minPos.toFixed(3), rom_max: +S.maxPos.toFixed(3), rom_deg_min: +S.minDeg.toFixed(1), rom_deg_max: +S.maxDeg.toFixed(1),
      rom_deg: +(S.maxDeg - S.minDeg).toFixed(1), repetitions: Math.floor(S.half / 2), excursions: S.excursions,
      distance_cm: +dist.toFixed(1), avg_speed_cm_s: dur ? +(dist / dur).toFixed(1) : 0, avg_rpm: S.samples ? +(S.sumRpm / S.samples).toFixed(1) : 0,
      safety_stops: S.safetyStops, samples: S.samples, log_truncated: false,
    };
  }

  stopSession() {
    const S = this.session; const summary = this.summary(S, this.now());
    this.sessions[S.file] = { csv: S.rows.join('\n') + '\n', summary };
    this.session = null;
    this.persistSessions();
    return summary;
  }

  persistSessions() {
    try { localStorage.setItem('sim.sessions', JSON.stringify(this.sessions)); } catch { /* quota: keep in memory */ }
  }

  fsUsed() {
    let b = 380000; // the app itself
    for (const v of Object.values(this.sessions)) b += (v.csv?.length || 0) + 400;
    return b;
  }

  demoSessions() {
    // One realistic demo session so the history/chart screens have content.
    const rows = [CSV_HEADER]; let c = [0, 0]; let half = 0; let last = 0;
    for (let i = 0; i <= 600; i++) {
      const t = i * 200; const ph = (t / 1000 % 6) / 6;
      const pos = ph < 0.35 ? Math.sin(ph / 0.35 * Math.PI) * 0.6 : ph < 0.5 ? 0 : ph < 0.85 ? -Math.sin((ph - 0.5) / 0.35 * Math.PI) * 0.45 : 0;
      const norm = Math.abs(pos) < 0.088 ? 0 : pos; const pwm = Math.round(norm * 120);
      const rpm = Math.abs(pwm) < 40 ? 0 : Math.sign(pwm) * (Math.abs(pwm) - 40) / 215 * 165;
      c = c.map((v, k) => v + rpm * (k ? 0.95 : 1) / 60 * 288 * 0.2);
      const z = pos > 0.15 ? 1 : pos < -0.15 ? -1 : 0; if (z && last && z !== last) half++; if (z) last = z;
      rows.push([t, rpm.toFixed(2), (rpm * 0.95).toFixed(2), (c[0] / 288).toFixed(3), (c[1] / 288).toFixed(3), Math.round(c[0]), Math.round(c[1]), 'handle', Math.round(2048 + pos * 1500), pos.toFixed(3), norm.toFixed(3), norm.toFixed(3), (pos * 1500 * 270 / 4095).toFixed(1), pwm, Math.round(pwm * 0.98)].join(','));
    }
    const file = '20261201_P-001_1';
    return {
      [file]: {
        csv: rows.join('\n') + '\n',
        summary: { file, patient_id: 'P-001', preset: 'free_drive', notes: 'Demo', started: '2026-12-01T10:00:00', duration_s: 120, active_s: 82.4, active_pct: 69, rom_min: -0.45, rom_max: 0.6, rom_deg_min: -44.5, rom_deg_max: 59.3, rom_deg: 103.8, repetitions: Math.floor(half / 2), excursions: 40, distance_cm: 412.6, avg_speed_cm_s: 3.4, avg_rpm: 21.3, safety_stops: 0, samples: 600, log_truncated: false },
      },
    };
  }

  // ------------------------------------------------------------ telemetry --
  telemetry() {
    if (!this.clients.size) return;
    const s = this.settings; const h = this.handle; const now = this.now();
    const cap = (this.preset === 'colors' && this.onTarget ? s.presets.colors_target : s.presets[this.preset]) / 100;
    const wheel = (i) => {
      const counts = Math.round(this.counts[i]) * ((i ? s.invert_right_encoder : s.invert_left_encoder) ? -1 : 1);
      return { pwm: this.motor.out[i], rpm: +this.rpm[i].toFixed(1), rev: +(counts / s.counts_per_rev).toFixed(2), counts, ...(this.mode === 'speed' ? { target_rpm: this.targetRpm[i] } : {}) };
    };
    const t = {
      type: 'telemetry', t: now, mode: this.mode, enabled: this.enabled, preset: this.preset, on_target: this.onTarget, cap,
      handle: { raw: h.raw, norm: +h.norm.toFixed(3), filtered: +h.filtered.toFixed(3), pos: +h.pos.toFixed(3), deg: +(h.deg || 0).toFixed(1), fault: h.fault },
      left: wheel(0), right: wheel(1),
      distance_cm: +(((this.counts[0] + this.counts[1]) / 2 / s.counts_per_rev) * Math.PI * s.wheel_diameter_mm / 10).toFixed(1),
      odometer_cm: +this.odometer.toFixed(1),
      session_active: !!this.session, rssi: -45 - Math.round(Math.random() * 6), safety: this.safety,
      controller: this.controller, clients: this.clients.size, battery: null,
    };
    if (this.session) {
      const S = this.session;
      t.session = { file: S.file, patient_id: S.pid, elapsed_s: Math.floor((now - S.start) / 1000), active_s: Math.floor(S.activeMs / 1000), repetitions: Math.floor(S.half / 2), excursions: S.excursions, rom_deg: +(S.maxDeg - S.minDeg).toFixed(1), distance_cm: +(this.odometer - S.odoStart).toFixed(1), safety_stops: S.safetyStops, log_full: false };
    }
    if (this.cal) t.cal = { what: 'handle_center', progress: Math.min(1, (now - this.cal.start) / 3000) };
    else if (this.cprBase) t.cal = { what: 'counts_per_rev', left: Math.round(this.counts[0] - this.cprBase[0]), right: Math.round(this.counts[1] - this.cprBase[1]) };
    this.broadcast(t);
  }

  // ----------------------------------------------------------------- HTTP --
  async httpJSON(path) {
    await new Promise((r) => setTimeout(r, 120));
    const url = new URL(path, 'http://sim');
    if (url.pathname === '/api/sessions') {
      return {
        sessions: Object.entries(this.sessions).map(([name, v]) => ({ name, size: v.csv.length, active: this.session?.file === name, ...(v.summary ? { summary: v.summary } : {}) })),
        fs_total: FS_TOTAL, fs_used: this.fsUsed(), fs_ok: this.fsUsed() / FS_TOTAL < 0.9,
      };
    }
    if (url.pathname === '/api/info') return { name: this.settings.robot_name, version: '2.0.0-sim', ssid: 'SpikeRehab-SIM0', ip: '192.168.4.1', wifi_mode: 'ap', fs_total: FS_TOTAL, fs_used: this.fsUsed(), fs_ok: true, clock_valid: true, uptime_s: Math.round(this.now() / 1000), heap: 180000 };
    if (url.pathname === '/api/summary') return this.sessions[url.searchParams.get('f')]?.summary;
    throw new Error('HTTP 404');
  }

  async httpText(path) {
    await new Promise((r) => setTimeout(r, 120));
    const url = new URL(path, 'http://sim');
    const f = url.searchParams.get('f');
    if (url.pathname === '/api/download' && this.sessions[f]) {
      return this.session?.file === f ? this.session.rows.join('\n') + '\n' : this.sessions[f].csv;
    }
    throw new Error('HTTP 404');
  }

  // ------------------------------------------------------------ sim panel --
  buildPanel() {
    const panel = document.createElement('div');
    panel.className = 'sim-panel';
    panel.innerHTML = `
      <style>
        .sim-panel{position:fixed;right:8px;top:calc(var(--header-h) + 8px);z-index:60;background:#1b2430;color:#fff;border-radius:14px;padding:.4rem .7rem;font:600 13px system-ui;box-shadow:0 4px 18px rgba(0,0,0,.3);opacity:.92}
        .sim-panel details[open]{width:220px}
        .sim-panel label{display:flex;align-items:center;gap:.4rem;margin:.25rem 0}
        .sim-panel input[type=range]{width:100%;min-height:32px}
        .sim-panel input[type=checkbox]{width:18px;height:18px;min-height:0}
        .sim-panel summary{cursor:pointer}
      </style>
      <details><summary>🧪 Simulador · mango</summary>
        <input type="range" min="-100" max="100" value="0" id="simHandle" aria-label="Mango simulado">
        <label><input type="checkbox" id="simAuto"> movimiento automático</label>
        <label><input type="checkbox" id="simUnplug"> mango desconectado</label>
        <label><input type="checkbox" id="simBlock"> rueda izq. bloqueada</label>
      </details>`;
    document.body.append(panel);
    const slider = panel.querySelector('#simHandle');
    slider.addEventListener('input', () => { this.handleInput = slider.value / 100; panel.querySelector('#simAuto').checked = false; this.autoHandle = false; });
    slider.addEventListener('change', () => { /* keep position: like a child holding the handle */ });
    panel.querySelector('#simAuto').addEventListener('change', (e) => { this.autoHandle = e.target.checked; if (!this.autoHandle) { this.handleInput = 0; slider.value = 0; } });
    panel.querySelector('#simUnplug').addEventListener('change', (e) => { this.unplugged = e.target.checked; });
    panel.querySelector('#simBlock').addEventListener('change', (e) => { this.blockLeft = e.target.checked; });
  }
}
