// Activities: the clinical stations from v1 as child-facing screens.
// Every activity sets the robot's preset (speed cap) and Handle mode, then
// shows big, friendly visuals. Feedback is always positive: celebrations on
// success, encouragement while practising, never anything punishing.
import { $, h, toast } from '../ui.js';
import { t, getLang, addStrings } from '../i18n.js';
import * as audio from '../audio.js';
import { PRESETS } from './drive.js';
import { icon, shape } from '../icons.js';

addStrings({
  'act.stat_time': 'Tiempo', 'act.stat_dist': 'Distancia', 'act.stat_moves': 'Movimientos',
  'act.group_label': 'Grupo', 'act.stars_of': '{n} de {total} estrellas', 'act.slow_badge': 'Despacio',
  'act.hint_start': 'Presiona Iniciar cuando el niño esté listo.',
  'act.start_cta': 'Empezar', 'act.round_count': 'Rondas: {n}',
}, {
  'act.stat_time': 'Time', 'act.stat_dist': 'Distance', 'act.stat_moves': 'Moves',
  'act.group_label': 'Group', 'act.stars_of': '{n} of {total} stars', 'act.slow_badge': 'Slow',
  'act.hint_start': 'Press Start when the child is ready.',
  'act.start_cta': 'Start', 'act.round_count': 'Rounds: {n}',
});

const ICONS = { free_drive: 'car', drawing: 'pen', numbers: 'hash', colors: 'drop', letters: 'letters' };
const ico = (name, size = 22) => h('span', { class: 'ico', 'aria-hidden': 'true', html: icon(name, size) });
const GROUPS = { A: [0, 3], B: [4, 7], C: [8, 9] };
// Real mat colors + a distinct shape each, so color-blind children (and
// therapists) can match by shape too.
const COLORS = [
  { id: 'red', hex: '#D1453B', shape: 'circle' },
  { id: 'blue', hex: '#2F6DB5', shape: 'square' },
  { id: 'green', hex: '#3A8F5C', shape: 'triangle' },
  { id: 'yellow', hex: '#E8B820', shape: 'star' },
];

const pick = (arr, not) => {
  const options = arr.length > 1 ? arr.filter((x) => x !== not) : arr;
  return options[Math.floor(Math.random() * options.length)];
};
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const speechLang = () => (getLang() === 'es' ? 'es-MX' : 'en-US');
const GROUP_OF = [['move', ['free_drive', 'drawing']], ['learn', ['numbers', 'colors', 'letters']]];
const ROUND = 5;               // stars per round
// Stars earned today per activity (device-local counters, no patient data).
const todayKey = () => `stars:${new Date().toISOString().slice(0, 10)}`;
const getStars = () => { try { return JSON.parse(localStorage.getItem(todayKey())) || {}; } catch { return {}; } };
const addStar = (name) => { const s = getStars(); s[name] = (s[name] || 0) + 1; localStorage.setItem(todayKey(), JSON.stringify(s)); };

