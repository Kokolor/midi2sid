// Couche MIDI d'un projet : pistes (instruments), patterns (notes) et playlist (clips).
// Les 3 voix SID sont recalculées (via /api/arrange) à partir de la playlist aplatie.
import { h, GM, CHAN_COLORS, FRAME_RATE, clone, clamp } from './util.js';
import { api } from './audio.js';
import { t } from './i18n.js';
import { patColor } from './playlist.js';

export const trackColor = (tr) => (tr.is_drum ? '#f472b6' : CHAN_COLORS[tr.id % 16]);
const isDrumInstr = (ins) => ins && (ins.wave || []).some((w) => w.absolute);
const barOf = (p) => p.frames_per_beat * p.beats_per_bar;

function track(id, name, program, isDrum, channel) {
  return { id, channel, track: id + 1, name, program, is_drum: isDrum };
}
function layer(tracks, notes, maps, length, name) {
  return { tracks, maps, patterns: [{ id: 0, name, length, notes }], clips: [{ p: 0, start: 0, lane: 0 }], cur: 0 };
}

/** Couche MIDI par défaut d'un nouveau projet. */
export function defaultMidiLayer(p) {
  return layer(
    [track(0, t('Mélodie'), 80, false, 0), track(1, t('Basse'), 38, false, 1), track(2, t('Batterie'), 0, true, 9)],
    {}, [
      { sources: [0], instrument: 0, mode: 'arp', transpose: 0 },
      { sources: [1], instrument: 1, mode: 'last', transpose: 0 },
      { sources: [2], instrument: -1, mode: 'last', transpose: 0 },
    ], Math.round(barOf(p) * 4), 'Pattern 1');
}

/** Couche MIDI construite depuis un MIDI importé (après assignation). */
export function layerFromSong(song, maps, p) {
  const notes = {};
  for (const c of song.channels) notes[c.id] = c.notes.map((n) => ({ start: n.start, len: n.len, pitch: n.pitch, vel: n.vel }));
  const bar = barOf(p);
  return layer(song.channels.map((c) => track(c.id, c.name || `Piste ${c.id + 1}`, c.program, c.is_drum, c.channel)),
    notes, clone(maps), Math.round(Math.max(bar, Math.ceil(song.length / bar) * bar)), t('Import'));
}

/** Couche MIDI déduite des 3 voix SID existantes. */
export function layerFromVoices(p) {
  const tracks = [], maps = [], notes = {};
  p.voices.forEach((v, i) => {
    const cnt = {};
    for (const n of v.notes) cnt[n.instr] = (cnt[n.instr] || 0) + 1;
    const best = +(Object.entries(cnt).sort((a, b) => b[1] - a[1])[0] || [0])[0];
    const drum = isDrumInstr(p.instruments[best]);
    let chords = false;
    notes[i] = [];
    for (const n of v.notes) {
      const offs = n.chord && n.chord.length > 1 ? n.chord : [0];
      if (offs.length > 1) chords = true;
      for (const o of offs) notes[i].push({ start: n.start, len: n.len, pitch: n.pitch + o, vel: 100 });
    }
    tracks.push(track(i, `${t('Voix')} ${i + 1}`, [80, 38, 81][i], drum, drum ? 9 : i));
    maps.push({ sources: [i], instrument: best, mode: chords ? 'arp' : 'last', transpose: 0 });
  });
  const bar = barOf(p);
  return layer(tracks, notes, maps, Math.round(Math.max(bar, Math.ceil(p.length / bar) * bar)), 'Pattern 1');
}

/** Ancien format (notes dans les pistes) -> patterns + playlist. */
export function migrateLayer(p) {
  const m = p.midi;
  if (!m || m.patterns) return;
  const notes = {};
  for (const tr of m.tracks) { notes[tr.id] = tr.notes || []; delete tr.notes; }
  Object.assign(m, layer(m.tracks, notes, m.maps, Math.round(p.length), 'Pattern 1'));
}

