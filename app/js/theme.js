// Color themes. Each theme is a set of CSS custom properties selected by
// <html data-theme="...">, defined in css/themes.css. Layout, spacing and
// typography are shared: a theme only changes the palette.
// The choice is stored in localStorage('theme'); "auto" follows the system
// light/dark setting. An inline script in index.html applies it before the
// first paint (no flash).

export const THEMES = [
  // id, swatches for the picker [background, surface, accent]
  { id: 'auto', swatch: ['#F9F9F8', '#1C1C1B', '#5E7C76'] },
  { id: 'neutral', swatch: ['#F9F9F8', '#FFFFFF', '#5E7C76'] },
  { id: 'sand', swatch: ['#FAF8F5', '#FFFFFF', '#A0755A'] },
  { id: 'sage', swatch: ['#F7F9F6', '#FFFFFF', '#6B8F71'] },
  { id: 'mist', swatch: ['#F7F8FA', '#FFFFFF', '#5C7393'] },
  { id: 'night', swatch: ['#161615', '#1F1F1E', '#8FB3AB'] },
  { id: 'ember', swatch: ['#0E0E0E', '#171717', '#FF8A1F'] },
  { id: 'contrast', swatch: ['#FFFFFF', '#FFFFFF', '#000000'] },
];
const IDS = THEMES.map((x) => x.id);
const KEY = 'theme';
const META = { neutral: '#F9F9F8', sand: '#FAF8F5', sage: '#F7F9F6', mist: '#F7F8FA', night: '#161615', ember: '#0E0E0E', contrast: '#FFFFFF' };
const media = window.matchMedia?.('(prefers-color-scheme: dark)');
const listeners = new Set();

export const getThemeChoice = () => {
  const v = localStorage.getItem(KEY);
  return IDS.includes(v) ? v : 'ember'; // default: orange & black
};

/** The concrete theme in effect ("auto" resolved). */
export function resolveTheme(choice = getThemeChoice()) {
  if (choice !== 'auto') return choice;
  return media?.matches ? 'night' : 'neutral';
}

export function applyTheme(choice = getThemeChoice()) {
  const theme = resolveTheme(choice);
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = META[theme] || '#F9F9F8';
  listeners.forEach((fn) => fn(theme));
}

export function setTheme(choice) {
  if (!IDS.includes(choice)) return;
  localStorage.setItem(KEY, choice);
  applyTheme(choice);
}

/** Subscribe to theme changes (canvas drawings need to repaint). */
export function onThemeChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Read a CSS custom property (for canvas drawing). */
export function cssVar(name, fallback = '') {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

media?.addEventListener?.('change', () => { if (getThemeChoice() === 'auto') applyTheme('auto'); });
