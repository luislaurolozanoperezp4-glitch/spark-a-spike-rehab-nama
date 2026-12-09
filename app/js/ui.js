// Small DOM helpers, toasts, modals, PIN pad and press-and-hold buttons.
import { t } from './i18n.js';
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Create an element: h('div', {class: 'x', onclick: fn}, 'text', child) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(message, kind = '', ms = 3500) {
  const el = h('div', { class: `toast ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, message);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

/**
 * Generic modal. Resolves with the `value` of the pressed action, or null if
 * dismissed. `body` may be a Node or a string.
 */
export function modal({ title, body, actions = [{ label: t('common.close'), value: null }], onOpen }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey); prevFocus?.focus?.(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      title ? h('h2', {}, title) : null,
      typeof body === 'string' ? h('p', {}, body) : body,
      h('div', { class: 'modal-actions' },
        actions.map((a) => h('button', {
          class: `btn ${a.kind || 'btn-ghost'}`, type: 'button', onclick: () => close(a.value),
        }, a.label))));
    const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) close(null); } }, box);
    $('#modalRoot').append(back);
    document.addEventListener('keydown', onKey);
    (box.querySelector('input, .btn-primary, .btn-go, button') || box).focus();
    onOpen?.(box, close);
  });
}

export function confirmDialog(text, okLabel, danger = false) {
  return modal({
    title: t('common.confirm'),
    body: text,
    actions: [
      { label: t('common.cancel'), value: false },
      { label: okLabel || t('common.ok'), value: true, kind: danger ? 'btn-danger-soft' : 'btn-primary' },
    ],
  }).then((v) => v === true);
}

/** Numeric PIN pad. Resolves with the PIN string, or null if cancelled. */
export function pinPad(title = t('set.enter_pin')) {
  let pin = '';
  const dots = h('div', { class: 'pin-dots', 'aria-live': 'polite' });
  const render = () => { dots.textContent = pin ? '●'.repeat(pin.length) : '—'; };
  render();
  let closeFn;
  const press = (d) => {
    if (d === 'del') pin = pin.slice(0, -1);
    else if (d === 'ok') { closeFn?.(pin || null); return; }
    else if (pin.length < 8) pin += d;
    render();
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
  const pad = h('div', { class: 'pinpad' }, keys.map((k) => h('button', {
    type: 'button', onclick: () => press(k), class: k === 'ok' ? 'pin-ok' : undefined,
    'aria-label': k === 'del' ? t('common.delete') : k === 'ok' ? t('common.ok') : k,
    html: k === 'del' ? icon('back', 24) : k === 'ok' ? icon('check', 24) : undefined,
  }, k === 'del' || k === 'ok' ? null : k)));
  const onKey = (e) => {
    // preventDefault: otherwise Enter would also "click" whatever gets focus
    // after the modal closes (e.g. reopen the PIN pad).
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
    else if (e.key === 'Enter') { e.preventDefault(); press('ok'); }
  };
  document.addEventListener('keydown', onKey);
  return modal({
    title,
    body: h('div', {}, dots, pad),
    actions: [{ label: t('common.cancel'), value: null }],
    onOpen: (_box, close) => { closeFn = close; },
  }).then((v) => { document.removeEventListener('keydown', onKey); return v; });
}

/**
 * Press-and-hold behaviour that is robust on touch screens: start on
 * pointerdown, end on up/cancel/leave/lost capture or when the page hides.
 */
export function holdButton(el, onStart, onEnd) {
  let active = false;
  const end = () => { if (!active) return; active = false; el.classList.remove('pressed'); onEnd(); };
  el.addEventListener('pointerdown', (e) => {
    if (el.disabled) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    active = true;
    el.classList.add('pressed');
    onStart();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => el.addEventListener(ev, end));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', end);
  return end;
}

export const fmt = {
  num: (v, d = 0) => (v === undefined || v === null || Number.isNaN(v) ? '—' : Number(v).toFixed(d)),
  duration(s) {
    s = Math.max(0, Math.round(s || 0));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  },
  bytes(b) {
    if (!b && b !== 0) return '—';
    return b > 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${(b / 1024).toFixed(0)} KB`;
  },
};

/** Throttle helper (leading + trailing). */
export function throttle(fn, ms) {
  let last = 0; let timer = null; let lastArgs;
  return (...args) => {
    lastArgs = args;
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(...args); }
    else if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); fn(...lastArgs); }, ms - (now - last));
  };
}