export const curPattern = (p) => p.midi.patterns.find((x) => x.id === p.midi.cur) || p.midi.patterns[0];

/** Nettoyage d'une liste de notes polyphonique : accords éclatés, doublons retirés. */
export function normalizeTrack(notes) {
  const out = [];
  for (const n of notes) {
    const start = Math.max(0, Math.round(n.start)), len = Math.max(1, Math.round(n.len)), vel = n.vel || 100;
    if (n.chord && n.chord.length > 1) {
      for (const o of n.chord) out.push({ start, len, pitch: clamp(Math.round(n.pitch + o), 0, 127), vel });
      continue;
    }
    Object.assign(n, { start, len, vel, pitch: clamp(Math.round(n.pitch), 0, 127) });
    delete n.chord; delete n.instr;
    out.push(n);
  }
  out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const seen = new Set();
  notes.splice(0, notes.length, ...out.filter((n) => { const k = n.start + ':' + n.pitch; if (seen.has(k)) return false; seen.add(k); return true; }));
}

/** Fin de la playlist, arrondie à la mesure. */
export function songLength(p) {
  const bar = barOf(p);
  let end = 0;
  for (const c of p.midi.clips) {
    const pat = p.midi.patterns.find((x) => x.id === c.p);
    if (pat) end = Math.max(end, c.start + pat.length);
  }
  return Math.round(Math.max(bar, Math.ceil(end / bar - 0.01) * bar));
}

/** Notes de chaque piste : playlist aplatie, ou un seul pattern. */
export function flatten(p, only = null) {
  const out = {};
  for (const tr of p.midi.tracks) out[tr.id] = [];
  const clips = only ? [{ p: only.id, start: 0 }] : p.midi.clips;
  for (const c of clips) {
    const pat = p.midi.patterns.find((x) => x.id === c.p);
    if (!pat) continue;
    for (const id in pat.notes) {
      if (!out[id]) continue;
      for (const n of pat.notes[id]) {
        if (n.start >= pat.length) continue;
        out[id].push({ start: c.start + n.start, len: Math.min(n.len, pat.length - n.start), pitch: n.pitch, vel: n.vel || 100 });
      }
    }
  }
  for (const id in out) out[id].sort((a, b) => a.start - b.start);
  return out;
}

function withStats(tr, notes) {
  const ps = notes.map((n) => n.pitch);
  let poly = 0, cur = 0;
  const ev = [];
  for (const n of notes) ev.push([n.start, 1], [n.start + n.len, -1]);
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [, d] of ev) { cur += d; poly = Math.max(poly, cur); }
  return {
    ...tr, notes,
    min_pitch: ps.length ? Math.min(...ps) : 60, max_pitch: ps.length ? Math.max(...ps) : 60,
    avg_pitch: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 60, polyphony: poly,
  };
}

/** Le projet (ou un pattern seul) vu comme un MidiSong pour le serveur. */
export function songOf(p, only = null) {
  const flat = flatten(p, only);
  return {
    name: p.title || '', bpm: (60 * FRAME_RATE) / p.frames_per_beat, frames_per_beat: p.frames_per_beat,
    beats_per_bar: p.beats_per_bar, length: only ? only.length : songLength(p),
    channels: p.midi.tracks.map((tr) => withStats(tr, flat[tr.id])),
  };
}

/** Recalcule les voix SID du morceau entier, et celles du pattern courant. */
export async function rearrange(app) {
  const p = app.project;
  if (!p || !p.midi) return;
  const seq = (app.arrSeq = (app.arrSeq || 0) + 1);
  const req = (song) => api.json('/api/arrange', { midi: song, voices: p.midi.maps, instruments: p.instruments, chip: p.chip });
  try {
    const pat = curPattern(p);
    const [song, one] = await Promise.all([req(songOf(p)), pat ? req(songOf(p, pat)) : null]);
    if (seq !== app.arrSeq || app.project !== p) return;
    p.voices = song.voices;
    p.length = songLength(p);
    p.midi.sidEdited = false;
    app.patVoices = one ? one.voices : null;
    app.lastSnap = app.snapshot();
    app.roll.dirty = true;
    app.refreshStats();
    app.scheduleRender();
  } catch (e) { app.status(t('Erreur : ') + e.message); }
}

