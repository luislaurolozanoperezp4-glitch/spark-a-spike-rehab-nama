// Sessions: start/stop, live metrics, end-of-session summary, history with
// chart, CSV download and delete. Patient IDs only (no names) for privacy.
// History works over Wi-Fi (HTTP) and Bluetooth (conn.getJSON/getText/
// downloadCsv hide the transport).
import { $, h, toast, modal, confirmDialog, fmt } from '../ui.js';
import { cssVar, onThemeChange } from '../theme.js';
import { t, getLang, addStrings } from '../i18n.js';
import { iconEl } from '../icons.js';
import { drawChart, drawSpark, parseCsv } from '../chart.js';

addStrings({
  'ses.subtitle': 'Registra cada terapia y revisa el progreso.',
  'ses.optional': '(opcional)',
  'ses.activity': 'Actividad',
  'ses.recording': 'Grabando',
  'ses.handle_live': 'Posición del mango · últimos 30 s',
  'ses.filter': 'Filtrar por código',
  'ses.empty': 'Aquí se verán los registros guardados.',
  'ses.empty_hint': 'Conecta el robot y comienza una sesión para guardar datos.',
  'ses.no_match': 'Ninguna sesión coincide con el filtro.',
  'ses.view_chart': 'Ver gráfica',
  'ses.of_time': 'del tiempo',
  'ses.count': '{n} sesiones',
  'ses.count1': '1 sesión',
  'ses.legend_hint': 'Toca una serie para mostrarla u ocultarla.',
  'ses.loading': 'Cargando…',
  'ses.file': 'Archivo',
  'ses.avg_rpm': 'RPM media',
  'ses.per_min': '{n} por minuto',
}, {
  'ses.subtitle': 'Record each therapy session and review progress.',
  'ses.optional': '(optional)',
  'ses.activity': 'Activity',
  'ses.recording': 'Recording',
  'ses.handle_live': 'Handle position · last 30 s',
  'ses.filter': 'Filter by code',
  'ses.empty': 'Saved records will appear here.',
  'ses.empty_hint': 'Connect the robot and start a session to save data.',
  'ses.no_match': 'No session matches the filter.',
  'ses.view_chart': 'View chart',
  'ses.of_time': 'of the time',
  'ses.count': '{n} sessions',
  'ses.count1': '1 session',
  'ses.legend_hint': 'Tap a series to show or hide it.',
  'ses.loading': 'Loading…',
  'ses.file': 'File',
  'ses.avg_rpm': 'Average RPM',
  'ses.per_min': '{n} per minute',
});

const ID_RE = /^[A-Za-z0-9_-]{1,16}$/;
const locale = () => (getLang() === 'es' ? 'es-MX' : 'en');
const presetName = (p) => (p ? t(`preset.${p}`) : '—');

function tile(icon, value, label, { cls = '', extra = null } = {}) {
  return h('div', { class: `stat ses-tile ${cls}` },
    h('span', { class: 'ses-tile-label' }, iconEl(icon, 15), h('span', {}, label)),
    h('b', {}, value),
    extra);
}

/** Visual range bar: where the handle went (min..max degrees) around center. */
function romBar(min, max) {
  if (min === undefined || max === undefined) return null;
  const lim = Math.max(90, Math.ceil(Math.max(Math.abs(min), Math.abs(max)) / 10) * 10);
  const pct = (v) => ((v + lim) / (2 * lim)) * 100;
  const a = pct(Math.min(min, max)); const b = pct(Math.max(min, max));
  return h('div', { class: 'ses-rom', 'aria-hidden': 'true' },
    h('div', { class: 'ses-rom-track' },
      h('i', { class: 'ses-rom-fill', style: `left:${a}%;width:${Math.max(0.8, b - a)}%` }),
      h('i', { class: 'ses-rom-zero' })),
    h('div', { class: 'ses-rom-scale' }, h('span', {}, `-${lim}°`), h('span', {}, '0°'), h('span', {}, `${lim}°`)));
}

function pctBar(p) {
  const v = Math.max(0, Math.min(100, Number(p) || 0));
  return h('div', { class: 'ses-pct', 'aria-hidden': 'true' }, h('i', { style: `width:${v}%` }));
}

