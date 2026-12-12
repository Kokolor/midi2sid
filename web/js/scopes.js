// Oscilloscopes reconstruits à partir des registres SID de chaque trame.

import { setupCanvas, sidFreqToPitch } from './util.js';

let noiseSeed = 1;
function rnd() { noiseSeed = (noiseSeed * 1103515245 + 12345) & 0x7fffffff; return noiseSeed / 0x7fffffff; }

/** Valeur d'onde (-1..1) pour une phase 0..1 selon le registre de contrôle. */
function waveAt(ctrl, phase, pw) {
  const sel = ctrl >> 4;
  if (!sel) return 0;
  let v = 1, any = false;
  const tri = phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4;
  const saw = phase * 2 - 1;
  const pul = phase >= pw ? 1 : -1;
  // combinaison approximative (ET logique -> min des formes)
  if (sel & 8) return rnd() * 2 - 1;
  if (sel & 1) { v = tri; any = true; }
  if (sel & 2) { v = any ? Math.min(v, saw) : saw; any = true; }
  if (sel & 4) { v = any ? (pul > 0 ? v : -1) : pul; }
  return v;
}

export function drawScope(cv, regs, voice, color, opts = {}) {
  const { ctx, w, h } = setupCanvas(cv);
  ctx.clearRect(0, 0, w, h);
  // grille
  ctx.strokeStyle = 'rgba(139,123,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < w; x += w / 8) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, h); }
  ctx.moveTo(0, h / 2 + .5); ctx.lineTo(w, h / 2 + .5);
  ctx.stroke();
  if (!regs) {
    ctx.strokeStyle = color + '55';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    return null;
  }
  const b = voice * 7;
  const freq = regs[b] | (regs[b + 1] << 8);
  const pw = ((regs[b + 2] | ((regs[b + 3] & 15) << 8)) / 4096) || 0.5;
  const ctrl = regs[b + 4];
  const env = regs[25 + voice] / 255;
  const pitch = sidFreqToPitch(freq);
  const hz = freq * 985248 / 16777216;
  const cycles = Math.max(1, Math.min(10, 1 + Math.log2(Math.max(hz, 30) / 55) * 1.4));
  const amp = env * (h / 2 - 4);

  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = opts.glow ?? 8;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  const steps = Math.ceil(w);
  noiseSeed = (freq * 7 + 13) | 1;
  for (let i = 0; i <= steps; i++) {
    const ph = ((i / steps) * cycles) % 1;
    const y = h / 2 - waveAt(ctrl, ph, pw) * amp;
    if (i === 0) ctx.moveTo(i, y); else ctx.lineTo(i, y);
  }
  ctx.stroke();
  ctx.restore();
  return { freq, pitch, ctrl, env, gate: ctrl & 1 };
}

export function waveName(ctrl) {
  const n = [];
  if (ctrl & 0x10) n.push('TRI');
  if (ctrl & 0x20) n.push('SAW');
  if (ctrl & 0x40) n.push('PUL');
  if (ctrl & 0x80) n.push('NOI');
  if (ctrl & 0x02) n.push('SYNC');
  if (ctrl & 0x04) n.push('RING');
  return n.join('+') || '—';
}
