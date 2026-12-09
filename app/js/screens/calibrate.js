// Calibration & test: handle center (3 s at rest), counts-per-revolution
// wizard (spin a wheel N turns by hand) and individual motor test.
import { $, toast, throttle, fmt } from '../ui.js';
import { t, addStrings } from '../i18n.js';

addStrings({
  'cal.lead': 'Tres pasos con el robot encendido. Para la prueba de motores, levanta las ruedas del piso.',
  'cal.s1': 'Centro', 'cal.s2': 'Pulsos', 'cal.s3': 'Motores',
  'cal.s1_title': 'Centro del mango', 'cal.s1_sub': 'El robot mide 3 segundos con el mango quieto.',
  'cal.s2_title': 'Pulsos por vuelta de rueda', 'cal.s2_sub': 'Gira una rueda a mano y el robot cuenta los pulsos.',
  'cal.s3_title': 'Prueba de motores', 'cal.s3_sub': 'Revisa que cada rueda gire hacia adelante.',
  'cal.st_todo': 'Pendiente', 'cal.st_run': 'En curso', 'cal.st_done': 'Listo', 'cal.st_result': 'Por guardar',
  'cal.measuring': 'Midiendo… no toques el mango.',
  'cal.turns_progress': 'Aprox. {n} de {t} vueltas',
  'cal.counting': 'Contando… gira la rueda a mano.',
  'cal.less': 'Menos vueltas', 'cal.more': 'Más vueltas', 'cal.per_rev': 'por vuelta',
}, {
  'cal.lead': 'Three steps with the robot on. For the motor test, lift the wheels off the floor.',
  'cal.s1': 'Center', 'cal.s2': 'Counts', 'cal.s3': 'Motors',
  'cal.s1_title': 'Handle center', 'cal.s1_sub': 'The robot measures for 3 seconds with the handle still.',
  'cal.s2_title': 'Counts per wheel revolution', 'cal.s2_sub': 'Turn one wheel by hand and the robot counts the pulses.',
  'cal.s3_title': 'Motor test', 'cal.s3_sub': 'Check that each wheel turns forward.',
  'cal.st_todo': 'To do', 'cal.st_run': 'In progress', 'cal.st_done': 'Done', 'cal.st_result': 'Not saved yet',
  'cal.measuring': 'Measuring… do not touch the handle.',
  'cal.turns_progress': 'About {n} of {t} turns',
  'cal.counting': 'Counting… turn the wheel by hand.',
  'cal.less': 'Fewer turns', 'cal.more': 'More turns', 'cal.per_rev': 'per turn',
});

const ADC_MAX = 4095;

