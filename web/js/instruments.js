// Panneau d'édition des instruments SID.

import { h, setupCanvas, clone } from './util.js';
import { t } from './i18n.js';

const ATTACK_MS = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
const DECAY_MS = ATTACK_MS.map((v) => v * 3);
const fmtMs = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(ms >= 10000 ? 0 : 1) + ' s' : ms + ' ms');

const BITS = [
  [0x10, 'T', 'Triangle'],
  [0x20, 'S', 'Dent de scie'],
  [0x40, 'P', 'Impulsion (pulse)'],
  [0x80, 'N', 'Bruit'],
  [0x02, 'Sy', 'Synchro dure (voix précédente)'],
  [0x04, 'R', 'Modulation en anneau'],
];

export function blankInstrument(name = t('Nouvel instrument')) {
  return {
    name, category: t('Perso'), attack: 0, decay: 9, sustain: 10, release: 8,
    wave: [{ wave: 0x40, note: 0, absolute: false }], wave_loop: 0,
    pw_start: 0x800, pw_min: 0x200, pw_max: 0xe00, pw_speed: 0,
    vib_delay: 0, vib_speed: 6, vib_depth: 0,
    filter: false, filter_type: 1, cutoff: 0x60, resonance: 8, filter_sweep: 0, hard_restart: true,
  };
}

export class InstrumentPanel {
  constructor(root, app) {
    this.root = root;
    this.app = app;
  }

  get list() { return this.app.project.instruments; }
  get cur() { return this.list[this.app.state.curInstr] || this.list[0]; }

  usage() {
    const u = new Array(this.list.length).fill(0);
    for (const v of this.app.project.voices) for (const n of v.notes) if (u[n.instr] != null) u[n.instr]++;
    return u;
  }

  render() {
    if (!this.app.project) return;
    const r = this.root;
    r.replaceChildren();
    const use = this.usage();
    const listEl = h('div.ilist');
    this.list.forEach((ins, i) => {
      const it = h('div.iitem' + (i === this.app.state.curInstr ? '.on' : ''),
        { onclick: () => { this.app.setCurInstr(i); }, ondblclick: () => this.app.previewInstrument(i) },
        h('span.idx', String(i).padStart(2, '0')),
        h('span.nm', ins.name),
        use[i] ? h('span.use', '×' + use[i]) : null,
        h('span.cat', ins.category || '—'));
      listEl.append(it);
    });
    r.append(listEl);
    requestAnimationFrame(() => listEl.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));

    r.append(h('div.irow',
      h('button.btn.small', { onclick: () => this.app.previewInstrument(this.app.state.curInstr), title: 'Écouter (double-clic dans la liste)' }, '▶ Tester'),
      h('button.btn.small', { onclick: () => this.add(false), title: 'Nouvel instrument' }, '+ Nouveau'),
      h('button.btn.small', { onclick: () => this.add(true), title: 'Dupliquer' }, 'Dupliquer'),
      h('button.btn.small.danger', { onclick: () => this.remove(), title: 'Supprimer' }, 'Suppr.'),
    ));

    const ins = this.cur;
    if (!ins) return;
    const changed = (preview = false) => {
      this.app.instrumentsChanged();
      if (preview) this.app.previewInstrument(this.app.state.curInstr);
    };

    // ---- nom
    const name = h('input', { type: 'text', value: ins.name, style: { flex: 1, minWidth: 0 } });
    name.addEventListener('input', () => { ins.name = name.value; listEl.querySelector('.on .nm').textContent = ins.name; this.app.instrumentsChanged(true); });
    const cat = h('input', { type: 'text', value: ins.category || '', placeholder: 'Catégorie', style: { width: '90px' } });
    cat.addEventListener('input', () => { ins.category = cat.value; this.app.instrumentsChanged(true); });
    r.append(h('div.sect', h('h4', 'Instrument'), h('div', { style: { display: 'flex', gap: '6px' } }, name, cat),
      h('label.check', { style: { marginTop: '8px' }, title: 'Coupe le gate et remet l\'ADSR à zéro 2 trames avant chaque note : attaque nette et sans le bogue ADSR' },
        checkbox(ins.hard_restart, (v) => { ins.hard_restart = v; changed(); }), 'Hard restart (attaque nette)')));

