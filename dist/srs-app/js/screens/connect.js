// Connect screen: how this device talks to the robot (Bluetooth or Wi-Fi),
// connection status, robot name, network, signal and role.
import { $, toast } from '../ui.js';
import { t, addStrings } from '../i18n.js';
import { bleAvailable, wsAvailable } from '../conn.js';
import { icon } from '../icons.js';

addStrings({
  'connect.hero_sub': 'Por Bluetooth, directo desde este dispositivo. Sin cables ni red Wi-Fi.',
  'connect.recommended': 'Recomendado',
}, {
  'connect.hero_sub': 'Over Bluetooth, straight from this device. No cables, no Wi-Fi network.',
  'connect.recommended': 'Recommended',
});

export function initConnect(app) {
  const { conn } = app;

  const render = () => {
    const open = conn.isOpen;
    const tel = conn.telemetry;
    const ble = conn.transport === 'ble';
    const busy = !open && conn.status !== 'idle' && conn.status !== 'closed';
    $('#cStatusIcon').className = `status-dot ${open ? 'on' : busy ? 'busy' : 'off'}`;
    $('#cStatusTile').className = `status-tile ${open ? 'on' : busy ? 'busy' : 'off'}`;
    const glyph = ble || !wsAvailable() ? 'bluetooth' : 'wifi';
    const g = $('#cStatusGlyph');
    if (g.dataset.icon !== glyph) { g.dataset.icon = glyph; g.innerHTML = icon(glyph, 24); }
    $('#cStatus').textContent = open ? (conn.hello?.robot_name || t('conn.connected'))
      : conn.status === 'idle' ? t('conn.idle') : t(conn.status === 'closed' ? 'conn.closed' : 'conn.connecting');
    $('#cVia').textContent = open ? t(ble ? 'connect.via_ble' : 'connect.via_wifi')
      : conn.status === 'idle' ? t('connect.not_connected') : (ble && conn.deviceName) || '';
    $('#cName').textContent = conn.hello?.robot_name || conn.deviceName || '—';
    $('#cSsid').textContent = conn.hello ? `${conn.hello.ssid} (${conn.hello.wifi_mode === 'sta' ? t('connect.sta') : t('connect.ap')})` : '—';
    $('#cVersion').textContent = conn.hello?.version || '—';
    const rssi = open && tel && !ble ? tel.rssi : 0;
    $('#cRssi').textContent = rssi ? `${rssi} dBm · ${t(rssi > -55 ? 'connect.sig_good' : rssi > -70 ? 'connect.sig_ok' : 'connect.sig_weak')}` : '—';
    const bars = rssi ? (rssi > -55 ? 4 : rssi > -65 ? 3 : rssi > -75 ? 2 : 1) : 0;
    $('#cSignalBars').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i < bars));
    $('#cClients').textContent = open && tel ? tel.clients : '—';
    $('#cRole').textContent = !open ? '—' : conn.isController ? t('connect.role_ctl') : t('connect.role_view');
    $('#cTake').hidden = !open || conn.isController;
    $('#cReconnect').hidden = conn.status === 'idle';
    $('#cDisconnect').hidden = !(ble && conn.device);

    // Bluetooth card
    const canBle = bleAvailable();
    const note = $('#bleUnsupported');
    note.hidden = canBle;
    if (!canBle) note.textContent = t(window.isSecureContext ? 'connect.ble_browser' : 'connect.ble_http');
    const btn = $('#btnBle');
    btn.hidden = !canBle;
    $('#btnBleLabel').textContent = ble && conn.device ? t('connect.ble_change') : t('connect.ble_connect');
    btn.className = `btn btn-connect${ble && open ? ' is-secondary' : ''}`;
    $('#bleBadge').hidden = !canBle || open;

    // Wi-Fi card
    const canWs = wsAvailable();
    $('#btnWifi').hidden = !canWs || !ble;
    let wifiNote = $('#wifiNote');
    if (!canWs) {
      if (!wifiNote) { wifiNote = document.createElement('p'); wifiNote.id = 'wifiNote'; wifiNote.className = 'muted small'; $('#wifiCard').append(wifiNote); }
      wifiNote.textContent = t('connect.wifi_https');
    } else wifiNote?.remove();

    // No robot yet: a simple 3-step start, the usable way to connect first,
    // and no table full of dashes.
    const screen = $('#screen-connect');
    const first = !open && conn.status === 'idle';
    screen.classList.toggle('no-robot', !open);
    $('#connectHero').hidden = !(first && canBle);
    $('#bleCard').style.order = canBle ? (open ? 3 : 1) : 4;
    $('#wifiCard').style.order = canBle ? 4 : (open ? 3 : 1);
    const hasBat = open && tel && typeof tel.battery === 'number';
    document.querySelectorAll('.bat-row').forEach((el) => { el.hidden = !hasBat; });
    if (hasBat) $('#cBattery').textContent = `${Math.round(tel.battery)} %`;
    const sub = $('#setConnSub');
    if (sub) sub.textContent = open ? `${conn.hello?.robot_name || ''} · ${t(ble ? 'connect.via_ble' : 'connect.via_wifi')}` : t('conn.idle');
    $('#setConnRow')?.classList.toggle('is-on', open);
  };

  $('#btnBle').addEventListener('click', async () => {
    try {
      await conn.chooseBleDevice();
    } catch (e) {
      if (e?.name === 'NotFoundError') toast(t('connect.ble_cancel'), '', 2500);
      else toast(t('connect.ble_failed'), 'warn', 5000);
    }
    render();
  });
  $('#btnWifi').addEventListener('click', () => { conn.useTransport('ws'); render(); });
  $('#cTake').addEventListener('click', () => app.takeControl());
  $('#cReconnect').addEventListener('click', () => conn.reconnect());
  $('#cDisconnect').addEventListener('click', () => { conn.device = null; conn.disconnect(); render(); });

  let last = 0;
  conn.on('telemetry', () => { if (app.current === 'connect' && Date.now() - last > 500) { last = Date.now(); render(); } });
  conn.on('status', render);
  conn.on('control', render);
  conn.on('hello', render);
  app.register('connect', { show: render, relabel: render });
  render();
}