export function initCalibrate(app) {
  const { conn } = app;
  let cprResult = null;

  // ------------------------------------------------------------ step states --
  // todo | run | result | done. Shown on each card and in the top stepper
  // (always with text, never by color alone).
  const state = { 1: 'todo', 2: 'todo', 3: 'todo' };
  const STATE_KEY = { todo: 'cal.st_todo', run: 'cal.st_run', result: 'cal.st_result', done: 'cal.st_done' };
  const paintSteps = () => {
    for (const n of [1, 2, 3]) {
      const card = $(`#calStep${n}`);
      card.dataset.state = state[n];
      card.querySelector('.cal-state').textContent = t(STATE_KEY[state[n]]);
      const item = $(`#calStepper [data-step="${n}"]`);
      item.dataset.state = state[n];
      item.setAttribute('aria-label', `${n}. ${t(`cal.s${n}_title`)}: ${t(STATE_KEY[state[n]])}`);
    }
  };
  const setStep = (n, st) => { if (state[n] !== st) { state[n] = st; paintSteps(); } };
  document.querySelectorAll('#calStepper [data-step]').forEach((b) => b.addEventListener('click', () => {
    $(`#calStep${b.dataset.step}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  // Turns: - / + buttons around the number field.
  const turnsEl = $('#calTurns');
  const turns = () => Math.min(50, Math.max(1, Math.round(Number(turnsEl.value) || 10)));
  const bump = (d) => { turnsEl.value = Math.min(50, Math.max(1, turns() + d)); };
  $('#calTurnsDec').addEventListener('click', () => bump(-1));
  $('#calTurnsInc').addEventListener('click', () => bump(1));
  const labelTurns = () => {
    $('#calTurnsDec').setAttribute('aria-label', t('cal.less'));
    $('#calTurnsInc').setAttribute('aria-label', t('cal.more'));
  };
  labelTurns(); paintSteps();

  const showResult = (el, text, ok) => { el.textContent = text; el.className = `result ${ok ? 'ok' : 'bad'}`; el.hidden = false; };
  const req = async (msg) => {
    try {
      const a = await conn.request(msg);
      if (!a.ok) toast(app.errorText(a.error), 'warn', 5000);
      return a;
    } catch { toast(t('err.no_connection'), 'bad'); return { ok: false }; }
  };

  // ----------------------------------------------------------- handle center --
  $('#calCenter').addEventListener('click', async () => {
    $('#calCenterResult').hidden = true;
    const a = await req({ type: 'calibrate', what: 'handle_center' });
    if (a.ok) { $('#calCenterProgress').hidden = false; setStep(1, 'run'); }
  });
  conn.on('event:calibration', (e) => {
    if (e.what !== 'handle_center') return;
    $('#calCenterProgress').hidden = true;
    showResult($('#calCenterResult'), e.ok ? t('cal.center_ok', { c: e.center }) : t(`cal.center_${e.error || 'fail'}`), e.ok);
    setStep(1, e.ok ? 'done' : 'todo');
  });

  // --------------------------------------------------------- counts per rev --
  $('#calCprStart').addEventListener('click', async () => {
    $('#calCprResult').hidden = true; $('#calCprSave').hidden = true; cprResult = null;
    const a = await req({ type: 'calibrate', what: 'counts_per_rev', action: 'start' });
    if (a.ok) {
      app.setLocked($('#calCprFinish'), false); setStep(2, 'run');
      $('#calCprTrack').hidden = false; trackCpr(0, 0);
    }
  });
  $('#calCprFinish').addEventListener('click', async () => {
    const a = await req({ type: 'calibrate', what: 'counts_per_rev', action: 'finish', turns: turns() });
    app.setLocked($('#calCprFinish'), true);
    $('#calCprTrack').hidden = true;
    if (!a.ok) { setStep(2, 'todo'); return; }
    setStep(2, 'result');
    cprResult = a.cpr;
    const cur = app.settings().counts_per_rev;
    const diff = cur ? ((a.cpr - cur) / cur) * 100 : 0;
    showResult($('#calCprResult'), t('cal.cpr_result', { cpr: a.cpr, l: a.left_cpr, r: a.right_cpr, diff: fmt.num(diff, 1) }), true);
    $('#calCprSave').hidden = false;
  });
  $('#calCprSave').addEventListener('click', async () => {
    if (!cprResult || !await app.ensureAuth()) return;
    const a = await req({ type: 'set_settings', settings: { counts_per_rev: cprResult } });
    if (a.ok) { toast(t('cal.saved'), 'ok'); $('#calCprSave').hidden = true; setStep(2, 'done'); }
    else if (a.error === 'pin_required') conn.authedPin = null;
  });
  app.setLocked($('#calCprFinish'), true);
  // Rough progress toward the requested turns, using the configured value.
  function trackCpr(l, r) {
    const cpr = Number(app.settings().counts_per_rev) || 0;
    const fill = $('#calCprTrack .bar-fill');
    if (!cpr) { fill.style.width = '0%'; $('#calCprTrackText').textContent = t('cal.counting'); return; }
    const n = Math.max(Math.abs(l), Math.abs(r)) / cpr;
    fill.style.width = `${Math.min(100, (n / turns()) * 100)}%`;
    $('#calCprTrackText').textContent = t('cal.turns_progress', { n: fmt.num(n, 1), t: turns() });
  }

  // ------------------------------------------------------------- motor test --
  $('#calTestMode').addEventListener('click', () => req({ type: 'mode', value: 'test' }));
  const sendTest = (side, el) => throttle(() => conn.send({ type: 'motor_test', side, pwm: Number(el.value) }), 150);
  const tl = $('#testL'); const tr = $('#testR');
  const sendL = sendTest('left', tl); const sendR = sendTest('right', tr);
  tl.addEventListener('input', () => { $('#testLOut').textContent = tl.value; sendL(); });
  tr.addEventListener('input', () => { $('#testROut').textContent = tr.value; sendR(); });
  $('#testZero').addEventListener('click', () => {
    tl.value = 0; tr.value = 0; $('#testLOut').textContent = 0; $('#testROut').textContent = 0;
    conn.send({ type: 'motor_test', side: 'both', pwm: 0 });
  });

  // -------------------------------------------------------------- telemetry --
  conn.on('telemetry', (tel) => {
    if (tel.mode !== 'test' && (tl.value !== '0' || tr.value !== '0')) {
      tl.value = 0; tr.value = 0; $('#testLOut').textContent = 0; $('#testROut').textContent = 0;
    }
    if (app.current !== 'calibrate') return;
    $('#calRaw').textContent = tel.handle.raw;
    $('#calMeterRaw').style.left = `${Math.min(100, Math.max(0, (tel.handle.raw / ADC_MAX) * 100))}%`;
    const cal = tel.cal;
    if (cal?.what === 'handle_center') {
      $('#calCenterProgress').hidden = false;
      $('#calCenterProgress .bar-fill').style.width = `${cal.progress * 100}%`;
    }
    if (cal?.what === 'counts_per_rev') {
      $('#calCprL').textContent = cal.left; $('#calCprR').textContent = cal.right;
      if (state[2] !== 'run') setStep(2, 'run');
      $('#calCprTrack').hidden = false; trackCpr(cal.left, cal.right);
      if ($('#calCprFinish').dataset.locked === '1') app.setLocked($('#calCprFinish'), false);
    }
    const row = (p, w) => {
      $(`#t${p}pwm`).textContent = w.pwm; $(`#t${p}rpm`).textContent = fmt.num(w.rpm, 1);
      $(`#t${p}cnt`).textContent = w.counts; $(`#t${p}rev`).textContent = fmt.num(w.rev, 2);
    };
    row('L', tel.left); row('R', tel.right);
    $('#calTestMode').textContent = tel.mode === 'test' ? t('cal.test_active') : t('cal.test_enter');
    $('#calTestMode').classList.toggle('is-active', tel.mode === 'test');
    const moved = tel.mode === 'test' && (Math.abs(tel.left.rpm) > 1 || Math.abs(tel.right.rpm) > 1);
    if (moved) setStep(3, 'done');
    else if (tel.mode === 'test' && state[3] === 'todo') setStep(3, 'run');
    else if (tel.mode !== 'test' && state[3] === 'run') setStep(3, 'todo');
  });

  const showSettings = () => {
    const s = app.settings();
    $('#calCenterVal').textContent = s.handle_center ?? '—';
    const cm = $('#calMeterCenter');
    cm.hidden = s.handle_center == null;
    if (s.handle_center != null) cm.style.left = `${(s.handle_center / ADC_MAX) * 100}%`;
    $('#calCprCur').textContent = s.counts_per_rev ?? '—';
    [tl, tr].forEach((r) => { r.min = -(s.pwm_max || 150); r.max = s.pwm_max || 150; });
  };
  conn.on('settings', showSettings);
  app.register('calibrate', { show: showSettings, relabel: () => { showSettings(); paintSteps(); labelTurns(); } });
}
