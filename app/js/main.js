// SRS · SPIKE-Rehab Spark — app entry point: connection, routing, header
// (Start / STOP), banners, device preferences (vibration, keep screen on) and
// the shared "app" context used by every screen.
import { Connection, bleAvailable } from './conn.js';
import { t, applyI18n, setLang } from './i18n.js';
import { $, $$, toast, pinPad } from './ui.js';
import * as audio from './audio.js';
import { hydrateIcons } from './icons.js';
import { applyTheme } from './theme.js';
import { initConnect } from './screens/connect.js';
import { initDrive } from './screens/drive.js';
import { initActivities } from './screens/activities.js';
import { initSessions } from './screens/sessions.js';
import { initCalibrate } from './screens/calibrate.js';
import { initSettings } from './screens/settings.js';

applyTheme();

const params = new URLSearchParams(location.search);
const conn = new Connection({ host: params.get('host') });

const SCREENS = ['connect', 'drive', 'activities', 'sessions', 'calibrate', 'settings', 'stage'];
// Sub-screens highlight their parent tab.
const TAB_OF = { stage: 'activities', connect: 'settings', calibrate: 'settings' };
const screenHooks = {};     // name -> {show(), hide(), relabel()}

export const app = {
  conn,
  current: null,
  register(name, hooks) { screenHooks[name] = hooks; },
  go(name) {
    if (!SCREENS.includes(name)) name = 'drive';
    if (name === app.current) return;
    if (app.current) screenHooks[app.current]?.hide?.();
    app.current = name;
    $$('.screen').forEach((s) => { s.hidden = s.dataset.screen !== name; });
    const tab = TAB_OF[name] || name;
    $$('.tabbar a').forEach((a) => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.body.classList.toggle('on-stage', name === 'stage');
    if (name !== 'stage' && location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
    screenHooks[name]?.show?.();
    window.scrollTo(0, 0);
  },
  /** Disable/enable every control according to connection + control role. */
  refreshEnabled() {
    const open = conn.isOpen; const ctl = conn.isController;
    document.body.classList.toggle('disconnected', !open);
    document.body.classList.toggle('viewer', open && !ctl);
    const apply = (el, allowed) => {
      const off = !allowed || el.dataset.locked === '1';
      if ('disabled' in el && el.tagName !== 'CANVAS' && el.tagName !== 'DIV') el.disabled = off;
      else {
        el.setAttribute('aria-disabled', off ? 'true' : 'false');
        el.querySelectorAll('button, input, select').forEach((c) => { c.disabled = off || c.dataset.locked === '1'; });
      }
    };
    $$('.needs-conn').forEach((el) => apply(el, open));
    $$('.needs-control').forEach((el) => apply(el, ctl));
  },
  setLocked(el, locked) { el.dataset.locked = locked ? '1' : ''; app.refreshEnabled(); },
  /** Ask for the PIN (once per connection) before protected actions. */
  async ensureAuth(force = false) {
    if (conn.authedPin && !force) return true;
    const pin = await pinPad();
    if (!pin) return false;
    try {
      const a = await conn.request({ type: 'auth', pin });
      if (a.ok) { conn.authedPin = pin; return true; }
      toast(t('set.bad_pin'), 'warn');
    } catch { toast(t('err.no_connection'), 'bad'); }
    return false;
  },
  /** Human-friendly text for an ack error code. */
  errorText(code) { const k = `err.${code}`; const s = t(k); return s === k ? t('err.generic', { code }) : s; },
  settings() { return conn.settings || {}; },
  relabelAll() { Object.values(screenHooks).forEach((h) => h.relabel?.()); },
  setLanguage(l) {
    setLang(l);
    applyI18n(document);
    updateHeader();
    app.relabelAll();
  },
  /** Short vibration (Android), if enabled in Settings. */
  haptic(pattern = 30) {
    if (localStorage.getItem('haptics') === 'off') return;
    try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
  },
  updateWakeLock,
};

// ---------------------------------------------------- keep the screen on --
// While this device controls the robot, a locked screen would stop the
// heartbeat and the robot would stop. The Wake Lock API keeps it on
// (https only; harmless no-op elsewhere).
let wakeLock = null;
async function updateWakeLock() {
  const want = localStorage.getItem('wake') !== 'off' && conn.isController && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release(); wakeLock = null;
    }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', updateWakeLock);

// ---------------------------------------------------------------- header --
function updateHeader() {
  const tel = conn.telemetry;
  const open = conn.isOpen;
  $('#connDot').className = `conn-dot ${open ? 'on' : conn.status === 'connecting' ? 'busy' : ''}`;
  $('#connText').textContent = open ? t('conn.connected')
    : conn.status === 'connecting' ? t('conn.connecting') : t('conn.short_off');
  // The chip stays short on phones; the full state is in its tooltip and in the connect bar.
  $('#connChip').title = open ? (conn.hello?.robot_name || '') : conn.status === 'closed' ? t('conn.closed') : '';

  const badge = $('#modeBadge');
  if (open && tel) badge.textContent = `${t(`mode.${tel.mode}`)} · ${tel.enabled ? t('hdr.active') : t('hdr.paused')}`;
  else badge.textContent = conn.transport === 'ble' ? t('connect.ble_title') : '';

  const start = $('#btnStart');
  const enabled = open && tel?.enabled;
  start.classList.toggle('active', !!enabled);
  start.querySelector('[data-i18n]').textContent = enabled ? t('hdr.active') : t('hdr.start');

  $('#bannerViewer').hidden = !(open && !conn.isController);
  const safety = open && tel && !tel.enabled && tel.safety;
  $('#bannerSafety').hidden = !safety;
  if (safety) $('#bannerSafetyText').textContent = `${t(`safety.${tel.safety}`)} ${t('safety.restart')}`;
  // Connect bar (replaces the old warning): one clear "Connect device" button.
  const searching = conn.status === 'connecting' || (conn.status === 'closed' && conn.transport === 'ws');
  $('#cbTitle').textContent = t(searching ? 'cb.searching' : 'cb.title');
  $('#cbSub').textContent = t(searching ? 'cb.searching_sub' : 'cb.sub');
  $('#bannerConn').classList.toggle('busy', searching);
}

$('#btnConnectDevice').addEventListener('click', async () => {
  // Bluetooth chooser opens straight from this tap (it needs a user gesture);
  // otherwise go to the Connection screen with the Wi-Fi steps.
  audio.unlockAudio();
  if (bleAvailable()) {
    try { await conn.chooseBleDevice(); } catch (e) {
      if (e?.name !== 'NotFoundError') toast(t('connect.ble_failed'), 'warn', 5000);
    }
  } else location.hash = '#connect';
});

$('#btnStop').addEventListener('click', () => {
  // STOP works from every screen, always, even for view-only devices.
  audio.unlockAudio();
  const sent = conn.send({ type: 'estop' });
  app.haptic([60, 40, 60]);
  audio.stopped();
  if (!sent) toast(t('hdr.stop_offline'), 'warn', 5000);
});

$('#btnStart').addEventListener('click', async () => {
  audio.unlockAudio();
  const tel = conn.telemetry;
  if (tel?.enabled) return;
  if (tel?.mode === 'idle') { toast(t('hdr.pick_mode'), 'warn'); if (app.current !== 'stage') app.go('drive'); return; }
  try {
    const a = await conn.request({ type: 'enable' });
    if (a.ok) { app.haptic(30); audio.started(); toast(t('hdr.enabled'), 'ok', 2000); } else toast(app.errorText(a.error), 'warn', 5000);
  } catch { toast(t('err.no_connection'), 'bad'); }
});

async function takeControl() {
  try { await conn.request({ type: 'take_control' }); toast(t('conn.you_control'), 'ok'); } catch { toast(t('err.no_connection'), 'bad'); }
}
$('#btnTakeControl').addEventListener('click', takeControl);
app.takeControl = takeControl;

// ------------------------------------------------------------ connection --
let wasOpen = false;
conn.on('status', (s) => {
  app.refreshEnabled();
  updateHeader();
  updateWakeLock();
  // First successful connection from the Connect screen: go to Drive.
  if (s === 'open' && !wasOpen && app.current === 'connect') setTimeout(() => { if (app.current === 'connect') app.go('drive'); }, 700);
  wasOpen = s === 'open';
});
conn.on('control', () => { app.refreshEnabled(); updateHeader(); updateWakeLock(); });
conn.on('telemetry', updateHeader);
conn.on('event:safety_stop', (e) => {
  const extra = e.detail ? ` (${t(`drive.${e.detail}`)})` : '';
  toast(`${t(`safety.${e.reason}`)}${extra}`, e.reason === 'estop' ? '' : 'warn', 5000);
});

// ---------------------------------------------------------------- start --
function routeFromHash() {
  app.go((location.hash || '#drive').slice(1));
  updateHeader();
}
window.addEventListener('hashchange', routeFromHash);

applyI18n(document);
hydrateIcons(document);
document.addEventListener('pointerdown', audio.unlockAudio, { once: true });

initConnect(app);
initDrive(app);
initActivities(app);
initSessions(app);
initCalibrate(app);
initSettings(app);
hydrateIcons(document);

// Opening the app always starts in Manejar (drive), whatever address was saved.
if (location.hash !== '#drive') history.replaceState(null, '', '#drive');
routeFromHash();
app.refreshEnabled();
updateHeader();
conn.connect();

// PWA: service workers only run on https:// or localhost (not on the robot's
// plain-http access point, where the robot serves the app anyway).
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* optional */ });
}