/** Summary (shared by the end-of-session card and the history view). */
export function renderSummary(s, actions = null) {
  const romDeg = s.rom_deg !== undefined ? `${fmt.num(s.rom_deg, 0)}°` : '—';
  const stops = s.safety_stops ?? 0;
  return h('div', { class: 'ses-sum' },
    h('div', { class: 'ses-chips' },
      h('span', { class: 'chip ses-chip-id' }, iconEl('user', 14), s.patient_id || '—'),
      h('span', { class: 'chip' }, iconEl('star', 14), presetName(s.preset)),
      h('span', { class: 'chip' }, iconEl('clock', 14), formatDate(s.started))),
    h('div', { class: 'ses-key' },
      tile('clock', fmt.duration(s.duration_s), t('ses.duration'), {
        cls: 'ses-tile-key',
        extra: h('span', { class: 'ses-tile-sub' }, `${t('ses.active')}: ${fmt.duration(s.active_s)}`),
      }),
      tile('repeat', String(s.repetitions ?? 0), t('ses.reps'), {
        cls: 'ses-tile-key',
        extra: s.duration_s >= 30 ? h('span', { class: 'ses-tile-sub' }, t('ses.per_min', { n: fmt.num((s.repetitions || 0) / (s.duration_s / 60), 1) })) : null,
      }),
      tile('target', romDeg, t('ses.rom'), {
        cls: 'ses-tile-key ses-tile-rom',
        extra: h('div', {}, romBar(s.rom_deg_min, s.rom_deg_max),
          h('span', { class: 'ses-tile-sub' }, `${t('ses.rom_range')}: ${fmt.num(s.rom_deg_min, 0)}° … ${fmt.num(s.rom_deg_max, 0)}°`)),
      })),
    h('div', { class: 'ses-tiles' },
      tile('pulse', fmt.duration(s.active_s), t('ses.active'), {
        extra: h('div', {}, pctBar(s.active_pct), h('span', { class: 'ses-tile-sub' }, `${s.active_pct ?? 0} % ${t('ses.of_time')}`)),
      }),
      tile('steer', String(s.excursions ?? 0), t('ses.excursions')),
      tile('ruler', `${fmt.num(s.distance_cm, 0)} cm`, t('ses.distance')),
      tile('gauge', `${fmt.num(s.avg_speed_cm_s, 1)} cm/s`, t('ses.avg_speed')),
      tile('refresh', `${fmt.num(s.avg_rpm, 1)}`, t('ses.avg_rpm')),
      tile('alert', String(stops), t('ses.stops'), { cls: stops > 0 ? 'ses-tile-warn' : '' })),
    s.notes ? h('div', { class: 'ses-notes' }, iconEl('pen', 16), h('div', {}, h('b', {}, t('ses.notes')), h('p', {}, s.notes))) : null,
    s.log_truncated ? h('p', { class: 'alert' }, t('ses.truncated')) : null,
    actions);
}