export function initActivities(app) {
  const { conn } = app;
  const body = $('#stageBody');
  const controls = $('#stageControls');
  let current = null;       // running activity instance
  let currentName = null;   // its preset name
  let earned = 0;           // stars in the current round
  let rounds = 0;           // rounds completed since the activity opened
  const starBar = $('#stageStars');
  function drawStars(popLast = false) {
    starBar.replaceChildren(h('span', { class: 'sr-only' }, t('act.stars_of', { n: earned, total: ROUND })),
      h('span', { class: 's-track', 'aria-hidden': 'true' },
        ...range(1, ROUND).map((i) => h('span', {
          class: `s-slot${i <= earned ? ' on' : ''}${popLast && i === earned ? ' new' : ''}`, html: icon('star', 30),
        }))),
      ...(rounds ? [h('span', { class: 's-rounds' }, t('act.round_count', { n: rounds }))] : []));
  }

  // Inline hint (instead of a toast that would cover the big buttons).
  const hint = $('#stageHint');
  const syncHint = () => {
    if (!hint) return;
    const show = conn.isOpen && conn.isController && !conn.telemetry?.enabled;
    hint.hidden = !show;
    if (show) hint.replaceChildren(ico('play', 16), h('span', {}, t('act.hint_start')));
  };
  conn.on('telemetry', () => { if (current) syncHint(); });
  conn.on('status', syncHint); conn.on('control', syncHint);

  // ----------------------------------------------------------- card grid --
  const card = (name, p, stars) => h('button', {
    class: `activity-card ac-${name}`, type: 'button', onclick: () => open(name),
  },
  h('span', { class: 'a-top' },
    h('span', { class: 'a-icon ico', 'aria-hidden': 'true', html: icon(ICONS[name], 28) }),
    h('span', { class: 'a-go ico', 'aria-hidden': 'true', html: icon('chevron', 18) })),
  h('span', { class: 'a-name' }, t(`preset.${name}`)),
  h('span', { class: 'a-meta' }, t(`act.desc_${name}`)),
  h('span', { class: 'a-chips' },
    h('span', { class: 'chip' }, t(`act.skill_${name}`)),
    p[name] != null ? h('span', { class: 'chip' }, ico('gauge', 14), `${p[name]} %`) : null,
    stars[name] ? h('span', { class: 'chip chip-star' }, ico('star', 14), String(stars[name])) : null));

  const readiness = () => {
    if (!conn.isOpen) return null;   // the connection banner above already says it
    if (!conn.isController) return h('div', { class: 'act-ready' }, ico('eye', 20), h('span', {}, t('act.viewer')));
    return h('div', { class: 'act-ready ok' }, ico('check', 20), h('span', {}, t('act.ready')));
  };

  const renderGrid = () => {
    const p = app.settings().presets || {};
    const stars = getStars();
    const total = Object.values(stars).reduce((a, b) => a + b, 0);
    $('#activityGrid').replaceChildren(
      h('div', { class: 'act-head' }, readiness(),
        h('div', { class: 'act-today' }, h('span', { class: 'big-star ico', 'aria-hidden': 'true', html: icon('star', 22) }),
          h('span', {}, h('b', {}, String(total)), ' ', t('act.today_stars')))),
      ...GROUP_OF.map(([g, names]) => h('section', { class: 'act-group' },
        h('h2', { class: 'act-group-title' }, t(`act.group_${g}`)),
        h('div', { class: 'act-cards' }, names.filter((n) => PRESETS.includes(n)).map((n) => card(n, p, stars))))));
  };

  // ------------------------------------------------------------- stage --
  async function open(name) {
    audio.unlockAudio();
    if (conn.isController) {
      try {
        await conn.request({ type: 'preset', name, phase: 'approach' });
        if (conn.telemetry?.mode !== 'handle') await conn.request({ type: 'mode', value: 'handle' });
      } catch { toast(t('err.no_connection'), 'bad'); }
    }
    current?.stop();
    body.replaceChildren(); controls.replaceChildren();
    currentName = name; earned = 0; rounds = 0; drawStars();
    body.className = `stage-body sb-${name}`;
    const activity = ACTIVITIES[name]();
    current = activity;          // must exist before the stage's show() hook runs
    app.go('stage');
    current = activity;
    $('#stageTitle').replaceChildren(ico(ICONS[name]), t(`preset.${name}`));
    current.start();
    syncHint();
  }

  function close() {
    current?.stop(); current = null;
    app.go('activities');
  }
  $('#stageBack').addEventListener('click', close);

  const syncToggles = () => {
    $('#stageSound').setAttribute('aria-pressed', String(audio.prefs.sound));
    $('#stageVoice').setAttribute('aria-pressed', String(audio.prefs.voice));
    $('#stageSound').innerHTML = icon(audio.prefs.sound ? 'sound' : 'mute');
    $('#stageSound').setAttribute('aria-label', t('act.sound'));
    $('#stageVoice').setAttribute('aria-label', t('act.voice'));
  };
  $('#stageSound').addEventListener('click', () => { audio.setSound(!audio.prefs.sound); syncToggles(); });
  $('#stageVoice').addEventListener('click', () => { audio.setVoice(!audio.prefs.voice); syncToggles(); });
  syncToggles();

  // --------------------------------------------------------- celebration --
  let celebrating = false;
  function celebrate(after) {
    if (celebrating) return;
    celebrating = true;
    // Each success is a star; 5 stars complete a round (bigger party, then reset).
    earned += 1; if (currentName) addStar(currentName);
    const roundDone = earned >= ROUND;
    drawStars(true);
    const msgs = t('act.cheers').split('|');
    const msg = roundDone ? t('act.round_done') : msgs[Math.floor(Math.random() * msgs.length)];
    $('#celebrationText').textContent = msg;
    const cel = $('#celebration');
    cel.classList.toggle('round', roundDone);
    $('#celebrationStars').replaceChildren(...(roundDone ? range(1, ROUND).map((i) => h('span', {
      class: 'c-star', style: `--i:${i}`, html: icon('star', 34),
    })) : []));
    cel.hidden = false;
    audio.success();
    setTimeout(() => audio.speak(msg, speechLang()), 500);
    confetti($('#confetti'), roundDone ? 3000 : 1800, roundDone ? 220 : 140);
    setTimeout(() => {
      cel.hidden = true; celebrating = false;
      if (roundDone) { earned = 0; rounds += 1; drawStars(); }
      after?.();
    }, roundDone ? 3400 : 2300);
  }

  const btn = (label, cls, onclick, extra = {}, iconName = null) => h('button', { class: `btn ${cls}`, type: 'button', onclick, ...extra }, iconName ? ico(iconName, 20) : null, label);

  // Repeating announcer: calls fn now and every repeat_s seconds.
  function repeater(fn) {
    let timer = null;
    const restart = () => {
      clearInterval(timer);
      fn();
      timer = setInterval(fn, (app.settings().repeat_s || 5) * 1000);
    };
    return { restart, stop: () => clearInterval(timer) };
  }

  // ------------------------------------------------------- activities --
  const ACTIVITIES = {
    numbers() {
      let group = localStorage.getItem('numGroup') || 'A';
      let n = null;
      const groupBtns = Object.keys(GROUPS).map((g) => h('button', {
        type: 'button', class: 'gp-btn', onclick: () => { group = g; localStorage.setItem('numGroup', g); next(); },
      }, h('b', {}, g), h('span', {}, `${GROUPS[g][0]}–${GROUPS[g][1]}`)));
      const num = h('div', { class: 'big-number', 'aria-live': 'polite' });
      const dots = h('div', { class: 'dots', 'aria-hidden': 'true' });
      const say = () => {
        audio.beeps(n);
        setTimeout(() => audio.speak(t('act.say_number', { n }), speechLang()), Math.max(1, n) * 380 + 250);
      };
      const rep = repeater(say);
      function next() {
        n = pick(range(...GROUPS[group]), n);
        num.textContent = n;
        replay(num);
        dots.replaceChildren(...range(1, n).map((i) => h('i', { style: `--i:${i}` })));
        dots.classList.toggle('none', n === 0);
        groupBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(GROUPS)[i] === group)));
        rep.restart();
      }
      return {
        start() {
          body.append(
            h('div', { class: 'group-pick', role: 'group', 'aria-label': t('act.group_label') }, h('span', { class: 'gp-label' }, t('act.group_label')), groupBtns),
            h('p', { class: 'cheer' }, t('act.go_number')),
            h('div', { class: 'num-stage' }, h('div', { class: 'num-disc' }, num), dots));
          controls.append(btn(t('act.repeat'), 'btn-ghost', say, {}, 'repeat'), btn(t('act.another'), 'btn-ghost', next, {}, 'skip'),
            btn(t('act.reached'), 'btn-reached', () => { rep.stop(); celebrate(next); }, {}, 'check'));
          next();
        },
        stop: () => rep.stop(),
      };
    },

    colors() {
      let color = null; let near = false;
      const box = h('div', { class: 'color-target' }, h('span', { class: 'shape', 'aria-hidden': 'true' }),
        h('span', { class: 'near-badge' }, ico('slow', 18), t('act.slow_badge')));
      const name = h('div', { class: 'color-name', 'aria-live': 'polite' });
      const mat = h('div', { class: 'mat', role: 'img', 'aria-label': t('act.mat') }, COLORS.map((c) => h('span', {
        class: 'mat-tile', 'data-c': c.id, style: `--c:${c.hex}`, title: t(`color.${c.id}`), html: shape(c.shape, 22),
      })));
      const nearBtn = btn(t('act.near'), 'btn-near', () => setNear(!near), { 'aria-pressed': 'false' }, 'slow');
      const say = () => { audio.chime(); setTimeout(() => audio.speak(t('act.say_color', { c: t(`color.${color.id}`) }), speechLang()), 300); };
      const rep = repeater(say);
      function setNear(v) {
        near = v;
        nearBtn.setAttribute('aria-pressed', String(v));
        box.classList.toggle('is-near', v);
        // Near the target the robot slows to the "on target" cap (default 30 %).
        if (conn.isController) conn.send({ type: 'preset', name: 'colors', phase: v ? 'target' : 'approach' });
      }
      function next() {
        color = pick(COLORS, color);
        box.style.setProperty('--c', color.hex);
        box.firstChild.innerHTML = shape(color.shape, 120);
        replay(box);
        name.replaceChildren(h('span', { class: 'ico', 'aria-hidden': 'true', style: `color:${color.hex}`, html: shape(color.shape, 40) }), t(`color.${color.id}`));
        mat.querySelectorAll('.mat-tile').forEach((el) => el.classList.toggle('on', el.dataset.c === color.id));
        setNear(false);
        rep.restart();
      }
      return {
        start() {
          body.append(h('p', { class: 'cheer' }, t('act.go_color')), box,
            h('div', { class: 'color-info' }, name, h('div', { class: 'mat-wrap' }, h('span', { class: 'mat-label' }, t('act.mat')), mat)));
          controls.append(btn(t('act.repeat'), 'btn-ghost', say, {}, 'repeat'), nearBtn,
            btn(t('act.reached'), 'btn-reached', () => { rep.stop(); celebrate(next); }, {}, 'check'));
          next();
        },
        stop() { rep.stop(); if (near) setNear(false); },
      };
    },

    letters() {
      let word = null;
      const words = () => (app.settings().words || 'MA,ME,MI,MO,MU').split(',').map((w) => w.trim()).filter(Boolean);
      const big = h('div', { class: 'big-word', 'aria-live': 'polite' });
      const say = () => { audio.chime(); setTimeout(() => audio.speak(word.toLowerCase(), speechLang()), 300); };
      const rep = repeater(say);
      function next() {
        word = pick(words(), word);
        big.setAttribute('aria-label', word);
        big.replaceChildren(...[...word].map((ch, i) => h('span', { class: 'lt', style: `--i:${i}`, 'aria-hidden': 'true' }, ch)));
        rep.restart();
      }
      return {
        start() {
          body.append(h('p', { class: 'cheer' }, t('act.go_letters')), big);
          controls.append(btn(t('act.repeat'), 'btn-ghost', say, {}, 'repeat'), btn(t('act.another'), 'btn-ghost', next, {}, 'skip'),
            btn(t('act.reached'), 'btn-reached', () => { rep.stop(); celebrate(next); }, {}, 'check'));
          next();
        },
        stop: () => rep.stop(),
      };
    },

    free_drive: () => freePlay('free_drive'),
    drawing: () => freePlay('drawing'),
  };

  // Free drive / drawing: live visual biofeedback + gentle encouragement.
  function freePlay(kind) {
    const car = h('div', { class: 'car', 'aria-hidden': 'true', html: icon(kind === 'drawing' ? 'pen' : 'car', 40) });
    const viz = h('div', { class: 'drive-viz', 'aria-hidden': 'true' },
      h('span', { class: 'dv-end dv-l', html: icon('left', 22) }), h('span', { class: 'dv-rest' }), h('span', { class: 'dv-home' }),
      h('span', { class: 'dv-end dv-r', html: icon('right', 22) }), car);
    const cheer = h('div', { class: 'cheer', 'aria-live': 'polite' }, t(kind === 'drawing' ? 'act.draw_hint' : 'act.free_hint'));
    const timeV = h('b'); const distV = h('b'); const movesV = h('b');
    timeV.textContent = '0:00'; distV.textContent = '0 cm'; movesV.textContent = '0';
    const stat = (name, label, v) => h('span', { class: 'st' }, ico(name, 20), h('span', { class: 'st-l' }, label), v);
    const time = stat('clock', t('act.stat_time'), timeV); const dist = stat('ruler', t('act.stat_dist'), distV); const moves = stat('pulse', t('act.stat_moves'), movesV);
    let startDist = null; const t0 = Date.now(); let activeMs = 0; let lastCheer = Date.now();
    let zone = 0; let count = 0; let lastT = Date.now();
    const off = conn.on('telemetry', (tel) => {
      const now = Date.now(); const dt = now - lastT; lastT = now;
      const f = tel.handle.filtered;
      car.style.left = `${50 + f * 42}%`;
      car.style.transform = `translate(-50%, -50%) scaleX(${f < -0.02 ? 1 : -1})`;
      if (startDist === null) startDist = tel.odometer_cm;
      if (tel.handle.norm !== 0) activeMs += dt;
      // Count movements out of the rest zone (same hysteresis as the robot).
      const th = app.settings().rep_threshold || 0.15; const p = tel.handle.pos;
      const z = p > th ? 1 : p < -th ? -1 : Math.abs(p) < th / 2 ? 0 : zone;
      if (z !== zone) { if (zone === 0 && z !== 0) { count++; replay(movesV); } zone = z; }
      timeV.textContent = `${Math.floor((now - t0) / 60000)}:${String(Math.floor((now - t0) / 1000) % 60).padStart(2, '0')}`;
      distV.textContent = `${Math.round(tel.odometer_cm - startDist)} cm`;
      movesV.textContent = `${count}`;
      // Encourage after every ~6 s of active practice, at most every 10 s.
      if (activeMs > 6000 && now - lastCheer > 10000) {
        activeMs = 0; lastCheer = now;
        const msgs = t('act.encourage').split('|');
        cheer.textContent = msgs[Math.floor(Math.random() * msgs.length)];
        replay(cheer);
        audio.chime();
      }
    });
    return {
      start() {
        body.append(cheer, viz, h('div', { class: 'stage-stats' }, time, dist, moves));
        controls.append(btn(t('act.well_done'), 'btn-reached', () => celebrate(), {}, 'star'));
      },
      stop: off,
    };
  }

  app.register('activities', { show: renderGrid, relabel: renderGrid });
  conn.on('status', () => { if (location.hash === '#activities') renderGrid(); });
  conn.on('control', () => { if (location.hash === '#activities') renderGrid(); });
  app.register('stage', {
    show() { if (!current) app.go('activities'); },
    hide() { current?.stop(); current = null; },  // leaving the stage by any route
    relabel() { syncToggles(); drawStars(); syncHint(); },
  });
  conn.on('settings', renderGrid);
  renderGrid();
}

