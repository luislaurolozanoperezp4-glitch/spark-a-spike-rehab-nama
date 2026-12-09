// Drive screen: mode selector, preset, live handle gauge and wheel data,
// virtual joystick / arrow buttons, assisted steering, speed targets and
// "Movimiento": the phone's motion sensors (phone held in / strapped to the
// handle) steer the robot in the direction the child moves.
import { $, $$, h, toast, holdButton, throttle, fmt } from '../ui.js';
import { t, addStrings } from '../i18n.js';
import { cssVar, onThemeChange } from '../theme.js';
import { drawSpark } from '../chart.js';
import { icon } from '../icons.js';

addStrings({
  'drive.mode_label': 'Modo de manejo', 'drive.handle_live': 'Mango en vivo',
  'drive.speed_help': 'Fija las vueltas por minuto (RPM) de las ruedas. Útil para probar el robot o avanzar a velocidad constante.',
  'drive.lg_pos': 'Posición', 'drive.lg_cmd': 'Velocidad', 'drive.lg_range': 'Rango', 'drive.lg_dz': 'Zona de reposo',
  'drive.w_stop': 'Detenida', 'drive.w_fwd': 'Adelante', 'drive.w_back': 'Atrás',
  'drive.trip': 'Recorrido', 'drive.t_dist': 'Distancia', 'drive.t_run': 'En marcha',
  'drive.t_cap': 'Velocidad del robot · últimos 30 s', 'drive.t_stop': 'Detenido', 'drive.t_turn': 'Girando',
  'drive.h_passive': 'En este modo el mango no mueve el robot (solo se mide).', 'drive.h_measure': 'Solo medición',
}, {
  'drive.mode_label': 'Driving mode', 'drive.handle_live': 'Live handle',
  'drive.speed_help': 'Set the wheel speed in revolutions per minute (RPM). Useful to test the robot or to move at a steady speed.',
  'drive.lg_pos': 'Position', 'drive.lg_cmd': 'Speed', 'drive.lg_range': 'Range', 'drive.lg_dz': 'Rest zone',
  'drive.w_stop': 'Stopped', 'drive.w_fwd': 'Forward', 'drive.w_back': 'Back',
  'drive.trip': 'Trip', 'drive.t_dist': 'Distance', 'drive.t_run': 'Running',
  'drive.t_cap': 'Robot speed · last 30 s', 'drive.t_stop': 'Stopped', 'drive.t_turn': 'Turning',
  'drive.h_passive': 'In this mode the handle does not move the robot (measured only).', 'drive.h_measure': 'Measured only',
});

export const PRESETS = ['free_drive', 'drawing', 'numbers', 'colors', 'letters'];
const DRIVE_RATE_MS = 100;     // drive commands while a control is held (10 Hz)
const MOTION_DZ_DEG = 5;       // tilt ignored around the neutral position
const MOTION_STALE_MS = 400;   // no sensor data for this long => command 0

