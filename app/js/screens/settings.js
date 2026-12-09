// Settings (PIN-protected). Every tunable firmware parameter, generated from
// a schema so labels/hints come from i18n and limits match the firmware.
import { $, h, toast, confirmDialog } from '../ui.js';
import { t, getLang, addStrings } from '../i18n.js';
import * as audio from '../audio.js';
import { THEMES, getThemeChoice, setTheme } from '../theme.js';
import { icon } from '../icons.js';

addStrings({
  'set.g_robot': 'Robot', 'set.g_device': 'Este dispositivo', 'set.g_advanced': 'Avanzado',
  'set.appearance_sub': 'Solo cambia los colores de esta app. ALTO siempre es rojo.',
  'set.params_sub': 'Mango, motores, seguridad, actividades y red. Los cambios se guardan en el robot.',
  'set.locked_title': 'Solo para el terapeuta',
  'set.theme_dark': 'Oscuro', 'set.theme_system': 'Sistema',
}, {
  'set.g_robot': 'Robot', 'set.g_device': 'This device', 'set.g_advanced': 'Advanced',
  'set.appearance_sub': 'Only changes the colors of this app. STOP is always red.',
  'set.params_sub': 'Handle, motors, safety, activities and network. Changes are saved on the robot.',
  'set.locked_title': 'For the therapist only',
  'set.theme_dark': 'Dark', 'set.theme_system': 'System',
});

const DARK = new Set(['night', 'ember']);

// type: num | bool | select | text | password | textarea | local-*
const SCHEMA = [
  { group: 'handle', fields: [
    { key: 'dead_zone', type: 'num', min: 0, max: 1000, step: 10 },
    { key: 'alpha', type: 'num', min: 0.01, max: 1, step: 0.01 },
    { key: 'handle_center', type: 'num', min: 200, max: 3895, step: 1 },
    { key: 'handle_angle_deg', type: 'num', min: 10, max: 360, step: 5 },
    { key: 'invert_handle', type: 'bool' },
  ] },
  { group: 'motion', fields: [
    { key: 'pwm_max', type: 'num', min: 30, max: 255, step: 5 },
    { key: 'ramp_rate', type: 'num', min: 20, max: 5000, step: 10 },
    { key: 'pwm_start', type: 'num', min: 0, max: 200, step: 5 },
    { key: 'steering', type: 'select', options: ['straight', 'assisted'] },
    { key: 'turn_gain', type: 'num', min: 0, max: 1, step: 0.05 },
    { key: 'invert_left_motor', type: 'bool' },
    { key: 'invert_right_motor', type: 'bool' },
  ] },
  { group: 'encoders', fields: [
    { key: 'counts_per_rev', type: 'num', min: 10, max: 10000, step: 0.1 },
    { key: 'wheel_diameter_mm', type: 'num', min: 10, max: 300, step: 0.5 },
    { key: 'invert_left_encoder', type: 'bool' },
    { key: 'invert_right_encoder', type: 'bool' },
  ] },
  { group: 'pid', fields: [
    { key: 'kp', type: 'num', min: 0, max: 50, step: 0.1 },
    { key: 'ki', type: 'num', min: 0, max: 50, step: 0.1 },
    { key: 'kff', type: 'num', min: 0, max: 10, step: 0.05 },
    { key: 'rpm_max', type: 'num', min: 5, max: 155, step: 5 },
    { key: 'straight_gain', type: 'num', min: 0, max: 10, step: 0.1 },
  ] },
  { group: 'safety', fields: [
    { key: 'timeout_ms', type: 'num', min: 250, max: 1000, step: 50 },
    { key: 'stall_pct', type: 'num', min: 20, max: 100, step: 5 },
    { key: 'stall_ms', type: 'num', min: 500, max: 10000, step: 100 },
  ] },
  { group: 'activities', fields: [
    { key: 'presets.free_drive', type: 'num', min: 5, max: 100, step: 5 },
    { key: 'presets.drawing', type: 'num', min: 5, max: 100, step: 5 },
    { key: 'presets.numbers', type: 'num', min: 5, max: 100, step: 5 },
    { key: 'presets.colors', type: 'num', min: 5, max: 100, step: 5 },
    { key: 'presets.colors_target', type: 'num', min: 5, max: 100, step: 5 },
    { key: 'presets.letters', type: 'num', min: 5, max: 100, step: 5 },
    { key: 'repeat_s', type: 'num', min: 2, max: 60, step: 1 },
    { key: 'words', type: 'textarea', max: 600 },
  ] },
  { group: 'sessions', fields: [
    { key: 'log_period_ms', type: 'num', min: 100, max: 2000, step: 50 },
    { key: 'flush_period_s', type: 'num', min: 1, max: 60, step: 1 },
    { key: 'max_file_kb', type: 'num', min: 16, max: 2048, step: 16 },
    { key: 'rep_threshold', type: 'num', min: 0.05, max: 0.95, step: 0.01 },
  ] },
  { group: 'network', fields: [
    { key: 'robot_name', type: 'text', max: 32 },
    { key: 'wifi_mode', type: 'select', options: ['ap', 'sta'] },
    { key: 'ap_password', type: 'password', min: 8, max: 63 },
    { key: 'sta_ssid', type: 'text', max: 32 },
    { key: 'sta_password', type: 'password', min: 0, max: 63 },
    { key: 'pin', type: 'password', min: 4, max: 8, digits: true },
  ] },
];

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), obj);
function setPath(obj, path, value) {
  const keys = path.split('.'); const last = keys.pop();
  let o = obj; for (const k of keys) { o[k] ??= {}; o = o[k]; }
  o[last] = value;
}

