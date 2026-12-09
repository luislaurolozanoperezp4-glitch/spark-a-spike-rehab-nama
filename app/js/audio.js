// Sounds (Web Audio API, no files) and speech (speechSynthesis, if available).
// All feedback is positive: there is deliberately no "error" or "fail" sound.

let ctx = null;
export const prefs = {
  sound: localStorage.getItem('sound') !== 'off',
  voice: localStorage.getItem('voice') !== 'off',
};

export function setSound(on) { prefs.sound = on; localStorage.setItem('sound', on ? 'on' : 'off'); }
export function setVoice(on) { prefs.voice = on; localStorage.setItem('voice', on ? 'on' : 'off'); if (!on) speechSynthesis?.cancel(); }

/** Browsers only allow audio after a user gesture: call from a click handler. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, start, dur, { type = 'sine', vol = 0.25 } = {}) {
  if (!ctx || !prefs.sound) return;
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  // Soft attack/release: no clicks, gentle on sensitive ears.
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/** N friendly beeps (used to announce numbers). Zero = one soft low "boop". */
export function beeps(n) {
  if (n <= 0) { tone(330, 0, 0.5, { type: 'triangle', vol: 0.2 }); return; }
  for (let i = 0; i < n; i++) tone(880, i * 0.38, 0.22, { type: 'sine', vol: 0.25 });
}

export function success() {
  // Happy rising arpeggio (C major) with a little sparkle on top.
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.11, 0.35, { type: 'triangle', vol: 0.22 }));
  tone(1568, 0.5, 0.4, { type: 'sine', vol: 0.12 });
}

export function click() { tone(660, 0, 0.08, { type: 'sine', vol: 0.12 }); }
export function started() { tone(523.25, 0, 0.15); tone(783.99, 0.15, 0.25); }
export function stopped() { tone(392, 0, 0.3, { type: 'triangle', vol: 0.2 }); }
export function chime() { tone(1046.5, 0, 0.3, { type: 'sine', vol: 0.15 }); }

export function speak(text, lang = 'es-MX') {
  if (!prefs.voice || !('speechSynthesis' in window) || !text) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.85;   // a bit slower: clearer for young children
    u.pitch = 1.15;
    const voice = speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith(lang.slice(0, 2)));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  } catch { /* speech is optional */ }
}