export function initDrive(app) {
  const { conn } = app;
  let driveCmd = null;
  let driveTimer = null;

  const sendDrive = () => { if (driveCmd) conn.send({ type: 'drive', ...driveCmd }); };
  const startDrive = (cmd) => {
    driveCmd = cmd; sendDrive();
    clearInterval(driveTimer);
    driveTimer = setInterval(sendDrive, DRIVE_RATE_MS);
  };
  const updateDrive = (cmd) => { driveCmd = cmd; };
  const stopDrive = () => {
    clearInterval(driveTimer); driveTimer = null;
    if (driveCmd) { driveCmd = null; conn.send({ type: 'drive', throttle: 0, turn: 0 }); }
  };
  conn.on('status', () => { stopSensors(); stopDrive(); });

  // "Movimiento" runs on the robot's joystick mode; the app feeds it from the
  // motion sensors instead of the on-screen stick.
  let motionSelected = false;
  let lastMode = null;
  const uiMode = () => (lastMode === 'joystick' && motionSelected ? 'motion' : lastMode);
  const applyMode = () => {
    const m = uiMode();
    $$('#modeSelect button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === m)));
    $$('.mode-panel').forEach((p) => { p.hidden = p.dataset.panel !== (m === 'test' ? 'idle' : m); });
    if (m === 'joystick') requestAnimationFrame(drawJoy);
    if (m === 'motion') requestAnimationFrame(drawMotion);
  };

  $$('#modeSelect button').forEach((b) => b.addEventListener('click', async () => {
    const want = b.dataset.mode;
    stopSensors(); stopDrive();
    motionSelected = want === 'motion';
    try {
      const a = await conn.request({ type: 'mode', value: want === 'motion' ? 'joystick' : want });
      if (!a.ok) { motionSelected = false; toast(app.errorText(a.error), 'warn'); }
    } catch { motionSelected = false; toast(t('err.no_connection'), 'bad'); }
    applyMode();
  }));

  const presetSel = $('#presetSelect');
  const fillPresets = () => {
    const p = app.settings().presets || {};
    const cur = conn.telemetry?.preset || presetSel.value;
    presetSel.replaceChildren(...PRESETS.map((name) => h('option', { value: name },
      p[name] != null ? `${t(`preset.${name}`)} · ${p[name]} %` : t(`preset.${name}`))));
    if (cur) presetSel.value = cur;
  };
  presetSel.addEventListener('change', async () => {
    try {
      const a = await conn.request({ type: 'preset', name: presetSel.value, phase: 'approach' });
      if (!a.ok) toast(app.errorText(a.error), 'warn');
    } catch { toast(t('err.no_connection'), 'bad'); }
  });
  conn.on('settings', fillPresets);

  $$('#assistSteer [data-steer]').forEach((btn) => {
    const dir = Number(btn.dataset.steer);
    holdButton(btn, () => startDrive({ throttle: 0, turn: dir }), stopDrive);
  });

  // ------------------------------------------------------- canvas helpers --
  const prepCanvas = (canvas, fallback) => {
    const dpr = window.devicePixelRatio || 1;
    const size = canvas.getBoundingClientRect().width || fallback;
    if (canvas.width !== Math.round(size * dpr)) { canvas.width = canvas.height = Math.round(size * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    return { g, size };
  };
  const chevron = (g, x, y, dx, dy, s) => {
    const px = -dy; const py = dx;
    g.beginPath();
    g.moveTo(x - dx * s + px * s, y - dy * s + py * s);
    g.lineTo(x, y);
    g.lineTo(x - dx * s - px * s, y - dy * s - py * s);
    g.stroke();
  };
  const drawPad = (canvas, fallback, x, y, active, dzFrac = 0) => {
    const { g, size } = prepCanvas(canvas, fallback);
    const r = size / 2; const kr = size * 0.16;
    g.fillStyle = cssVar('--surface-2', '#f3f3f1');
    g.beginPath(); g.arc(r, r, r - 1, 0, Math.PI * 2); g.fill();
    g.strokeStyle = cssVar('--line-strong', '#d6d4cf'); g.lineWidth = 1; g.stroke();
    g.strokeStyle = cssVar('--line', '#e8e7e4');
    g.beginPath(); g.moveTo(r, 16); g.lineTo(r, size - 16); g.moveTo(16, r); g.lineTo(size - 16, r); g.stroke();
    if (dzFrac > 0) { g.setLineDash([4, 4]); g.beginPath(); g.arc(r, r, (r - kr) * dzFrac + 2, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    g.strokeStyle = cssVar('--muted', '#76746f'); g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
    const e = size * 0.07; const s = size * 0.03;
    chevron(g, r, e, 0, -1, s); chevron(g, r, size - e, 0, 1, s); chevron(g, e, r, -1, 0, s); chevron(g, size - e, r, 1, 0, s);
    const kx = r + x * (r - kr); const ky = r + y * (r - kr);
    g.fillStyle = active ? cssVar('--accent-strong', '#4a6560') : cssVar('--accent', '#5e7c76');
    g.beginPath(); g.arc(kx, ky, kr, 0, Math.PI * 2); g.fill();
    g.strokeStyle = cssVar('--surface', '#fff'); g.lineWidth = 3; g.stroke();
  };

  // ---------------------------------------------------------------- joystick --
  const canvas = $('#joystick');
  let knob = { x: 0, y: 0 };
  let joyPointer = null;
  const drawJoy = () => drawPad(canvas, 300, knob.x, knob.y, joyPointer !== null);
  const joyFromEvent = (e) => {
    const rect = canvas.getBoundingClientRect();
    const r = rect.width / 2; const kr = rect.width * 0.16;
    let x = (e.clientX - rect.left - r) / (r - kr);
    let y = (e.clientY - rect.top - r) / (r - kr);
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    knob = { x, y };
    const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
    return { throttle: +dz(-y).toFixed(2), turn: +dz(x).toFixed(2) };
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (canvas.getAttribute('aria-disabled') === 'true' || !conn.isController) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    joyPointer = e.pointerId;
    startDrive(joyFromEvent(e)); drawJoy();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyPointer) return;
    updateDrive(joyFromEvent(e)); drawJoy();
  });
  const joyEnd = (e) => {
    if (e.pointerId !== joyPointer) return;
    joyPointer = null; knob = { x: 0, y: 0 }; stopDrive(); drawJoy();
  };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => canvas.addEventListener(ev, joyEnd));

  const ARROWS = { up: { throttle: 1, turn: 0 }, down: { throttle: -1, turn: 0 }, left: { throttle: 0, turn: -1 }, right: { throttle: 0, turn: 1 } };
  $$('#arrowPad [data-dir]').forEach((btn) => holdButton(btn, () => startDrive({ ...ARROWS[btn.dataset.dir] }), stopDrive));
  let useArrows = localStorage.getItem('arrows') === '1';
  const applyJoyStyle = () => {
    $('#joyWrap').hidden = useArrows; $('#arrowPad').hidden = !useArrows;
    $('#btnJoyStyle').textContent = useArrows ? t('drive.use_joystick') : t('drive.use_arrows');
    if (!useArrows) requestAnimationFrame(drawJoy);
  };
  $('#btnJoyStyle').addEventListener('click', () => { useArrows = !useArrows; localStorage.setItem('arrows', useArrows ? '1' : '0'); stopDrive(); applyJoyStyle(); });

  // ------------------------------------------------------- motion (sensors) --
  const mPad = $('#motionPad');
  const mStatus = $('#motionStatus');
  const mRange = $('#motionRange');
  const mTurn = $('#motionTurn');
  mRange.value = localStorage.getItem('motionRange') || '25';
  mTurn.checked = localStorage.getItem('motionTurn') !== '0';
  const motion = { on: false, zero: null, x: 0, y: 0, lastAt: 0, firstAt: 0, watchdog: null, sawData: false };
  const drawMotion = () => drawPad(mPad, 220, motion.x, motion.y, motion.on, MOTION_DZ_DEG / Number(mRange.value));
  const setMotionStatus = (key, live = false) => { mStatus.textContent = t(key); mStatus.classList.toggle('live', live); };
  const angleDiff = (a, b) => { let d = a - b; while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
  const shape = (deg) => {
    const range = Number(mRange.value);
    const m = Math.abs(deg);
    if (m <= MOTION_DZ_DEG) return 0;
    return Math.sign(deg) * Math.min(1, (m - MOTION_DZ_DEG) / (range - MOTION_DZ_DEG));
  };
  const unavailable = (key) => { const n = $('#motionUnavailable'); n.hidden = false; n.textContent = t(key); };

  function onOrientation(e) {
    if (!motion.on || e.beta === null || e.gamma === null) return;
    if (!motion.zero) motion.zero = { b: e.beta, g: e.gamma };
    if (!motion.sawData) { motion.sawData = true; setMotionStatus('motion.live', true); $('#motionCenter').disabled = false; }
    // Tilt forward (top of the phone away from the child) = forward.
    const fwd = shape(-angleDiff(e.beta, motion.zero.b));
    const side = mTurn.checked ? shape(angleDiff(e.gamma, motion.zero.g)) : 0;
    // Smoothed like the handle filter: spastic jerks become gentle moves.
    motion.y += 0.3 * (-fwd - motion.y);
    motion.x += 0.3 * (side - motion.x);
    motion.lastAt = Date.now();
    const cmd = { throttle: +(-motion.y).toFixed(2), turn: +motion.x.toFixed(2) };
    if (Math.abs(cmd.throttle) < 0.02) cmd.throttle = 0;
    if (Math.abs(cmd.turn) < 0.02) cmd.turn = 0;
    updateDrive(cmd);
    requestAnimationFrame(drawMotion);
  }

  async function startSensors() {
    if (!window.isSecureContext) { unavailable('motion.need_https'); return; }
    if (!('DeviceOrientationEvent' in window)) { unavailable('motion.no_sensor'); return; }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') { toast(t('motion.denied'), 'warn', 5000); return; }
      }
    } catch { toast(t('motion.denied'), 'warn', 5000); return; }
    motion.on = true; motion.zero = null; motion.x = 0; motion.y = 0; motion.sawData = false;
    motion.firstAt = Date.now(); motion.lastAt = 0;
    window.addEventListener('deviceorientation', onOrientation);
    startDrive({ throttle: 0, turn: 0 });
    setMotionStatus('motion.waiting');
    $('#motionStart').textContent = t('motion.stop');
    clearInterval(motion.watchdog);
    motion.watchdog = setInterval(() => {
      const now = Date.now();
      if (!motion.sawData && now - motion.firstAt > 2000) { stopSensors(); unavailable('motion.no_sensor'); return; }
      // Sensor went quiet: command zero (the robot also stops on stale commands).
      if (motion.sawData && now - motion.lastAt > MOTION_STALE_MS) { motion.x = 0; motion.y = 0; updateDrive({ throttle: 0, turn: 0 }); }
    }, 100);
    drawMotion();
  }

  function stopSensors() {
    if (!motion.on) return;
    motion.on = false;
    window.removeEventListener('deviceorientation', onOrientation);
    clearInterval(motion.watchdog);
    motion.x = 0; motion.y = 0;
    stopDrive();
    setMotionStatus('motion.off');
    $('#motionStart').textContent = t('motion.start');
    $('#motionCenter').disabled = true;
    drawMotion();
  }

  $('#motionStart').addEventListener('click', () => (motion.on ? stopSensors() : startSensors()));
  $('#motionCenter').addEventListener('click', () => { motion.zero = null; motion.x = 0; motion.y = 0; toast(t('motion.centered'), 'ok', 1500); });
  mRange.addEventListener('input', () => { $('#motionRangeOut').textContent = `${mRange.value}°`; localStorage.setItem('motionRange', mRange.value); drawMotion(); });
  mTurn.addEventListener('change', () => localStorage.setItem('motionTurn', mTurn.checked ? '1' : '0'));
  $('#motionRangeOut').textContent = `${mRange.value}°`;
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stopSensors(); stopDrive(); } });

  // ----------------------------------------------------------------- speed --
  const sL = $('#speedL'); const sR = $('#speedR'); const sync = $('#speedSync');
  const sendSpeed = throttle(() => {
    const l = Number(sL.value); const r = sync.checked ? l : Number(sR.value);
    conn.send({ type: 'speed', left_rpm: l, right_rpm: r, sync: sync.checked });
  }, 250);
  const speedUi = () => {
    $('#speedLOut').textContent = sL.value; $('#speedROut').textContent = sR.value;
    $('#speedRRow').hidden = sync.checked;
    $('#speedLLabel').textContent = sync.checked ? t('drive.target_rpm') : t('drive.target_rpm_l');
  };
  [sL, sR].forEach((s) => s.addEventListener('input', () => { speedUi(); sendSpeed(); }));
  sync.addEventListener('change', () => { speedUi(); sendSpeed(); });
  $('#speedZero').addEventListener('click', () => { sL.value = 0; sR.value = 0; speedUi(); sendSpeed(); });

  // ------------------------------------------------------------- telemetry --
  // Handle dial: a 270° arc like the real lever. Rest is at the top; forward
  // turns clockwise. Needle = handle position, grey band = dead zone, light
  // band = range reached, accent arc = speed command sent to the wheels.
  const dial = $('#handleDial');
  const C = 110; const R = 80; const HALF = 135;
  const pt = (deg, r = R) => { const a = ((deg - 90) * Math.PI) / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
  const arc = (a, b, r = R) => {
    if (Math.abs(b - a) < 0.5) return '';
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const [x1, y1] = pt(lo, r); const [x2, y2] = pt(hi, r);
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${hi - lo > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };
  dial.querySelector('.d-track').setAttribute('d', arc(-HALF, HALF));
  const rom = { min: 0, max: 0, moves: 0, zone: 0, activeMs: 0, lastT: 0 };
  const resetRom = () => { Object.assign(rom, { min: 0, max: 0, moves: 0, zone: 0, activeMs: 0, lastT: 0 }); };
  $('#dReset').addEventListener('click', () => { resetRom(); trip.runMs = 0; trip.pts.length = 0; });
  const wheel = (el, w, pwmMax) => {
    el.querySelector('.num').textContent = fmt.num(w.rpm, 0);
    el.querySelector('.pwm').textContent = w.pwm;
    el.querySelector('.rev').textContent = fmt.num(w.rev, 1);
    // Bar grows from the center: right = forward, left = backward.
    const fill = el.querySelector('.bar-fill');
    fill.style.width = `${Math.min(50, (Math.abs(w.pwm) / (pwmMax || 255)) * 50)}%`;
    fill.classList.toggle('rev', w.pwm < 0);
    const d = w.pwm > 0 ? 'fwd' : w.pwm < 0 ? 'back' : 'stop';
    const dirEl = el.querySelector('.wheel-dir');
    if (dirEl.dataset.d !== d || dirEl.dataset.lang !== t('drive.w_stop')) {
      dirEl.dataset.d = d; dirEl.dataset.lang = t('drive.w_stop');
      dirEl.className = `wheel-dir ${d}`;
      dirEl.innerHTML = `${d === 'stop' ? '' : icon(d === 'fwd' ? 'up' : 'down', 14)}<span>${t(`drive.w_${d}`)}</span>`;
    }
  };

  conn.on('telemetry', (tel) => {
    const s = app.settings();
    if (tel.mode !== lastMode) {
      lastMode = tel.mode;
      if (tel.mode !== 'joystick') { motionSelected = false; stopSensors(); }
      stopDrive();
      if (tel.mode !== 'speed') { sL.value = 0; sR.value = 0; speedUi(); }
      applyMode();
    }
    if (document.activeElement !== presetSel && presetSel.value !== tel.preset) presetSel.value = tel.preset;
    if (app.current !== 'drive') return;

    const center = s.handle_center || 2048;
    const dzFrac = Math.min(1, (s.dead_zone || 0) / Math.max(1, center));
    const f = tel.handle.filtered;
    const pos = Math.max(-1, Math.min(1, tel.handle.pos));
    const half = (s.handle_angle_deg || 270) / 2;
    // range of motion / movements / active time while this screen is open
    const now = performance.now();
    if (rom.lastT && tel.handle.norm !== 0) rom.activeMs += Math.min(500, now - rom.lastT);
    rom.lastT = now;
    rom.min = Math.min(rom.min, pos); rom.max = Math.max(rom.max, pos);
    const th = s.rep_threshold || 0.15;
    const z = pos > th ? 1 : pos < -th ? -1 : Math.abs(pos) < th / 2 ? 0 : rom.zone;
    if (z !== rom.zone) { if (rom.zone === 0 && z !== 0) rom.moves++; rom.zone = z; }

    dial.querySelector('.d-dz').setAttribute('d', arc(-dzFrac * HALF, dzFrac * HALF, R));
    dial.querySelector('.d-range').setAttribute('d', arc(rom.min * HALF, rom.max * HALF, R));
    dial.querySelector('.d-cmd').setAttribute('d', arc(0, f * HALF, R - 16));
    const [nx, ny] = pt(pos * HALF, R - 6);
    const needle = dial.querySelector('.d-needle');
    needle.setAttribute('x2', nx.toFixed(1)); needle.setAttribute('y2', ny.toFixed(1));

    const pct = Math.round(Math.abs(f) * 100);
    const passive = tel.mode !== 'handle';    // handle only measured in other modes
    $('.handle-card').classList.toggle('passive', passive);
    const dir = $('#dDir');
    dir.textContent = passive ? t('drive.h_measure') : pct < 2 ? t('drive.rest') : `${t(f > 0 ? 'drive.fwd' : 'drive.back')} ${pct} %`;
    dir.classList.toggle('moving', !passive && pct >= 2);
    $('#dPct').textContent = `${f < -0.02 ? '−' : ''}${pct} %`;
    $('#dDegBig').textContent = `${fmt.num(tel.handle.deg, 0)}°`;
    const hasRom = rom.max - rom.min > 0.01;
    $('#dRom').textContent = hasRom ? `${Math.round((rom.max - rom.min) * half)}°` : '—';
    $('#dRomSpan').textContent = hasRom ? `${Math.round(rom.min * half)}° … ${Math.round(rom.max * half)}°` : '';
    $('#dMoves').textContent = rom.moves;
    const sec = Math.floor(rom.activeMs / 1000);
    $('#dActive').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    $('#dRaw').textContent = tel.handle.raw;
    // Ready line: tells the therapist whether Start will be accepted.
    const atRest = Math.abs(pos) <= dzFrac;
    const ready = $('#dReady');
    const state = tel.handle.fault ? 'bad' : passive ? 'passive' : tel.enabled ? 'drive' : atRest ? 'ok' : 'warn';
    ready.className = `mango-ready ${state}`;
    ready.textContent = t({ bad: 'drive.h_fault', drive: 'drive.h_driving', passive: 'drive.h_passive', ok: 'drive.h_ready', warn: 'drive.h_release' }[state]);
    $('#dHandleFault').hidden = !tel.handle.fault;

    wheel($('#wheelL'), tel.left, s.pwm_max);
    wheel($('#wheelR'), tel.right, s.pwm_max);
    $('#dDist').textContent = fmt.num(tel.distance_cm, 0);
    updateTrip(tel, s);

    const assisted = s.steering === 'assisted';
    $('#assistSteer').hidden = !assisted; $('#assistHint').hidden = !assisted;
  });

  // ------------------------------------------------------------ trip card --
  // Robot speed from the wheel RPM (cm/s), direction, distance, time running
  // and a 30-second speed trace.
  const trip = { pts: [], runMs: 0, lastT: 0, drawn: 0 };
  function updateTrip(tel, s) {
    const circ = Math.PI * ((s.wheel_diameter_mm || 65) / 10);     // cm per turn
    const rl = tel.left.rpm; const rr = tel.right.rpm;
    const v = ((rl + rr) / 2) * circ / 60;                            // cm/s, signed
    const now = performance.now() / 1000;
    if (trip.lastT && tel.enabled) trip.runMs += Math.min(0.5, now - trip.lastT) * 1000;
    trip.lastT = now;
    $('#tSpeed').textContent = fmt.num(Math.abs(v), Math.abs(v) < 10 ? 1 : 0);
    const turning = Math.abs(rl - rr) > 8 && Math.abs(rl) + Math.abs(rr) > 4;
    const dirKey = Math.abs(v) < 0.5 && !turning ? 'drive.t_stop' : turning && Math.abs(v) < 2 ? 'drive.t_turn' : v > 0 ? 'drive.w_fwd' : 'drive.w_back';
    const chip = $('#tDir'); chip.textContent = t(dirKey); chip.classList.toggle('moving', dirKey !== 'drive.t_stop');
    $('#tDist').textContent = `${fmt.num(tel.distance_cm, 0)} cm`;
    const sec = Math.floor(trip.runMs / 1000);
    $('#tRun').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const vmax = ((s.rpm_max || 120) * circ) / 60;
    trip.pts.push({ t: now, v: v / vmax });
    while (trip.pts.length && now - trip.pts[0].t > 31) trip.pts.shift();
    if (now - trip.drawn > 0.2) { trip.drawn = now; drawTrip(); }
  }
  const drawTrip = () => drawSpark($('#tSpark'), trip.pts, { color: cssVar('--accent', '#5e7c76') });

  conn.on('settings', (st) => {
    const lim = st.rpm_max || 120;
    [sL, sR].forEach((r) => { r.min = -lim; r.max = lim; });
  });

  const redraw = () => { requestAnimationFrame(drawJoy); requestAnimationFrame(drawMotion); requestAnimationFrame(drawTrip); };
  const relabel = () => {
    fillPresets(); applyJoyStyle(); speedUi();
    setMotionStatus(motion.on ? (motion.sawData ? 'motion.live' : 'motion.waiting') : 'motion.off', motion.on && motion.sawData);
    $('#motionStart').textContent = t(motion.on ? 'motion.stop' : 'motion.start');
  };
  app.register('drive', { show: () => { relabel(); redraw(); }, hide: () => { stopSensors(); stopDrive(); }, relabel });
  window.addEventListener('resize', redraw);
  onThemeChange(redraw);
  relabel();
}