/** Voix SID vers laquelle une piste est routée (-1 = aucune). */
export const voiceOfTrack = (p, id) => p.midi.maps.findIndex((m) => m.sources.includes(id));

// ------------------------------------------------------------ patterns
/** Importe un fichier MIDI comme nouveau pattern. Les canaux rejoignent les pistes
 *  de même nom (ou la piste batterie) ; sinon une piste est créée et routée selon la suggestion. */
export async function importMidiPattern(app, file) {
  const p = app.project, m = p.midi;
  const data = await api.bytes('/api/midi', await file.arrayBuffer());
  const song = data.song;
  const bar = barOf(p);
  // tempo du fichier -> tempo du projet
  const k = p.frames_per_beat / song.frames_per_beat;
  const notes = {};
  let added = 0;
  for (const c of song.channels) {
    if (!c.notes.length) continue;
    const key = (x) => (x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const nm = key(c.name);
    let tr = (nm && m.tracks.find((x) => key(x.name) === nm && !!x.is_drum === !!c.is_drum))
      || (c.is_drum && m.tracks.find((x) => x.is_drum));
    if (!tr && m.tracks.length < 250) {
      const id = m.tracks.reduce((a, x) => Math.max(a, x.id), -1) + 1;
      tr = track(id, c.name || `${t('Piste')} ${m.tracks.length + 1}`, c.program, c.is_drum, c.is_drum ? 9 : c.channel);
      m.tracks.push(tr);
      const v = (data.suggestion || []).findIndex((s) => s.sources.includes(c.id));
      if (v >= 0) m.maps[v].sources.push(id);
      added++;
    }
    if (!tr) continue;
    const list = (notes[tr.id] ||= []);
    for (const n of c.notes) list.push({ start: Math.round(n.start * k), len: Math.max(1, Math.round(n.len * k)), pitch: n.pitch, vel: n.vel });
  }
  let end = 0;
  for (const id in notes) for (const n of notes[id]) end = Math.max(end, n.start + n.len);
  const id = m.patterns.reduce((a, x) => Math.max(a, x.id), -1) + 1;
  const name = file.name.replace(/\.(mid|midi|kar)$/i, '').slice(0, 40) || `Pattern ${id + 1}`;
  m.patterns.push({ id, name, length: Math.round(Math.max(1, Math.ceil(end / bar - 0.01)) * bar), notes });
  app.setPattern(id);
  app.commit('MIDI importé dans un pattern');
  app.buildVoices();
  return { notes: Object.values(notes).reduce((a, x) => a + x.length, 0), added };
}

export function newPattern(app, copyOf = null) {
  const m = app.project.midi;
  const id = m.patterns.reduce((a, x) => Math.max(a, x.id), -1) + 1;
  const pat = copyOf
    ? { ...clone(copyOf), id, name: copyOf.name + ' ' + t('(copie)') }
    : { id, name: `Pattern ${id + 1}`, length: Math.round(barOf(app.project) * 4), notes: {} };
  m.patterns.push(pat);
  app.setPattern(id);
  app.commit(copyOf ? 'Pattern dupliqué' : 'Pattern créé');
  app.buildVoices();
}

function renamePattern(app, pat) {
  const n = prompt(t('Nom du pattern :'), pat.name);
  if (!n) return;
  pat.name = n;
  app.commit('Pattern renommé');
  app.buildVoices();
}

function deletePattern(app, pat) {
  const m = app.project.midi;
  if (m.patterns.length <= 1) return;
  if (!confirm(t(`Supprimer le pattern « ${pat.name} » et ses clips ?`))) return;
  m.patterns.splice(m.patterns.indexOf(pat), 1);
  m.clips = m.clips.filter((c) => c.p !== pat.id);
  m.cur = m.patterns[0].id;
  app.selection.clear();
  app.commit('Pattern supprimé');
  app.buildVoices();
}

/** Barre de pattern (sélecteur + actions) en tête du panneau. */
function patternBar(app) {
  const p = app.project, m = p.midi, pat = curPattern(p);
  const sel = h('select', m.patterns.map((x) => h('option', { value: String(x.id) }, x.name)));
  sel.value = String(pat.id);
  sel.onchange = () => { app.setPattern(+sel.value); app.buildVoices(); };
  const bars = h('input', { type: 'number', min: '1', max: '64', value: String(Math.round(pat.length / barOf(p))), title: 'Longueur du pattern (mesures)' });
  bars.onchange = () => { pat.length = Math.round(clamp(+bars.value || 1, 1, 64) * barOf(p)); app.commit('Longueur du pattern'); };
  const b = (label, title, fn) => h('button.btn.small', { title, onclick: fn }, label);
  return h('div.pat-bar',
    h('div.pat-row', h('span.pat-dot', { style: { background: patColor(pat) } }), sel, bars),
    h('div.pat-row',
      b('Nouveau', 'Nouveau pattern', () => newPattern(app)),
      b('Dupliquer', 'Dupliquer le pattern', () => newPattern(app, pat)),
      b('Renommer', 'Renommer le pattern', () => renamePattern(app, pat)),
      m.patterns.length > 1 ? b('Suppr.', 'Supprimer le pattern', () => deletePattern(app, pat)) : null),
    h('div.pat-row', b('Importer un MIDI…', 'Créer un pattern à partir d\'un fichier .mid', () => document.getElementById('file-midi-pat').click())));
}

/** Panneau de la playlist : liste des patterns. */
export function buildPatternsPanel(app, root) {
  const p = app.project, m = p.midi;
  const list = h('div.track-list');
  for (const pat of m.patterns) {
    const uses = m.clips.filter((c) => c.p === pat.id).length;
    const n = Object.values(pat.notes).reduce((a, x) => a + x.length, 0);
    list.append(h('div.track-row.pat-item' + (pat.id === m.cur ? '.active' : ''), {
      style: { '--tc': patColor(pat) }, title: 'Clic : choisir pour la playlist · double-clic : éditer',
      onclick: () => { app.setPattern(pat.id); app.buildVoices(); },
      ondblclick: () => { app.setPattern(pat.id); app.setView('pattern'); },
    },
    h('div.tr-top', h('span.tr-dot'), h('b.pat-name', pat.name),
      h('small', `${Math.round(pat.length / barOf(p))} mes. · ${n} notes · ×${uses}`))));
  }
  root.append(h('div.tracks',
    h('div.tracks-head', h('b', 'Patterns'), h('small', String(m.patterns.length))),
    list,
    h('div.grid2', h('button.btn.small', { onclick: () => newPattern(app) }, '+ Pattern'),
      h('button.btn.small', { onclick: () => newPattern(app, curPattern(p)) }, 'Dupliquer')),
    h('button.btn.small', { onclick: () => document.getElementById('file-midi-pat').click() }, 'Importer un MIDI…'),
    h('p.hint', 'Crayon : clic pour placer. Sélection (ou Ctrl+glisser) : cadre. Maj+clic : ajouter à la sélection. Glisser : déplacer (Maj : au temps), Alt : copier. Suppr / clic droit : retirer. Ctrl+D : dupliquer. U : rendre unique. Double-clic : éditer.')));
}

/** Panneau du pattern : sélecteur de pattern + pistes. */
export function buildTracksPanel(app, root) {
  const p = app.project, m = p.midi, pat = curPattern(p);
  const list = h('div.track-list');
  m.tracks.forEach((tr, i) => {
    const notes = pat.notes[tr.id] || [];
    const route = h('select.tr-route', { title: 'Voix SID de destination' },
      h('option', { value: '-1' }, '— muette'), [0, 1, 2].map((v) => h('option', { value: String(v) }, `→ ${t('Voix')} ${v + 1}`)));
    route.value = String(voiceOfTrack(p, tr.id));
    route.onclick = (e) => e.stopPropagation();
    route.onchange = () => {
      m.maps.forEach((mp) => { mp.sources = mp.sources.filter((s) => s !== tr.id); });
      const v = +route.value;
      if (v >= 0) m.maps[v].sources.push(tr.id);
      app.commit('Routage modifié');
      app.buildVoices();
    };
    const prog = h('select.tr-prog', { title: 'Programme General MIDI' },
      h('option', { value: 'drum' }, t('Batterie')), GM.map((g, k) => h('option', { value: String(k) }, `${k + 1} · ${g}`)));
    prog.value = tr.is_drum ? 'drum' : String(tr.program);
    prog.onclick = (e) => e.stopPropagation();
    prog.onchange = () => {
      tr.is_drum = prog.value === 'drum';
      if (!tr.is_drum) tr.program = +prog.value;
      tr.channel = tr.is_drum ? 9 : (tr.channel === 9 ? 0 : tr.channel);
      app.commit('Piste modifiée');
      app.buildVoices();
    };
    const name = h('input.tr-name', { type: 'text', value: tr.name, maxLength: 40 });
    name.onclick = (e) => e.stopPropagation();
    name.onchange = () => { tr.name = name.value; app.commit('Piste renommée'); app.roll.dirty = true; };
    const del = h('button.ibtn', { title: 'Supprimer la piste', onclick: (e) => {
      e.stopPropagation();
      const total = m.patterns.reduce((a, x) => a + (x.notes[tr.id] || []).length, 0);
      if (total && !confirm(t(`Supprimer la piste « ${tr.name} » et ses ${total} notes ?`))) return;
      m.tracks.splice(i, 1);
      for (const x of m.patterns) delete x.notes[tr.id];
      m.maps.forEach((mp) => { mp.sources = mp.sources.filter((s) => s !== tr.id); });
      app.state.activeTrack = clamp(app.state.activeTrack, 0, Math.max(0, m.tracks.length - 1));
      app.selection.clear();
      app.commit('Piste supprimée');
      app.buildVoices();
    } }, '✕');
    list.append(h('div.track-row' + (i === app.state.activeTrack ? '.active' : ''), { style: { '--tc': trackColor(tr) }, onclick: () => app.setTrack(i) },
      h('div.tr-top', h('span.tr-dot'), name, h('small', String(notes.length)), del),
      h('div.tr-bottom', prog, route)));
  });
  const add = (drum) => {
    if (m.tracks.length >= 250) return;
    const id = m.tracks.reduce((a, x) => Math.max(a, x.id), -1) + 1;
    const used = new Set(m.tracks.map((x) => x.channel));
    let ch = 0;
    while (used.has(ch) && ch < 15) ch = ch === 8 ? 10 : ch + 1;
    m.tracks.push(track(id, drum ? t('Batterie') : `${t('Piste')} ${m.tracks.length + 1}`, 0, drum, drum ? 9 : ch));
    app.state.activeTrack = m.tracks.length - 1;
    app.selection.clear();
    app.commit('Piste ajoutée');
    app.buildVoices();
  };
  root.append(patternBar(app), h('div.tracks',
    h('div.tracks-head', { title: 'Chaque piste est polyphonique. Les pistes routées vers une même voix SID y sont fusionnées (mode et instrument dans « Réglages des voix SID »).' }, h('b', 'Pistes'), h('small', `${m.tracks.length}`)),
    list,
    h('div.grid2', h('button.btn.small', { onclick: () => add(false) }, '+ Piste'), h('button.btn.small', { onclick: () => add(true) }, '+ Batterie'))));
}
