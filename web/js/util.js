// Utilitaires partagés.

import { getLang } from './i18n.js';

export const FRAME_RATE = 985248 / 19656; // 50.1246 Hz (PAL)
export const VOICE_COLORS = ['#4fd1c5', '#f472b6', '#facc15'];
export const MIN_PITCH = 12;
export const MAX_PITCH = 107;

const NAMES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const NAMES_EN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (p) => (getLang() === 'fr' ? NAMES : NAMES_EN)[p % 12] + (Math.floor(p / 12) - 1);
export const noteShort = (p) => NAMES_EN[p % 12] + (Math.floor(p / 12) - 1);
/** Batterie General MIDI -> instrument du kit SID (même table que le serveur). */
export function gmDrumInstr(n) {
  if (n === 35 || n === 36) return 4;
  if (n >= 37 && n <= 40) return 5;
  if ([42, 44, 54, 69, 70, 82].includes(n)) return 6;
  if ([41, 43, 45, 47, 48, 50].includes(n) || (n >= 60 && n <= 68)) return 8;
  if ([46, 49, 51, 52, 53, 55, 57, 59].includes(n)) return 7;
  return 6;
}
/** Noms courts des percussions General MIDI les plus utilisées. */
export const GM_DRUM_NAMES = { 35: 'Kick 2', 36: 'Kick', 37: 'Rim', 38: 'Snare', 39: 'Clap', 40: 'Snare 2', 41: 'Tom LL', 42: 'HH fermé', 43: 'Tom L', 44: 'HH pédale', 45: 'Tom M', 46: 'HH ouvert', 47: 'Tom MH', 48: 'Tom H', 49: 'Crash', 50: 'Tom HH', 51: 'Ride', 53: 'Ride bell', 55: 'Splash', 57: 'Crash 2', 59: 'Ride 2' };

export const isBlack = (p) => [1, 3, 6, 8, 10].includes(p % 12);
export const pitchClassName = (pc) => (getLang() === 'fr' ? NAMES : NAMES_EN)[pc];

/** Gammes : [identifiant, nom, intervalles]. */
export const SCALES = [
  ['chromatic', 'Chromatique (aucune)', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  ['major', 'Majeur', [0, 2, 4, 5, 7, 9, 11]],
  ['minor', 'Mineur naturel', [0, 2, 3, 5, 7, 8, 10]],
  ['harmonic', 'Mineur harmonique', [0, 2, 3, 5, 7, 8, 11]],
  ['melodic', 'Mineur mélodique', [0, 2, 3, 5, 7, 9, 11]],
  ['dorian', 'Dorien', [0, 2, 3, 5, 7, 9, 10]],
  ['phrygian', 'Phrygien', [0, 1, 3, 5, 7, 8, 10]],
  ['lydian', 'Lydien', [0, 2, 4, 6, 7, 9, 11]],
  ['mixolydian', 'Mixolydien', [0, 2, 4, 5, 7, 9, 10]],
  ['locrian', 'Locrien', [0, 1, 3, 5, 6, 8, 10]],
  ['pentamaj', 'Pentatonique majeure', [0, 2, 4, 7, 9]],
  ['pentamin', 'Pentatonique mineure', [0, 3, 5, 7, 10]],
  ['blues', 'Blues', [0, 3, 5, 6, 7, 10]],
];

/** Masque des 12 classes de hauteur appartenant à la gamme. */
export function scaleMask(scale) {
  const def = SCALES.find((s) => s[0] === (scale && scale.mode)) || SCALES[0];
  const root = (scale && scale.root) || 0;
  const m = new Array(12).fill(false);
  for (const iv of def[2]) m[(root + iv) % 12] = true;
  return m;
}

// Profils de Krumhansl-Kessler (majeur / mineur).
const KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** Devine la tonalité (majeur / mineur) d'après la durée des notes jouées. */
export function detectScale(project) {
  const hist = new Array(12).fill(0);
  const isDrum = (ins) => ins && ins.wave && ins.wave.some((w) => w.absolute);
  for (const v of project.voices) {
    for (const n of v.notes) {
      if (isDrum(project.instruments[n.instr])) continue;
      const pcs = n.chord && n.chord.length > 1 ? n.chord.map((o) => n.pitch + o) : [n.pitch];
      for (const p of pcs) hist[((p % 12) + 12) % 12] += Math.sqrt(n.len);
    }
  }
  if (!hist.some((x) => x > 0)) return { root: 0, mode: 'major' };
  const corr = (prof, root) => {
    const xs = hist, ys = hist.map((_, i) => prof[(i - root + 12) % 12]);
    const mx = xs.reduce((a, b) => a + b) / 12, my = ys.reduce((a, b) => a + b) / 12;
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < 12; i++) { num += (xs[i] - mx) * (ys[i] - my); dx += (xs[i] - mx) ** 2; dy += (ys[i] - my) ** 2; }
    return num / Math.sqrt(dx * dy || 1);
  };
  let best = { root: 0, mode: 'major', r: -2 };
  for (let root = 0; root < 12; root++) {
    const a = corr(KK_MAJ, root), b = corr(KK_MIN, root);
    if (a > best.r) best = { root, mode: 'major', r: a };
    if (b > best.r) best = { root, mode: 'minor', r: b };
  }
  return { root: best.root, mode: best.mode };
}

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