export function initSettings(app) {
  const { conn } = app;
  const form = $('#settingsForm');
  let unlocked = false;
  let dirty = false;

  // ------------------------------------------- this device (no PIN needed) --
  // Each option shows a tiny copy of the app drawn with that theme's own
  // variables (data-theme on the preview), so the picker always matches.
  const mini = (id) => h('span', { class: 'tm-ui', 'data-theme': id },
    h('span', { class: 'tm-top' }, h('i', { class: 'tm-logo' }), h('i', { class: 'tm-stop' })),
    h('span', { class: 'tm-card' }, h('i', { class: 'tm-line' }), h('i', { class: 'tm-line tm-short' }), h('i', { class: 'tm-btn' })));
  function renderThemes() {
    const cur = getThemeChoice();
    $('#themeGrid').replaceChildren(...THEMES.map((th) => {
      const tag = th.id === 'auto' ? t('set.theme_system') : DARK.has(th.id) ? t('set.theme_dark') : '';
      return h('button', {
        type: 'button', class: 'theme-opt', role: 'radio', 'aria-checked': String(th.id === cur), 'data-theme-id': th.id,
        onclick: () => { setTheme(th.id); renderThemes(); },
      },
      h('span', { class: `theme-preview${th.id === 'auto' ? ' tm-split' : ''}`, 'aria-hidden': 'true' },
        ...(th.id === 'auto' ? [mini('neutral'), mini('night')] : [mini(th.id)])),
      h('span', { class: 'theme-name' },
        h('span', { class: 'tn-text' }, t(`theme.${th.id}`), tag ? h('small', {}, tag) : null),
        h('span', { class: 'ico tn-check', html: icon('check', 14) })));
    }));
  }
  function renderPrefs() {
    $('#prefSound').checked = audio.prefs.sound;
    $('#prefVoice').checked = audio.prefs.voice;
    $('#prefHaptics').checked = localStorage.getItem('haptics') !== 'off';
    $('#prefWake').checked = localStorage.getItem('wake') !== 'off';
    document.querySelectorAll('#prefLang [data-lang]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lang === getLang())));
  }
  $('#prefSound').addEventListener('change', (e) => { audio.setSound(e.target.checked); if (e.target.checked) { audio.unlockAudio(); audio.chime(); } app.relabelAll?.(); });
  $('#prefVoice').addEventListener('change', (e) => { audio.setVoice(e.target.checked); if (e.target.checked) audio.speak(t('f.voice'), getLang() === 'es' ? 'es-MX' : 'en-US'); app.relabelAll?.(); });
  $('#prefHaptics').addEventListener('change', (e) => { localStorage.setItem('haptics', e.target.checked ? 'on' : 'off'); app.haptic?.(30); });
  $('#prefWake').addEventListener('change', (e) => { localStorage.setItem('wake', e.target.checked ? 'on' : 'off'); app.updateWakeLock?.(); });
  document.querySelectorAll('#prefLang [data-lang]').forEach((b) => b.addEventListener('click', () => { app.setLanguage(b.dataset.lang); }));
  renderThemes(); renderPrefs();


  function render() {
    const s = conn.settings || {};
    form.replaceChildren(...SCHEMA.map((grp) => h('fieldset', {}, h('legend', {}, t(`sg.${grp.group}`)),
      h('div', { class: 'fs-fields' }, grp.fields.map((f) => field(f, getPath(s, f.key), s))))),
    h('div', { class: 'settings-actions' },
      h('button', { class: 'btn btn-go', type: 'submit' }, h('span', { class: 'ico', html: icon('check', 18) }), t('set.save')),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { dirty = false; render(); } }, t('set.discard'))),
    h('div', { class: 'settings-more' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: lock }, h('span', { class: 'ico', html: icon('lock', 18) }), t('set.lock')),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: reboot }, h('span', { class: 'ico', html: icon('refresh', 18) }), t('set.reboot')),
      h('button', { class: 'btn btn-danger-soft', type: 'button', onclick: factoryReset }, t('set.factory'))));
    dirty = false;
  }

  function field(f, value, s) {
    const id = `f_${f.key.replace('.', '_')}`;
    const label = h('label', { for: id }, t(`f.${f.key}`));
    const hintKey = `fh.${f.key}`; const hintText = t(hintKey);
    const hint = hintText !== hintKey ? h('span', { class: 'hint' }, hintText) : null;
    let input;
    const type = f.type.replace('local-', '');
    if (type === 'bool') input = h('input', { id, type: 'checkbox', checked: !!value });
    else if (type === 'select') {
      input = h('select', { id }, f.options.map((o) => h('option', { value: o, selected: o === value }, t(`opt.${o}`))));
    } else if (type === 'textarea') input = h('textarea', { id, maxlength: f.max, rows: 3 }, value ?? '');
    else if (type === 'password') {
      const isSet = f.key === 'sta_password' ? s.sta_password_set : true;
      input = h('input', { id, type: 'password', autocomplete: 'new-password', maxlength: f.max, inputmode: f.digits ? 'numeric' : undefined, placeholder: isSet ? t('set.unchanged') : '' });
    } else if (type === 'text') input = h('input', { id, type: 'text', maxlength: f.max, value: value ?? '' });
    else input = h('input', { id, type: 'number', inputmode: 'decimal', min: f.min, max: f.max, step: f.step, value: value ?? '' });
    input.dataset.key = f.key; input.dataset.type = f.type;
    input.addEventListener('input', () => { dirty = true; });
    return h('div', { class: `field${type === 'textarea' ? ' wide' : ''}` }, label, input, hint);
  }

  function collect() {
    const out = {}; const errors = [];
    const s = conn.settings || {};
    for (const el of form.querySelectorAll('[data-key]')) {
      const { key, type } = el.dataset;
      const f = SCHEMA.flatMap((g) => g.fields).find((x) => x.key === key);
      let v;
      if (type === 'bool') v = el.checked;
      else if (type === 'num') {
        v = Number(el.value);
        if (el.value === '' || Number.isNaN(v) || v < f.min || v > f.max) { errors.push(t(`f.${key}`)); continue; }
      } else if (type === 'password') {
        if (!el.value) continue;   // blank = keep current
        if (el.value.length < f.min || (f.digits && !/^\d+$/.test(el.value))) { errors.push(t(`f.${key}`)); continue; }
        v = el.value;
      } else v = el.value.trim();
      if (JSON.stringify(getPath(s, key)) !== JSON.stringify(v)) setPath(out, key, v);
    }
    return { out, errors };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { out, errors } = collect();
    if (errors.length) { toast(`${t('set.invalid')}: ${errors.join(', ')}`, 'warn', 6000); return; }
    if (!Object.keys(out).length) { toast(t('set.nothing'), ''); dirty = false; return; }
    try {
      const a = await conn.request({ type: 'set_settings', settings: out });
      if (!a.ok) {
        if (a.error === 'pin_required') { conn.authedPin = null; lock(); }
        toast(app.errorText(a.error), 'warn'); return;
      }
      if (out.pin) conn.authedPin = out.pin;
      toast(t('set.saved'), 'ok');
      dirty = false;
      render();
      if (a.reboot_required && await confirmDialog(t('set.reboot_wifi'), t('set.reboot'))) reboot(true);
    } catch { toast(t('err.no_connection'), 'bad'); }
  });

  async function reboot(skipConfirm = false) {
    if (skipConfirm !== true && !await confirmDialog(t('set.reboot_confirm'), t('set.reboot'))) return;
    try { await conn.request({ type: 'reboot' }); toast(t('set.rebooting'), '', 6000); } catch { toast(t('err.no_connection'), 'bad'); }
  }

  async function factoryReset() {
    if (!await confirmDialog(t('set.factory_confirm'), t('set.factory'), true)) return;
    try {
      const a = await conn.request({ type: 'factory_reset' });
      if (a.ok) { conn.authedPin = null; lock(); toast(t('set.rebooting'), '', 6000); }
    } catch { toast(t('err.no_connection'), 'bad'); }
  }

  function lock() { unlocked = false; form.hidden = true; $('#setLocked').hidden = false; }

  $('#setUnlock').addEventListener('click', async () => {
    if (!await app.ensureAuth(true)) return;
    unlocked = true; render(); form.hidden = false; $('#setLocked').hidden = true;
  });

  // Live updates from other devices: refresh the form if the user is not editing.
  conn.on('settings', () => { if (unlocked && !dirty) render(); });
  conn.on('status', (s) => { if (s === 'closed') lock(); });

  app.register('settings', {
    show() { renderThemes(); renderPrefs(); if (unlocked && !conn.authedPin) lock(); },
    relabel() { renderThemes(); renderPrefs(); if (unlocked && !dirty) render(); },
  });
}
