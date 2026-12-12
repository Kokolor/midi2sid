// Fenêtre d'assignation des canaux MIDI aux trois voix SID.

import { h, GM, CHAN_COLORS, VOICE_COLORS, noteShort, setupCanvas, fmtTime, FRAME_RATE, clone, toast } from './util.js';
import { api, parseRender } from './audio.js';
import { t } from './i18n.js';
import { layerFromSong } from './tracks.js';

const MODES = [
  ['last', 'Dernière note jouée'],
  ['high', 'Note la plus aiguë'],
  ['low', 'Note la plus grave'],
  ['arp', 'Arpège d\'accords'],
];

export function openMapping(app, data, fileName) {
  const song = data.song;
  const maps = clone(app.state.mapping && app.state.mappingFor === song ? app.state.mapping : data.suggestion);
  const instruments = app.project && app.project.instruments ? app.project.instruments : app.presets;
  const chanByNum = new Map(song.channels.map((c) => [c.id, c]));
  const chColor = (c) => (c.is_drum ? '#f472b6' : CHAN_COLORS[c.id % 16]);
  const chLabel = (c) => (c.is_drum ? 'Batterie' : GM[c.program] || 'Programme ' + c.program);
  const secs = song.length / FRAME_RATE;
  // canaux partagés par plusieurs pistes (export de DAW)
  const seen = new Set(), dupChan = new Set();
  for (const c of song.channels) { if (seen.has(c.channel)) dupChan.add(c.channel); seen.add(c.channel); }
  const srcLabel = (c) => (dupChan.has(c.channel) ? `${c.channel + 1}.${c.track}` : String(c.channel + 1));

  const modal = app.modal;
  let previewing = null;

  const stopPreview = () => {
    if (app.engine.preview) { try { app.engine.preview.stop(); } catch { /* */ } }
    if (previewing) previewing.textContent = previewing.dataset.label;
    previewing = null;
  };

  async function preview(btn, voiceMaps) {
    if (previewing === btn) { stopPreview(); return; }
    stopPreview();
    btn.dataset.label = btn.textContent;
    btn.textContent = '…';
    previewing = btn;
    try {
      const project = await api.json('/api/arrange', { midi: song, voices: voiceMaps, instruments, chip: app.chip() });
      project.length = Math.min(project.length, Math.round(FRAME_RATE * 25));
      const res = parseRender(await api.jsonToBinary('/api/render', { project, mute: [false, false, false] }));
      if (previewing !== btn) return;
      app.engine.pause();
      app.engine.playOneShot(res);
      btn.textContent = '■';
      app.engine.preview.onended = () => { if (previewing === btn) stopPreview(); };
    } catch (e) {
      toast(e.message, 'error');
      stopPreview();
    }
  }

  // ------------------------------------------------ colonne des canaux
  const chanList = h('div.chan-list');
  const voiceCols = h('div.vcols');

  function assignedVoices(ch) {
    return maps.map((m, i) => (m.sources.includes(ch) ? i : -1)).filter((i) => i >= 0);
  }

  function renderChans() {
    chanList.replaceChildren();
    for (const c of song.channels) {
      const cv = h('canvas');
      const dots = h('div.chan-dots', assignedVoices(c.id).map((v) => h('i', { style: { background: VOICE_COLORS[v] }, title: 'Voix ' + (v + 1) })));
      const playBtn = h('button.play-chan', { title: 'Écouter ce canal seul', onclick: (e) => {
        e.stopPropagation();
        const v = assignedVoices(c.id)[0];
        const m = v != null ? { ...maps[v], sources: [c.id] } : { sources: [c.id], instrument: c.is_drum ? -1 : 0, mode: c.polyphony > 1 ? 'high' : 'last', transpose: 0 };
        preview(playBtn, [m, { sources: [], instrument: 0, mode: 'last' }, { sources: [], instrument: 0, mode: 'last' }]);
      } }, '▶');
      const card = h('div.chan' + (assignedVoices(c.id).length ? '.assigned' : ''), { draggable: 'true' },
        h('div.chan-top',
          h('span.chan-badge', { style: { background: chColor(c) } }, srcLabel(c)),
          h('div.chan-name', c.name || chLabel(c), h('small', `${c.name ? chLabel(c) + ' · ' : ''}canal ${c.channel + 1}${dupChan.has(c.channel) ? ' · piste ' + c.track : ''}`)),
          playBtn),
        dots,
        cv,
        h('div.chan-meta',
          h('span.tag', c.notes.length + ' notes'),
          h('span.tag', `${noteShort(c.min_pitch)}–${noteShort(c.max_pitch)}`),
          c.is_drum ? h('span.tag.drum', 'percussions') : c.polyphony > 1 ? h('span.tag.hot', `poly ${c.polyphony}`) : h('span.tag', 'mono')));
      card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(c.id)); card.classList.add('dragging'); });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      chanList.append(card);
      requestAnimationFrame(() => drawChannel(cv, c, song.length, chColor(c)));
    }
  }

  // ------------------------------------------------ colonnes des voix
  function renderVoices() {
    voiceCols.replaceChildren();
    maps.forEach((m, vi) => {
      const col = h('div.vcol', { style: { '--vc': VOICE_COLORS[vi] } });
      const srcs = m.sources.map((ch) => chanByNum.get(ch)).filter(Boolean);
      const box = h('div.dropbox' + (srcs.length ? '' : '.empty'));
      if (!srcs.length) box.append(h('div', 'Glissez un canal ici', h('br'), h('small', '(voix vide = silence)')));
      for (const c of srcs) {
        box.append(h('div.src-chip',
          h('span.chan-badge', { style: { background: chColor(c) } }, srcLabel(c)),
          h('span', c.name || chLabel(c)),
          h('button', { title: 'Retirer', onclick: () => { m.sources = m.sources.filter((x) => x !== c.id); refresh(); } }, '×')));
      }
      const addSel = h('select', h('option', { value: '' }, '+ Ajouter un canal…'),
        song.channels.filter((c) => !m.sources.includes(c.id)).map((c) => h('option', { value: String(c.id) }, `${srcLabel(c)} · ${c.name || chLabel(c)}`)));
      addSel.onchange = () => { if (addSel.value !== '') { m.sources.push(+addSel.value); autoInstr(m); refresh(); } };

      const instSel = h('select',
        h('option', { value: '-1' }, 'Kit batterie automatique'),
        instruments.map((ins, i) => h('option', { value: String(i) }, `${String(i).padStart(2, '0')} · ${ins.name}`)));
      instSel.value = String(m.instrument);
      instSel.onchange = () => { m.instrument = +instSel.value; };

      const modeSel = h('select', MODES.map(([v, l]) => h('option', { value: v }, l)));
      modeSel.value = m.mode;
      modeSel.onchange = () => { m.mode = modeSel.value; if (m.mode === 'arp' && m.instrument === 0) { m.instrument = 3; instSel.value = '3'; } };

      const tpOut = h('output', fmtTp(m.transpose || 0));
      const tp = (d) => { m.transpose = Math.max(-36, Math.min(36, (m.transpose || 0) + d)); tpOut.textContent = fmtTp(m.transpose); };
      const playBtn = h('button.btn.small', { onclick: () => preview(playBtn, maps.map((mm, j) => (j === vi ? mm : { ...mm, sources: [] }))) }, '▶ Écouter la voix');

      col.append(
        h('div.vcol-head', h('span.vc-num', String(vi + 1)), h('div', h('b', 'Voix ' + (vi + 1)), h('small', ['Mélodie conseillée', 'Basse conseillée', 'Batterie / accords'][vi]))),
        box, addSel,
        h('div', h('div.lbl', 'Instrument'), instSel),
        h('div', h('div.lbl', 'Polyphonie → mono'), modeSel),
        h('div', h('div.lbl', 'Transposition'), h('div.tp',
          h('button.btn.small', { onclick: () => tp(-12) }, '−8ve'), h('button.btn.small', { onclick: () => tp(-1) }, '−1'),
          tpOut,
          h('button.btn.small', { onclick: () => tp(1) }, '+1'), h('button.btn.small', { onclick: () => tp(12) }, '+8ve'))),
        playBtn);
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
      col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); });
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('over');
        const ch = +e.dataTransfer.getData('text/plain');
        if (!Number.isNaN(ch) && !m.sources.includes(ch)) { m.sources.push(ch); autoInstr(m); refresh(); }
      });
      voiceCols.append(col);
    });
  }

  function autoInstr(m) {
    const srcs = m.sources.map((ch) => chanByNum.get(ch)).filter(Boolean);
    if (srcs.length === 1 && srcs[0].is_drum) m.instrument = -1;
    else if (m.instrument === -1 && !srcs.some((c) => c.is_drum)) m.instrument = 0;
    if (srcs.length === 1 && !srcs[0].is_drum && srcs[0].polyphony >= 3 && m.mode === 'last') { m.mode = 'arp'; m.instrument = 3; }
  }

  function refresh() { renderChans(); renderVoices(); }

  const head = h('div.modal-head',
    h('div', h('h2', 'Assigner les canaux MIDI aux voix SID'),
      h('div.sub', `${fileName || song.name || 'MIDI'} · ${song.channels.length} source${song.channels.length > 1 ? 's' : ''} · ${Math.round(song.bpm)} BPM · ${fmtTime(secs)}`)),
    h('button.ibtn.x', { onclick: close, title: 'Fermer' }, '✕'));
  const body = h('div.modal-body', h('div.mapping',
    h('div.mcol', h('h3', 'Canaux MIDI — glissez-les vers une voix'), chanList),
    h('div.mcol', h('h3', '3 voix du SID 6581 — monophoniques'), voiceCols,
      h('p.hint', { style: { marginTop: '12px' } }, 'Astuce C64 : mélangez batterie et basse sur une même voix pour libérer une voix. Avec « Arpège d\'accords », les accords sont joués en arpège rapide à 50 Hz, le son typique des musiques C64.'))));
  const mixBtn = h('button.btn', { onclick: () => preview(mixBtn, maps) }, '▶ Écouter le mélange');
  const foot = h('div.modal-foot',
    h('button.btn.ghost', { onclick: () => { maps.splice(0, 3, ...clone(data.suggestion)); refresh(); } }, 'Proposition automatique'),
    h('button.btn.ghost', { onclick: () => { maps.forEach((m) => { m.sources = []; }); refresh(); } }, 'Tout vider'),
    h('div.spacer'),
    mixBtn,
    h('button.btn.primary', { onclick: convert }, 'Convertir et éditer →'));

  async function convert() {
    stopPreview();
    if (data.onApply) { modal.close(); data.onApply(clone(maps)); return; }
    try {
      const keep = app.project && app.state.mappingFor === song;
      const project = await api.json('/api/arrange', { midi: song, voices: maps, instruments, chip: app.chip() });
      if (project.title === 'Sans titre') project.title = t('Sans titre');
      if (keep) { project.title = app.project.title; project.author = app.project.author; project.released = app.project.released; }
      app.state.mapping = clone(maps);
      app.state.mappingFor = song;
      modal.close();
      project.midi = layerFromSong(song, maps, project);
      app.loadProject(project, { fromMidi: data, label: 'Conversion MIDI' });
      const n = project.voices.reduce((a, v) => a + v.notes.length, 0);
      toast(`Conversion terminée : ${n} notes sur 3 voix.`, 'ok');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function close() { stopPreview(); modal.close(); }

  modal.open([head, body, foot], { onClose: stopPreview });
  refresh();
}

function fmtTp(v) { return v === 0 ? '0' : (v > 0 ? '+' : '') + v; }

function drawChannel(cv, c, length, color) {
  const { ctx, w, h: hh } = setupCanvas(cv);
  ctx.clearRect(0, 0, w, hh);
  const lo = c.min_pitch, range = Math.max(6, c.max_pitch - c.min_pitch + 1);
  const sx = w / Math.max(1, length);
  ctx.fillStyle = color;
  for (const n of c.notes) {
    const y = 2 + (1 - (n.pitch - lo + 0.5) / range) * (hh - 4);
    ctx.globalAlpha = 0.45 + (n.vel / 127) * 0.55;
    ctx.fillRect(n.start * sx, y - 1, Math.max(1, n.len * sx), 2);
  }
  ctx.globalAlpha = 1;
}