    // ---- ADSR
    const adsrCv = h('canvas.adsr');
    const drawAdsr = () => this.drawAdsr(adsrCv, ins);
    const knob = (key, label, ms) => {
      const out = h('b', ins[key].toString(16).toUpperCase());
      const sm = h('small', ms ? fmtMs(ms[ins[key]]) : Math.round(ins[key] / 15 * 100) + ' %');
      const inp = h('input', { type: 'range', min: 0, max: 15, step: 1, value: ins[key] });
      inp.addEventListener('input', () => {
        ins[key] = +inp.value; out.textContent = ins[key].toString(16).toUpperCase();
        sm.textContent = ms ? fmtMs(ms[ins[key]]) : Math.round(ins[key] / 15 * 100) + ' %';
        drawAdsr(); changed();
      });
      inp.addEventListener('change', () => changed(true));
      return h('div.adsr-k', inp, out, h('small', label), sm);
    };
    r.append(h('div.sect', h('h4', 'Enveloppe ADSR'), adsrCv,
      h('div.adsr-wrap', knob('attack', 'Attaque', ATTACK_MS), knob('decay', 'Déclin', DECAY_MS), knob('sustain', 'Maintien', null), knob('release', 'Relâche', DECAY_MS))));
    requestAnimationFrame(drawAdsr);

    // ---- table d'ondes
    const wt = h('table.wtable');
    const renderWt = () => {
      wt.replaceChildren(h('tr', h('th', '#'), BITS.map(([, l]) => h('th', l)), h('th', 'Note'), h('th', { title: 'Note absolue (sinon décalage relatif)' }, 'Abs'), h('th', '')));
      ins.wave.forEach((st, i) => {
        const tr = h('tr' + (i === ins.wave_loop ? '.loop' : ''));
        tr.append(h('td', { title: i === ins.wave_loop ? 'Point de boucle' : '' }, (i === ins.wave_loop ? '↻' : '') + i));
        for (const [bit, l, title] of BITS) {
          const b = h('button.wbit' + (st.wave & bit ? '.on' : ''), { title }, l);
          b.onclick = () => { st.wave ^= bit; b.classList.toggle('on'); changed(true); };
          tr.append(h('td', b));
        }
        const nt = h('input', { type: 'number', value: st.note, min: st.absolute ? 0 : -64, max: st.absolute ? 95 : 63, title: st.absolute ? 'Note absolue 0..95 (48 = Do4)' : 'Décalage en demi-tons' });
        nt.addEventListener('change', () => { st.note = Math.max(st.absolute ? 0 : -64, Math.min(st.absolute ? 95 : 63, +nt.value | 0)); nt.value = st.note; changed(true); });
        tr.append(h('td', nt));
        tr.append(h('td', checkbox(st.absolute, (v) => { st.absolute = v; st.note = v ? 48 : 0; renderWt(); changed(true); })));
        tr.append(h('td', ins.wave.length > 1 ? h('button.del', { title: 'Supprimer l\'étape', onclick: () => {
          ins.wave.splice(i, 1); ins.wave_loop = Math.min(ins.wave_loop, ins.wave.length - 1); renderWt(); changed(true);
        } }, '×') : null));
        tr.addEventListener('dblclick', (e) => { if (e.target.tagName === 'TD') { ins.wave_loop = i; renderWt(); changed(true); } });
        wt.append(tr);
      });
    };
    renderWt();
    r.append(h('div.sect', h('h4', 'Table d\'ondes', h('span', { style: { display: 'flex', gap: '4px' } },
      h('button.btn.small', { onclick: () => { if (ins.wave.length < 32) { ins.wave.push({ ...ins.wave[ins.wave.length - 1] }); renderWt(); changed(); } } }, '+ Étape'))),
      wt, h('p.hint', 'Une étape par trame (1/50 s). Double-cliquez une ligne pour y placer la boucle ↻. Les notes absolues servent aux percussions.')));

    // ---- impulsion
    const pulse = h('div.sect', h('h4', 'Impulsion (PWM)'),
      slider('Largeur', ins.pw_start, 0, 4095, (v) => { ins.pw_start = v; changed(); }, (v) => Math.round(v / 40.95) + '%', () => changed(true)),
      slider('Min', ins.pw_min, 0, 4095, (v) => { ins.pw_min = v; changed(); }, (v) => Math.round(v / 40.95) + '%', () => changed(true)),
      slider('Max', ins.pw_max, 0, 4095, (v) => { ins.pw_max = v; changed(); }, (v) => Math.round(v / 40.95) + '%', () => changed(true)),
      slider('Vitesse', ins.pw_speed, 0, 255, (v) => { ins.pw_speed = v; changed(); }, (v) => (v ? v : 'off'), () => changed(true)));
    r.append(pulse);

    // ---- vibrato
    r.append(h('div.sect', h('h4', 'Vibrato'),
      slider('Profondeur', ins.vib_depth, 0, 7, (v) => { ins.vib_depth = v; changed(); }, (v) => (v ? v : 'off'), () => changed(true)),
      slider('Vitesse', ins.vib_speed, 2, 32, (v) => { ins.vib_speed = v; changed(); }, (v) => v, () => changed(true)),
      slider('Délai', ins.vib_delay, 0, 100, (v) => { ins.vib_delay = v; changed(); }, (v) => v + 'f', () => changed(true))));