/** Petit constructeur DOM : h('div.cls#id', {attrs}, ...enfants) */
export function h(tag, attrs, ...children) {
  const m = tag.match(/^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs); attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function debounce(fn, ms) {
  let t = 0;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function fmtTime(sec) {
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60), c = Math.floor((sec * 100) % 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

export function toast(msg, kind = '') {
  const t = h('div.toast' + (kind ? '.' + kind : ''), msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => { t.style.transition = '.3s'; t.style.opacity = '0'; }, kind === 'error' ? 6000 : 3200);
  setTimeout(() => t.remove(), kind === 'error' ? 6400 : 3600);
}

export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const clone = (o) => JSON.parse(JSON.stringify(o));

export function setupCanvas(cv) {
  const dpr = window.devicePixelRatio || 1;
  const r = cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), hh = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

export function roundRect(ctx, x, y, w, hgt, r) {
  r = Math.min(r, w / 2, hgt / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + hgt, r);
  ctx.arcTo(x + w, y + hgt, x, y + hgt, r);
  ctx.arcTo(x, y + hgt, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fréquence SID (registre 16 bits) -> hauteur MIDI fractionnaire. */
export function sidFreqToPitch(f) {
  if (f <= 0) return -1;
  const hz = f * 985248 / 16777216;
  return 69 + 12 * Math.log2(hz / 440);
}

export const GM = ['Acoustic Grand Piano', 'Bright Piano', 'Electric Grand', 'Honky-tonk', 'E.Piano 1', 'E.Piano 2', 'Harpsichord', 'Clavinet', 'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer', 'Drawbar Organ', 'Perc. Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion', 'Nylon Guitar', 'Steel Guitar', 'Jazz Guitar', 'Clean Guitar', 'Muted Guitar', 'Overdrive Guitar', 'Distortion Guitar', 'Guitar Harmonics', 'Acoustic Bass', 'Finger Bass', 'Pick Bass', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2', 'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato', 'Harp', 'Timpani', 'Strings', 'Slow Strings', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit', 'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2', 'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet', 'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina', 'Square Lead', 'Saw Lead', 'Calliope Lead', 'Chiff Lead', 'Charang', 'Voice Lead', 'Fifths Lead', 'Bass + Lead', 'New Age Pad', 'Warm Pad', 'Polysynth', 'Choir Pad', 'Bowed Pad', 'Metallic Pad', 'Halo Pad', 'Sweep Pad', 'Rain', 'Soundtrack', 'Crystal', 'Atmosphere', 'Brightness', 'Goblins', 'Echoes', 'Sci-fi', 'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai', 'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal', 'Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone', 'Helicopter', 'Applause', 'Gunshot'];

export const CHAN_COLORS = ['#60a5fa', '#34d399', '#f59e0b', '#a78bfa', '#f87171', '#22d3ee', '#fb923c', '#a3e635', '#e879f9', '#f472b6', '#2dd4bf', '#fbbf24', '#818cf8', '#4ade80', '#fda4af', '#93c5fd'];