// Restart a CSS entrance animation on an element (class "swap").
function replay(el) {
  el.classList.remove('swap');
  void el.offsetWidth;   // reflow so the animation runs again
  el.classList.add('swap');
}

// Lightweight confetti on a canvas (no library). Colors come from the active
// theme (accent + data series) plus the star gold, so every theme matches.
function confetti(canvas, ms, count = 140) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth; const H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr);
  const cs = getComputedStyle(document.documentElement);
  const colors = ['--accent', '--data-1', '--data-2', '--data-3', '--ok']
    .map((v) => cs.getPropertyValue(v).trim()).filter(Boolean).concat(['#D9A11A', '#D9A11A']);
  // Two bursts from the lower corners plus a gentle shower from the top.
  const parts = Array.from({ length: count }, (_, i) => {
    const k = i % 3;
    const x = k === 0 ? W * 0.1 : k === 1 ? W * 0.9 : Math.random() * W;
    const y = k === 2 ? -20 - Math.random() * H * 0.3 : H * 0.85;
    const dir = k === 0 ? 1 : -1;
    return {
      x, y,
      vx: k === 2 ? (Math.random() - 0.5) * 3 : dir * (3 + Math.random() * 8),
      vy: k === 2 ? Math.random() * 2 : -(10 + Math.random() * 12),
      s: 7 + Math.random() * 8, c: colors[Math.floor(Math.random() * colors.length)], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
      round: Math.random() < 0.3,
    };
  });
  const end = performance.now() + ms;
  (function frame(now) {
    g.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy = Math.min(p.vy + 0.32, 6); p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
      if (p.round) { g.beginPath(); g.arc(0, 0, p.s / 3, 0, Math.PI * 2); g.fill(); } else g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      g.restore();
    }
    if (now < end) requestAnimationFrame(frame); else g.clearRect(0, 0, W, H);
  }(performance.now()));
}
