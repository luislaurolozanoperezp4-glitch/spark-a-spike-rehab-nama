import { cssVar } from './theme.js';
// Tiny dependency-free line chart for canvas (works offline, ~4 KB).
// Two y-axes: left for handle position (-1..1), right for RPM.
// Series are distinguished by color AND dash pattern (color-blind safe).
// All colors come from the active theme (css variables), so light and dark
// themes both read well.

function setup(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, rect.width, rect.height);
  return { g, W: rect.width, H: rect.height };
}

const fontFamily = () => getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';

/** "Nice" tick step for a span split into about n parts (1, 2, 5 × 10^k). */
function niceStep(span, n) {
  const raw = span / Math.max(1, n);
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

function fmtTime(s) {
  if (s < 60) return `${Math.round(s)}`;
  const m = Math.floor(s / 60); const r = Math.round(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function drawChart(canvas, { x, left = [], right = [], leftRange = [-1, 1], xLabel = '', leftLabel = '', rightLabel = '' }) {
  const { g, W, H } = setup(canvas);
  const narrow = W < 420;
  const pad = { l: narrow ? 40 : 52, r: narrow ? 40 : 54, t: 14, b: 40 };
  const pw = W - pad.l - pad.r; const ph = H - pad.t - pad.b;
  const muted = cssVar('--muted', '#76746f');
  const grid = cssVar('--grid', '#eeedea');
  const axis = cssVar('--line-strong', '#d6d4cf');
  const font = fontFamily();
  g.font = `500 11px ${font}`;

  if (!x.length || pw < 20 || ph < 20) {
    g.fillStyle = muted; g.textAlign = 'center';
    g.fillText('—', W / 2, H / 2);
    return;
  }
  const x0 = x[0]; const x1 = x[x.length - 1] > x0 ? x[x.length - 1] : x0 + 1;
  let rMin = 0; let rMax = 10;
  for (const s of right) if (!s.hidden) for (const v of s.data) { if (v < rMin) rMin = v; if (v > rMax) rMax = v; }
  const rSpan = niceCeil(Math.max(Math.abs(rMin), Math.abs(rMax)));
  const rLo = rMin < 0 ? -rSpan : 0; const rHi = rSpan;

  const sx = (v) => pad.l + ((v - x0) / (x1 - x0)) * pw;
  const syL = (v) => pad.t + (1 - (v - leftRange[0]) / (leftRange[1] - leftRange[0])) * ph;
  const syR = (v) => pad.t + (1 - (v - rLo) / (rHi - rLo || 1)) * ph;

  // horizontal grid + y tick labels (left: handle, right: RPM)
  g.lineWidth = 1; g.fillStyle = muted;
  for (let i = 0; i <= 4; i++) {
    const y = Math.round(pad.t + (ph * i) / 4) + 0.5;
    g.strokeStyle = grid; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(pad.l + pw, y); g.stroke();
    const lv = leftRange[1] - ((leftRange[1] - leftRange[0]) * i) / 4;
    const rv = rHi - ((rHi - rLo) * i) / 4;
    g.textAlign = 'right'; g.fillText(lv.toFixed(1), pad.l - 8, y + 4);
    if (right.length) { g.textAlign = 'left'; g.fillText(Number.isInteger(rv) ? String(rv) : rv.toFixed(1), pad.l + pw + 8, y + 4); }
  }
  // handle "center" line (0) is the reference therapists look at
  if (leftRange[0] < 0 && leftRange[1] > 0) {
    const y = Math.round(syL(0)) + 0.5;
    g.strokeStyle = axis; g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(pad.l, y); g.lineTo(pad.l + pw, y); g.stroke(); g.setLineDash([]);
  }
  // x ticks at nice time steps
  const step = niceStep(x1 - x0, narrow ? 4 : 8);
  g.textAlign = 'center';
  for (let v = Math.ceil(x0 / step) * step; v <= x1 + 1e-9; v += step) {
    const px = Math.round(sx(v)) + 0.5;
    g.strokeStyle = grid; g.beginPath(); g.moveTo(px, pad.t); g.lineTo(px, pad.t + ph); g.stroke();
    g.fillText(fmtTime(v), px, pad.t + ph + 16);
  }
  // baseline
  g.strokeStyle = axis; g.beginPath(); g.moveTo(pad.l, pad.t + ph + 0.5); g.lineTo(pad.l + pw, pad.t + ph + 0.5); g.stroke();

  // axis titles
  g.font = `600 11px ${font}`; g.fillStyle = muted;
  g.fillText(xLabel, pad.l + pw / 2, H - 4);
  g.save(); g.translate(11, pad.t + ph / 2); g.rotate(-Math.PI / 2); g.fillText(leftLabel, 0, 0); g.restore();
  if (right.length) { g.save(); g.translate(W - 9, pad.t + ph / 2); g.rotate(Math.PI / 2); g.fillText(rightLabel, 0, 0); g.restore(); }

  const plot = (data, sy, style) => {
    g.strokeStyle = style.color; g.lineWidth = style.width || 2; g.setLineDash(style.dash || []);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    // Decimate to ~2 points per pixel for speed on long sessions.
    const stepI = Math.max(1, Math.floor(data.length / (pw * 2)));
    for (let i = 0; i < data.length; i += stepI) {
      const px = sx(x[i]); const py = sy(data[i]);
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke(); g.setLineDash([]);
  };
  g.save();
  g.beginPath(); g.rect(pad.l, pad.t - 2, pw, ph + 4); g.clip();
  right.forEach((s) => { if (!s.hidden) plot(s.data, syR, s); });
  left.forEach((s) => { if (!s.hidden) plot(s.data, syL, s); });
  g.restore();
}

/**
 * Small live sparkline: points [{t (s), v (-1..1)}] over the last `span`
 * seconds. Center line + filled band between the min and max reached.
 */
export function drawSpark(canvas, points, { span = 30, color, band = true } = {}) {
  const { g, W, H } = setup(canvas);
  const pad = 4; const ph = H - pad * 2;
  const sy = (v) => pad + (1 - (Math.max(-1, Math.min(1, v)) + 1) / 2) * ph;
  const line = cssVar('--line-strong', '#d6d4cf');
  g.strokeStyle = line; g.lineWidth = 1; g.setLineDash([2, 3]);
  g.beginPath(); g.moveTo(0, Math.round(sy(0)) + 0.5); g.lineTo(W, Math.round(sy(0)) + 0.5); g.stroke(); g.setLineDash([]);
  if (points.length < 2) return;
  const tEnd = points[points.length - 1].t; const tStart = tEnd - span;
  const sx = (t) => ((t - tStart) / span) * W;
  const c = color || cssVar('--data-1', '#3d6fa8');
  if (band) {
    let lo = 1; let hi = -1;
    for (const p of points) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; }
    g.globalAlpha = 0.1; g.fillStyle = c;
    g.fillRect(0, sy(hi), W, Math.max(1, sy(lo) - sy(hi)));
    g.globalAlpha = 1;
  }
  g.strokeStyle = c; g.lineWidth = 2; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  points.forEach((p, i) => { const px = sx(p.t); const py = sy(p.v); if (i === 0) g.moveTo(px, py); else g.lineTo(px, py); });
  g.stroke();
  const last = points[points.length - 1];
  g.fillStyle = c; g.beginPath(); g.arc(sx(last.t) - 3, sy(last.v), 3.5, 0, Math.PI * 2); g.fill();
}

function niceCeil(v) {
  if (v <= 10) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Parse the session CSV into column arrays keyed by header name. */
export function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines.shift().split(',');
  const cols = Object.fromEntries(header.map((h) => [h, []]));
  for (const line of lines) {
    const parts = line.split(',');
    if (parts.length !== header.length) continue;
    header.forEach((h, i) => { const n = Number(parts[i]); cols[h].push(Number.isNaN(n) ? parts[i] : n); });
  }
  return cols;
}