function parseDate(sOrName) {
  if (!sOrName) return null;
  const d = new Date(sOrName);
  if (!Number.isNaN(d.getTime()) && /\d{4}-\d{2}-\d{2}/.test(sOrName)) return d;
  const m = /^(\d{4})(\d{2})(\d{2})_/.exec(sOrName);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

function formatDate(iso) {
  const d = parseDate(iso);
  return d ? d.toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : (iso || '—');
}

const btnLabel = (icon, label, attrs) => h('button', { type: 'button', ...attrs }, iconEl(icon, 16), h('span', {}, label));

export function initSessions(app) {
  const { conn } = app;
  let fsOk = true;
  let lastSummary = null;
  let items = [];
  let loaded = false;
  const spark = [];           // [{t, v}] handle position while recording
  let sparkFile = null;
  let sparkDrawn = 0;

  // ---------------------------------------------------------- start/stop --
  $('#sStart').addEventListener('click', async () => {
    const pid = $('#sPatient').value.trim().toUpperCase();
    if (!ID_RE.test(pid)) { toast(t('ses.bad_id'), 'warn'); $('#sPatient').focus(); return; }
    try {
      const a = await conn.request({ type: 'session', action: 'start', patient_id: pid, notes: $('#sNotes').value.trim(), preset: conn.telemetry?.preset });
      if (a.ok) { toast(t('ses.started'), 'ok'); $('#sessionSummary').hidden = true; } else toast(app.errorText(a.error), 'warn', 5000);
    } catch { toast(t('err.no_connection'), 'bad'); }
  });
  $('#sStop').addEventListener('click', async () => {
    try {
      const a = await conn.request({ type: 'session', action: 'stop' });
      if (!a.ok) toast(app.errorText(a.error), 'warn');
    } catch { toast(t('err.no_connection'), 'bad'); }
  });
  $('#sSummaryClose').addEventListener('click', () => { $('#sessionSummary').hidden = true; lastSummary = null; });

  function showSummary() {
    if (!lastSummary) return;
    const s = lastSummary;
    const file = s.file;
    const acts = file ? h('div', { class: 'ses-sum-actions' },
      btnLabel('pulse', t('ses.view_chart'), { class: 'btn btn-ghost btn-small', onclick: () => view({ name: file, summary: s }) }),
      btnLabel('download', 'CSV', { class: 'btn btn-ghost btn-small', onclick: () => conn.downloadCsv(file) })) : null;
    $('#sSummaryBody').replaceChildren(renderSummary(s, acts));
  }

  conn.on('event:session_summary', (e) => {
    lastSummary = e.summary;
    showSummary();
    $('#sessionSummary').hidden = false;
    $('#sNotes').value = '';
    refresh();
  });
  conn.on('event:session_started', () => refresh());

  // --------------------------------------------------------------- live --
  conn.on('telemetry', (tel) => {
    const active = !!tel.session_active;
    $('#sessionLive').hidden = !active;
    $('#sessionNew').hidden = active;
    $('#sActivityName').textContent = presetName(tel.preset);
    if (!active || !tel.session) { spark.length = 0; sparkFile = null; return; }
    const s = tel.session;
    if (s.file !== sparkFile) { spark.length = 0; sparkFile = s.file; }
    const now = performance.now() / 1000;
    const pos = tel.handle?.pos;
    if (typeof pos === 'number') {
      spark.push({ t: now, v: pos });
      while (spark.length && spark[0].t < now - 30) spark.shift();
    }
    if (app.current !== 'sessions') return;
    $('#sLiveFile').textContent = s.file;
    $('#sLivePatient').textContent = s.patient_id || '';
    $('#sLiveTime').textContent = fmt.duration(s.elapsed_s);
    const activePct = s.elapsed_s ? Math.round((s.active_s / s.elapsed_s) * 100) : 0;
    const stops = s.safety_stops ?? 0;
    $('#sLiveStats').replaceChildren(
      tile('pulse', fmt.duration(s.active_s), t('ses.active'), { extra: pctBar(activePct) }),
      tile('repeat', String(s.repetitions ?? 0), t('ses.reps')),
      tile('steer', String(s.excursions ?? 0), t('ses.excursions')),
      tile('target', `${fmt.num(s.rom_deg, 0)}°`, t('ses.rom')),
      tile('ruler', `${fmt.num(s.distance_cm, 0)} cm`, t('ses.distance')),
      tile('alert', String(stops), t('ses.stops'), { cls: stops > 0 ? 'ses-tile-warn' : '' }));
    if (s.log_full) $('#sLiveStats').append(h('p', { class: 'alert' }, t('ses.truncated')));
    if (now - sparkDrawn > 0.2) { sparkDrawn = now; drawSpark($('#sLiveSpark'), spark, { color: cssVar('--data-1', '#3d6fa8') }); }
  });

  // ------------------------------------------------------------ history --
  function emptyState(text, hint) {
    return h('li', { class: 'ses-empty' }, iconEl('clipboard', 28), h('b', {}, text), hint ? h('span', {}, hint) : null);
  }

  function renderList() {
    const list = $('#sessionList');
    const count = $('#sCount');
    if (count) count.textContent = items.length ? (items.length === 1 ? t('ses.count1') : t('ses.count', { n: items.length })) : '';
    $('#sFilter').hidden = items.length < 2;
    $('#fsBar').closest('.fs-usage').style.display = loaded ? '' : 'none';
    if (!items.length) { list.replaceChildren(emptyState(t('ses.empty'), conn.isOpen && loaded ? '' : t('ses.empty_hint'))); return; }
    const q = $('#sFilter').value.trim().toUpperCase();
    const shown = q ? items.filter((s) => (s.summary?.patient_id || s.name).toUpperCase().includes(q)) : items;
    if (!shown.length) { list.replaceChildren(emptyState(t('ses.no_match'))); return; }
    list.replaceChildren(...shown.map(row));
  }

  function row(s) {
    const sum = s.summary;
    const pid = sum?.patient_id || s.name.split('_')[1] || '—';
    const d = parseDate(sum?.started) || parseDate(s.name);
    const day = d ? d.toLocaleDateString(locale(), { day: 'numeric' }) : '—';
    const mon = d ? d.toLocaleDateString(locale(), { month: 'short' }).replace('.', '') : '';
    const time = sum?.started && d ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '';
    const year = d && d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()) : '';
    const meta = [];
    if (time) meta.push(h('span', {}, time));
    if (sum) {
      meta.push(h('span', {}, iconEl('clock', 13), fmt.duration(sum.duration_s)));
      meta.push(h('span', {}, iconEl('repeat', 13), `${sum.repetitions ?? 0} ${t('ses.reps').toLowerCase()}`));
      if (sum.rom_deg !== undefined) meta.push(h('span', {}, iconEl('target', 13), `${fmt.num(sum.rom_deg, 0)}°`));
    }
    meta.push(h('span', { class: 'ses-size' }, fmt.bytes(s.size)));
    return h('li', { class: `ses-row${s.active ? ' is-active' : ''}` },
      h('div', { class: 'ses-date', 'aria-hidden': 'true' }, h('b', {}, day), h('span', {}, mon), year ? h('span', {}, year) : null),
      h('div', { class: 'meta' },
        h('div', { class: 'ses-row-title' },
          h('b', {}, pid),
          sum ? h('span', { class: 'chip' }, presetName(sum.preset)) : null,
          s.active ? h('span', { class: 'chip ses-chip-live' }, h('span', { class: 'rec-dot' }), t('ses.in_progress'))
            : (!sum ? h('span', { class: 'chip ses-chip-warn' }, t('ses.no_summary')) : null),
          sum?.safety_stops ? h('span', { class: 'chip ses-chip-warn' }, iconEl('alert', 12), `${sum.safety_stops}`) : null),
        h('div', { class: 'ses-row-meta' }, meta),
        h('span', { class: 'sr-only' }, d ? d.toLocaleDateString(locale(), { dateStyle: 'long' }) : '')),
      h('div', { class: 'actions' },
        btnLabel('eye', t('ses.view'), { class: 'btn btn-ghost btn-small', onclick: () => view(s) }),
        btnLabel('download', 'CSV', { class: 'btn btn-ghost btn-small', 'aria-label': `${t('ses.download')} ${s.name}`, onclick: () => conn.downloadCsv(s.name) }),
        s.active ? null : h('button', {
          class: 'btn btn-ghost btn-small btn-icon ses-del needs-control', type: 'button', disabled: !conn.isController,
          'aria-label': `${t('ses.delete')} ${s.name}`, title: t('ses.delete'), onclick: () => remove(s),
        }, iconEl('trash', 18))));
  }

  async function refresh() {
    if (!conn.isOpen) { renderList(); return; }
    let data;
    try { data = await conn.getJSON('/api/sessions'); } catch { toast(t('ses.list_error'), 'warn'); renderList(); return; }
    loaded = true;
    const freePct = data.fs_total ? Math.round((1 - data.fs_used / data.fs_total) * 100) : 0;
    $('#fsBar').style.width = `${100 - freePct}%`;
    $('#fsBar').classList.toggle('low', !data.fs_ok);
    $('#fsText').textContent = t('ses.fs_free', { pct: freePct, free: fmt.bytes(data.fs_total - data.fs_used) });
    if (fsOk && !data.fs_ok) toast(t('err.low_space'), 'warn', 6000);  // warn once per change
    fsOk = data.fs_ok;
    app.setLocked($('#sStart'), !fsOk);
    const key = (s) => (s.summary?.started || '') + s.name;
    items = (data.sessions || []).sort((a, b) => {
      const na = a.name.slice(0, 8); const nb = b.name.slice(0, 8);
      if (na !== nb) return na < nb ? 1 : -1;
      return key(a) < key(b) ? 1 : -1;
    });
    renderList();
  }
  $('#sRefresh').addEventListener('click', refresh);
  $('#sFilter').addEventListener('input', renderList);

  async function remove(s) {
    if (!await confirmDialog(t('ses.confirm_delete', { name: s.name }), t('ses.delete'), true)) return;
    try {
      const a = await conn.request({ type: 'delete_session', name: s.name });
      toast(a.ok ? t('ses.deleted') : app.errorText(a.error), a.ok ? 'ok' : 'warn');
    } catch { toast(t('err.no_connection'), 'bad'); }
    refresh();
  }

  async function view(s) {
    const canvas = h('canvas', { role: 'img', 'aria-label': `${t('ses.chart')}: ${t('ses.handle_pos')}, ${t('ses.rpm_l')}, ${t('ses.rpm_r')}` });
    const wrap = h('div', { class: 'chart-wrap ses-chart' }, canvas, h('p', { class: 'ses-chart-loading muted small' }, t('ses.loading')));
    const legend = h('div', { class: 'legend ses-legend', role: 'group', 'aria-label': t('ses.legend_hint') });
    const pid = s.summary?.patient_id || s.name.split('_')[1] || '';
    const body = h('div', { class: 'ses-view' },
      h('p', { class: 'ses-file muted small' }, `${t('ses.file')}: ${s.name}`),
      h('div', { class: 'ses-chart-head' }, h('h3', {}, t('ses.chart')), legend),
      wrap,
      h('div', { class: 'ses-view-sum' }, s.summary ? renderSummary(s.summary) : h('p', { class: 'muted' }, t('ses.no_summary'))));
    const shown = modal({
      title: `${t('ses.session')} ${pid}`.trim(),
      body,
      actions: [{ label: t('common.close'), value: null }, { label: t('ses.download'), value: 'csv', kind: 'btn-primary' }],
      onOpen: (box) => { box.scrollTop = 0; },
    });
    let redraw = null;
    const onResize = () => redraw?.();
    window.addEventListener('resize', onResize);
    const offTheme = onThemeChange(() => redraw?.());
    try {
      const cols = parseCsv(await conn.getText(`/api/download?f=${encodeURIComponent(s.name)}`));
      const x = (cols.Tiempo_ms || []).map((v) => v / 1000);
      const series = { left: [], right: [] };
      const mk = () => {
        series.left = []; series.right = [];
        const prev = Object.fromEntries([...(mk.all || [])].map((sr) => [sr.key, sr.hidden]));
        const all = [];
        if (cols.Mango_pos) all.push({ key: 'pos', side: 'left', data: cols.Mango_pos, color: cssVar('--data-1', '#3d6fa8'), width: 2.5, dash: [], label: t('ses.handle_pos') });
        if (cols.RPM_Izq) all.push({ key: 'l', side: 'right', data: cols.RPM_Izq, color: cssVar('--data-2', '#c0632b'), width: 1.5, dash: [], label: t('ses.rpm_l') });
        if (cols.RPM_Der) all.push({ key: 'r', side: 'right', data: cols.RPM_Der, color: cssVar('--data-3', '#3f8c72'), width: 1.5, dash: [6, 4], label: t('ses.rpm_r') });
        all.forEach((sr) => { sr.hidden = !!prev[sr.key]; series[sr.side].push(sr); });
        mk.all = all;
        return all;
      };
      const draw = () => drawChart(canvas, { x, ...series, xLabel: t('ses.time_s'), leftLabel: t('ses.handle_pos'), rightLabel: 'RPM' });
      const renderLegend = () => {
        legend.replaceChildren(...mk.all.map((sr) => h('button', {
          type: 'button', class: 'ses-leg', 'aria-pressed': sr.hidden ? 'false' : 'true',
          onclick: () => { sr.hidden = !sr.hidden; renderLegend(); draw(); },
        }, h('span', {
          class: 'ses-leg-line', 'aria-hidden': 'true',
          html: `<svg width="26" height="8" viewBox="0 0 26 8"><line x1="1" y1="4" x2="25" y2="4" stroke="${sr.color}" stroke-width="${sr.width + 0.5}" stroke-linecap="round" stroke-dasharray="${sr.dash.length ? sr.dash.join(' ') : 'none'}"/></svg>`,
        }), sr.label)));
      };
      redraw = () => { mk(); renderLegend(); requestAnimationFrame(draw); };
      wrap.querySelector('.ses-chart-loading')?.remove();
      redraw();
    } catch {
      wrap.replaceChildren(h('p', { class: 'alert' }, t('ses.chart_error')));
    }
    const v = await shown;
    window.removeEventListener('resize', onResize);
    offTheme();
    if (v === 'csv') conn.downloadCsv(s.name);
  }

  // Privacy helper: keep the patient id field uppercase and valid.
  $('#sPatient').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''); });
  $('#sPatient').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#sStart').click(); } });

  // count label in the history header (created here to keep index.html small)
  const head = $('#sessionList').closest('.card').querySelector('.card-title h2');
  head.after(h('span', { id: 'sCount', class: 'ses-count muted small' }));

  const relabel = () => {
    $('#sFilter').placeholder = t('ses.filter');
    $('#sFilter').setAttribute('aria-label', t('ses.filter'));
    $('#sActivityName').textContent = presetName(conn.telemetry?.preset);
    showSummary();
    renderList();
  };
  relabel();
  onThemeChange(() => { if (spark.length) drawSpark($('#sLiveSpark'), spark, { color: cssVar('--data-1', '#3d6fa8') }); });

  conn.on('status', (st) => {
    if (st === 'open' && app.current === 'sessions') refresh();
    if (st !== 'open') { loaded = false; items = []; renderList(); }
  });
  app.register('sessions', { show: refresh, relabel: () => { relabel(); refresh(); } });
}