    // ---- filtre
    const ftypes = h('div.ftypes');
    [[1, 'Passe-bas'], [2, 'Passe-bande'], [4, 'Passe-haut']].forEach(([bit, l]) => {
      const b = h('button.btn.small' + (ins.filter_type & bit ? '.primary' : ''), l);
      b.onclick = () => { ins.filter_type ^= bit; b.classList.toggle('primary'); changed(true); };
      ftypes.append(b);
    });
    const fbody = h('div', { style: { opacity: ins.filter ? 1 : 0.45 } }, ftypes,
      slider('Coupure', ins.cutoff, 0, 255, (v) => { ins.cutoff = v; changed(); }, (v) => '$' + v.toString(16).toUpperCase().padStart(2, '0'), () => changed(true)),
      slider('Résonance', ins.resonance, 0, 15, (v) => { ins.resonance = v; changed(); }, (v) => v, () => changed(true)),
      slider('Balayage', ins.filter_sweep, -32, 32, (v) => { ins.filter_sweep = v; changed(); }, (v) => (v > 0 ? '+' : '') + v, () => changed(true)));
    r.append(h('div.sect', h('h4', 'Filtre', h('label.check', checkbox(ins.filter, (v) => { ins.filter = v; fbody.style.opacity = v ? 1 : 0.45; changed(true); }), 'actif')),
      fbody, h('p.hint', 'Le SID n\'a qu\'un filtre : le dernier instrument filtré déclenché en impose les réglages.')));
  }

  drawAdsr(cv, ins) {
    const { ctx, w, h: hh } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, hh);
    const lw = (ms) => Math.log10(1 + ms) * 22;
    const a = lw(ATTACK_MS[ins.attack]), d = lw(DECAY_MS[ins.decay]), s = 34, rr = lw(DECAY_MS[ins.release]);
    const sc = (w - 12) / (a + d + s + rr);
    const top = 6, bot = hh - 6, sy = bot - (bot - top) * (ins.sustain / 15);
    let x = 6;
    ctx.beginPath();
    ctx.moveTo(x, bot);
    x += a * sc; ctx.lineTo(x, top);
    const xd = x + d * sc;
    ctx.bezierCurveTo(x + d * sc * 0.3, sy - (sy - top) * 0.2, xd - d * sc * 0.4, sy, xd, sy);
    x = xd + s * sc; ctx.lineTo(x, sy);
    const xr = x + rr * sc;
    ctx.bezierCurveTo(x + rr * sc * 0.3, bot - (bot - sy) * 0.2, xr - rr * sc * 0.4, bot, xr, bot);
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, 'rgba(139,123,255,0.35)');
    g.addColorStop(1, 'rgba(139,123,255,0)');
    ctx.lineTo(6, bot);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#8b7bff';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#8b7bff';
    ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = '600 9px Inter, sans-serif';
    ctx.fillText('A', 6 + a * sc / 2 - 3, hh - 8);
    ctx.fillText('D', 6 + (a + d / 2) * sc - 3, hh - 8);
    ctx.fillText('S', 6 + (a + d + s / 2) * sc - 3, hh - 8);
    ctx.fillText('R', 6 + (a + d + s + rr / 2) * sc - 3, hh - 8);
  }

  add(dup) {
    if (this.list.length >= 64) return;
    const ins = dup ? clone(this.cur) : clone({ ...blankInstrument(), ...{} });
    if (dup) ins.name = ins.name + ' (copie)';
    this.list.push(ins);
    this.app.setCurInstr(this.list.length - 1);
    this.app.instrumentsChanged();
    this.app.commit('Instrument ajouté');
  }

  remove() {
    if (this.list.length <= 1) return;
    const i = this.app.state.curInstr;
    const used = this.usage()[i];
    if (used && !confirm(t(`« ${this.list[i].name} » est utilisé par ${used} note(s). Elles passeront à l'instrument 0. Supprimer ?`))) return;
    this.list.splice(i, 1);
    for (const v of this.app.project.voices) for (const n of v.notes) {
      if (n.instr === i) n.instr = 0; else if (n.instr > i) n.instr--;
    }
    this.app.setCurInstr(Math.max(0, i - 1));
    this.app.instrumentsChanged();
    this.app.commit('Instrument supprimé');
  }
}

function checkbox(val, on) {
  const c = h('input', { type: 'checkbox' });
  c.checked = !!val;
  c.addEventListener('change', () => on(c.checked));
  return c;
}

function slider(label, val, min, max, on, fmt, onChange) {
  const out = h('output', fmt(val));
  const inp = h('input', { type: 'range', min, max, step: 1, value: val });
  inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); on(+inp.value); });
  if (onChange) inp.addEventListener('change', onChange);
  return h('div.krow', h('label', label), inp, out);
}
