// Application principale : état, transport, panneaux, raccourcis, fichiers.

import { SCALES, scaleMask, detectScale, pitchClassName, gmDrumInstr } from './util.js';
import { $, $$, h, debounce, fmtTime, toast, download, clone, clamp, FRAME_RATE, VOICE_COLORS, noteName, sidFreqToPitch } from './util.js';
import { api, parseRender, Engine } from './audio.js';
import { PianoRoll } from './pianoroll.js';
import { InstrumentPanel } from './instruments.js';
import { openMapping } from './mapping.js';
import { listRecent, saveRecent, removeRecent, updateRecent, clearRecent, projectToMidi } from './library.js';
import { settings, saveSettings } from './settings.js';
import { importMidiPattern } from './tracks.js';
import { isDesktop, saveFile, openFile, recentFiles, addRecentFile, removeRecentFile } from './files.js';
import { trackColor, defaultMidiLayer, layerFromVoices, normalizeTrack, songOf, rearrange, voiceOfTrack, buildTracksPanel, buildPatternsPanel, migrateLayer, curPattern, flatten } from './tracks.js';
import { Playlist } from './playlist.js';
import { drawScope, waveName } from './scopes.js';
import { startI18n, setLang, getLang, t, localizeInstruments } from './i18n.js';

const CHORDS = [
  ['', '— note simple —'], ['0,4,7', 'Majeur'], ['0,3,7', 'Mineur'], ['0,4,7,10', '7e'], ['0,4,7,11', 'Maj7'],
  ['0,3,7,10', 'm7'], ['0,3,6', 'Diminué'], ['0,5,7', 'Sus4'], ['0,7', 'Quinte'], ['0,12', 'Octave'], ['0,7,12', 'Quinte+octave'],
];

class App {
  constructor() {
    this.project = null;
    this.presets = [];
    this.engine = new Engine();
    this.selection = new Set();
    this.history = [];
    this.future = [];
    this.midi = null;
    this.midiName = '';
    this.clipboard = null;
    this.state = {
      activeVoice: 0, activeTrack: 0, view: 'sid', tool: 'draw', showGhosts: true, curInstr: 0,
      penInstr: [0, 1, 4], mute: [false, false, false], solo: [false, false, false],
      loop: null, loopOn: false, follow: settings.follow, mapping: null, mappingFor: null, snap: settings.snap,
    };
    this.renderSeq = 0;
    this.sidBytes = 0;
    this.lastRegs = null;
    this.modal = this.makeModal();
    this.roll = new PianoRoll($('#roll'), $('#overview'), this);
    this.playlist = new Playlist($('#playlist'), this);
    this.instrPanel = new InstrumentPanel($('#tab-instr'), this);
    this.scheduleRender = debounce(() => this.renderAudio(), 160);
    this.state.showGhosts = settings.ghosts;
    this.autosave = debounce(() => { if (settings.autosave) saveRecent(this.project); }, 1500);
    this.bind();
    document.body.classList.add('no-project', 'no-midi');
    api.get('/api/presets').then((p) => { this.presets = localizeInstruments(p); }).catch(() => toast('Serveur injoignable', 'error'));
    this.engine.onEnded = () => document.body.classList.remove('playing');
    this.renderHome();
    requestAnimationFrame(() => this.tick());
  }

  // =================================================================== projet
  loadProject(p, opts = {}) {
    this.engine.stop();
    document.body.classList.remove('playing');
    this.project = p;
    this.lastSnap = JSON.stringify(p);
    this.file = opts.file || null;
    this.savedSnap = null;
    this.selection.clear();
    this.history = [];
    this.future = [];
    this.state.loop = null;
    this.state.loopOn = false;
    $('[data-action=loop]').classList.remove('on');
    if (opts.fromMidi) { this.midi = opts.fromMidi; document.body.classList.remove('no-midi'); }
    else if (!opts.keepMidi) { this.midi = null; document.body.classList.add('no-midi'); }
    // instrument du crayon : celui le plus utilisé par chaque voix
    for (let v = 0; v < 3; v++) {
      const cnt = {};
      for (const n of p.voices[v].notes) cnt[n.instr] = (cnt[n.instr] || 0) + 1;
      const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
      this.state.penInstr[v] = best ? +best[0] : [0, 1, 4][v];
    }
    this.state.curInstr = this.state.penInstr[this.state.activeVoice];
    document.body.classList.remove('no-project');
    $('#welcome').hidden = true;
    $('#workspace').hidden = false;
    $('#song-title').value = p.title || '';
    this.state.activeTrack = 0;
    migrateLayer(p);
    this.patVoices = null;
    this.state.view = p.midi && (opts.view === 'pattern' || opts.view === 'playlist') ? opts.view : 'sid';
    if (p.midi) rearrange(this);
    if (this.state.view === 'pattern') this.patternLoop();
    this.applyView();
    this.syncChip();
    if (!p.scale) p.scale = detectScale(p);
    this.fillScale();
    this.buildVoices();
    this.buildRegs();
    this.fillPenInstr();
    this.instrPanel.render();
    this.renderSelPanel();
    requestAnimationFrame(() => { this.roll.fit(); this.roll.dirty = true; });
    this.updateBpm();
    this.scheduleRender.flush();
    if (settings.autosave) saveRecent(p);
    if (this.file) this.savedSnap = this.snapshot();
    this.updateTitle();
  }

  // =================================================================== accueil
  showHome() {
    if (!this.project) return;
    this.engine.stop();
    document.body.classList.remove('playing');
    if (settings.autosave) saveRecent(this.project);
    this.renderHome();
    $('#workspace').hidden = true;
    $('#welcome').hidden = false;
    document.body.classList.add('at-home');
  }

  hideHome() {
    $('#welcome').hidden = true;
    $('#workspace').hidden = false;
    document.body.classList.remove('at-home');
    requestAnimationFrame(() => { this.roll.resize?.(); this.roll.dirty = true; });
  }

  renderHome() {
    const fl = $('#home-files');
    const files = isDesktop() ? recentFiles() : [];
    fl.hidden = !files.length;
    $('#home-files-list').replaceChildren(...files.map((r) => h('div.recent', { title: r.path, onclick: () => this.openProject(r.path) },
      h('span.r-title', r.name), h('small.r-path', r.path.replace(/[\\/][^\\/]*$/, '')),
      h('span.r-acts', h('button.ibtn', { title: 'Retirer de la liste', onclick: (e) => { e.stopPropagation(); removeRecentFile(r.path); this.renderHome(); } }, '✕')))));
    const res = $('#home-resume');
    res.hidden = !this.project;
    if (this.project) $('#home-resume-title').textContent = this.project.title || '—';
    const list = listRecent();
    const fmt = new Intl.DateTimeFormat(getLang(), { dateStyle: 'medium', timeStyle: 'short' });
    $('#recent-list').replaceChildren(...(list.length ? list.map((r) => h('div.recent', {
      onclick: () => this.loadProject(clone(r.project)),
    },
    h('span.r-title', r.title || '—'),
    h('small', `${r.notes} notes · ${fmtTime(r.frames / FRAME_RATE)}`),
    h('small', fmt.format(r.date)),
    h('span.r-acts',
      h('button.ibtn', { title: 'Renommer', onclick: (e) => { e.stopPropagation(); this.renameProject(r); } }, 'Aa'),
      h('button.ibtn', { title: 'Dupliquer', onclick: (e) => { e.stopPropagation(); this.duplicateProject(r); } }, '⧉'),
      h('button.ibtn', { title: 'Exporter (.json)', onclick: (e) => { e.stopPropagation(); download(new Blob([JSON.stringify(r.project)], { type: 'application/json' }), (r.title || 'projet') + '.json'); } }, '⤓'),
      h('button.ibtn', { title: 'Supprimer', onclick: (e) => {
        e.stopPropagation();
        if (!confirm(t(`Supprimer « ${r.title} » de vos projets ?`))) return;
        removeRecent(r.id);
        if (this.project && this.project._id === r.id) delete this.project._id;
        this.renderHome();
      } }, '✕')),
    )) : [h('div.recent-empty', 'Aucun projet pour l\'instant. Composez ou importez un MIDI : vos projets apparaîtront ici.')]));
  }

  renameProject(r) {
    const name = prompt(t('Nouveau nom du projet :'), r.title || '');
    if (!name) return;
    updateRecent(r.id, (x) => { x.title = name; x.project.title = name; });
    if (this.project && this.project._id === r.id) { this.project.title = name; $('#song-title').value = name; this.lastSnap = this.snapshot(); }
    this.renderHome();
  }

  duplicateProject(r) {
    const p = clone(r.project);
    delete p._id;
    p.title = (p.title || '') + ' ' + t('(copie)');
    saveRecent(p);
    this.renderHome();
  }

  // =================================================================== paramètres
  showSettings() {
    const row = (label, el) => [h('label', label), el];
    const sel = (opts, val, on) => {
      const s = h('select', opts.map(([v, l]) => h('option', { value: String(v) }, l)));
      s.value = String(val);
      s.addEventListener('change', () => on(s.value));
      return s;
    };
    const num = (val, min, max, on) => {
      const i = h('input', { type: 'number', value: String(val), min: String(min), max: String(max) });
      i.addEventListener('change', () => { const v = clamp(Math.round(+i.value || val), min, max); i.value = v; on(v); });
      return i;
    };
    const chk = (val, on) => {
      const i = h('input', { type: 'checkbox' });
      i.checked = val;
      i.addEventListener('change', () => on(i.checked));
      return h('label.check', i, '');
    };
    const txt = (val, on) => {
      const i = h('input', { type: 'text', value: val, maxLength: 31, placeholder: 'Votre nom' });
      i.addEventListener('input', () => on(i.value));
      return i;
    };
    this.modal.open([
      h('div.modal-head', h('div', h('h2', 'Paramètres'), h('div.sub', 'Enregistrés dans ce navigateur')), h('button.ibtn.x', { onclick: () => this.modal.close() }, '✕')),
      h('div.modal-body', h('div.settings',
        h('section', h('h3', 'Général'), h('div.form-grid',
          row('Langue', sel([['fr', 'Français'], ['en', 'English']], getLang(), (v) => { this.setLanguage(v); })),
          row('Volume', (() => { const r = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(this.engine.volume) }); r.addEventListener('input', () => { this.engine.setVolume(+r.value); $('#volume').value = r.value; saveSettings({ volume: +r.value }); }); return r; })()),
          row('Auteur par défaut', txt(settings.author, (v) => saveSettings({ author: v }))),
        )),
        h('section', h('h3', 'Nouveaux projets'), h('div.form-grid',
          row('Puce SID', sel([['6581', '6581 (son chaud, filtre doux)'], ['8580', '8580 (son net, filtre fort)']], settings.chip, (v) => saveSettings({ chip: v }))),
          row('Tempo (BPM)', num(settings.bpm, 40, 300, (v) => saveSettings({ bpm: v }))),
          row('Temps par mesure', num(settings.beats, 2, 12, (v) => saveSettings({ beats: v }))),
          row('Longueur (mesures)', num(settings.bars, 1, 512, (v) => saveSettings({ bars: v }))),
        )),
        h('section', h('h3', 'Éditeur'), h('div.form-grid',
          row('Grille par défaut', sel([['1', '1/1 temps'], ['0.5', '1/2'], ['0.25', '1/4'], ['0.125', '1/8'], ['0.3333', 'triolet'], ['frame', 'trame (1/50 s)']], settings.snap,
            (v) => { saveSettings({ snap: v }); this.state.snap = v; $('#snap').value = v; this.roll.dirty = true; })),
          row('Suivre la tête de lecture', chk(settings.follow, (v) => { saveSettings({ follow: v }); this.state.follow = v; $('[data-action=follow]').classList.toggle('on', v); })),
          row('Afficher les autres voix', chk(settings.ghosts, (v) => { saveSettings({ ghosts: v }); this.state.showGhosts = v; $('#show-ghosts').checked = v; this.roll.dirty = true; })),
        )),
        h('section', h('h3', 'Projets'), h('div.form-grid',
          row('Sauvegarde automatique', chk(settings.autosave, (v) => saveSettings({ autosave: v }))),
          row('Mes projets', h('button.btn.small', { onclick: () => {
            if (!confirm(t('Effacer tous les projets enregistrés dans ce navigateur ? Cette action est définitive.'))) return;
            clearRecent();
            if (this.project) delete this.project._id;
            this.renderHome();
            toast('Projets effacés.');
          } }, 'Tout effacer…')),
        )),
      )),
      h('div.modal-foot', h('div.spacer'), h('button.btn.primary', { onclick: () => this.modal.close() }, 'Fermer')),
    ]);
  }

  // =================================================================== nouveau projet
  showNewProject() {
    const title = h('input', { type: 'text', value: t('Nouveau morceau'), maxLength: 31 });
    const author = h('input', { type: 'text', value: settings.author, maxLength: 31, placeholder: 'Votre nom' });
    const bpm = h('input', { type: 'number', value: String(settings.bpm), min: '40', max: '300' });
    const beats = h('input', { type: 'number', value: String(settings.beats), min: '2', max: '12' });
    const bars = h('input', { type: 'number', value: String(settings.bars), min: '1', max: '512' });
    const chip = h('select', h('option', { value: '6581' }, '6581'), h('option', { value: '8580' }, '8580'));
    chip.value = settings.chip;
    const kind = h('select', h('option', { value: 'midi' }, 'Pistes MIDI → voix SID'), h('option', { value: 'sid' }, '3 voix SID directes'));
    kind.value = settings.kind || 'midi';
    const create = () => {
      saveSettings({ kind: kind.value });
      this.modal.close();
      this.newProject({
        title: title.value || t('Nouveau morceau'), author: author.value, chip: chip.value,
        bpm: clamp(+bpm.value || 120, 40, 300), beats: clamp(+beats.value || 4, 2, 12), bars: clamp(+bars.value || 16, 1, 512), kind: kind.value,
      });
    };
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
    this.modal.open([
      h('div.modal-head', h('div', h('h2', 'Nouveau projet'), h('div.sub', 'Composition directe pour les 3 voix du SID')), h('button.ibtn.x', { onclick: () => this.modal.close() }, '✕')),
      h('div.modal-body', h('div.form-grid',
        h('label', 'Type'), kind,
        h('label', 'Titre'), title, h('label', 'Auteur'), author,
        h('label', 'Tempo (BPM)'), bpm, h('label', 'Temps par mesure'), beats,
        h('label', 'Longueur (mesures)'), bars, h('label', 'Puce SID'), chip)),
      h('div.modal-foot', h('button.btn.ghost', { onclick: () => { this.modal.close(); $('#file-midi').click(); } }, 'Partir d\'un MIDI…'),
        h('div.spacer'), h('button.btn', { onclick: () => this.modal.close() }, 'Annuler'), h('button.btn.primary', { onclick: create }, 'Créer')),
    ]);
    setTimeout(() => { title.focus(); title.select(); }, 30);
  }

  newProject(o = {}) {
    const fpb = (FRAME_RATE * 60) / (o.bpm || settings.bpm);
    const beats = o.beats || settings.beats;
    this.loadProject({
      title: o.title || t('Nouveau morceau'), author: o.author ?? settings.author, released: String(new Date().getFullYear()), chip: o.chip || settings.chip,
      frames_per_beat: fpb, beats_per_bar: beats, length: Math.round(fpb * beats * (o.bars || settings.bars)),
      instruments: clone(this.presets), voices: [{ notes: [] }, { notes: [] }, { notes: [] }],
      ...(o.kind === 'midi' ? { midi: defaultMidiLayer({ frames_per_beat: fpb, beats_per_bar: beats }) } : {}),
    }, { view: o.kind === 'midi' ? 'pattern' : 'sid' });
    this.roll.zoomX = 3;
    toast('Projet vide créé : dessinez des notes au crayon.');
  }

  snapshot() { return JSON.stringify(this.project); }

  /** Valide une modification : normalisation, historique, rendu. */
  commit(label) {
    if (!this.project) return;
    const midiEdit = this.state.view !== 'sid' && this.project.midi;
    if (midiEdit) for (const pat of this.project.midi.patterns) for (const k in pat.notes) normalizeTrack(pat.notes[k]);
    else {
      for (const v of this.project.voices) this.normalize(v.notes);
      if (this.project.midi) this.project.midi.sidEdited = true;
    }
    this.autoLength();
    this.history.push(this.lastSnap ?? this.snapshot());
    if (this.history.length > 150) this.history.shift();
    this.future = [];
    this.lastSnap = this.snapshot();
    this.status(label || 'Modifié');
    this.roll.dirty = true;
    this.renderSelPanel();
    this.refreshStats();
    if (midiEdit) rearrange(this); else this.scheduleRender();
    this.autosave();
    this.updateTitle();
  }

  normalize(notes) {
    const sel = this.selection;
    for (const n of notes) {
      n.start = Math.max(0, Math.round(n.start));
      n.len = Math.max(1, Math.round(n.len));
      n.pitch = clamp(Math.round(n.pitch), 12, 107);
      if (!n.chord) n.chord = [];
    }
    notes.sort((a, b) => a.start - b.start || (sel.has(a) ? 1 : 0) - (sel.has(b) ? 1 : 0));
    const out = [];
    for (const n of notes) {
      let prev = out[out.length - 1];
      if (prev && prev.start === n.start) {
        if (sel.has(prev) && !sel.has(n)) continue;
        out.pop();
        this.selection.delete(prev);
        prev = out[out.length - 1];
      }
      if (prev && prev.start + prev.len > n.start) prev.len = n.start - prev.start;
      out.push(n);
    }
    notes.splice(0, notes.length, ...out);
  }

  autoLength() {
    let end = 0;
    if (this.project.midi) return;
    for (const v of this.project.voices) for (const n of v.notes) end = Math.max(end, n.start + n.len);
    const bar = this.project.frames_per_beat * this.project.beats_per_bar;
    if (end + 10 > this.project.length) this.project.length = Math.round(Math.ceil((end + 25) / bar) * bar);
  }

  undo() {
    if (!this.history.length) return;
    this.future.push(this.snapshot());
    this.restore(this.history.pop());
    this.status('Annulé');
  }
  redo() {
    if (!this.future.length) return;
    this.history.push(this.snapshot());
    this.restore(this.future.pop());
    this.status('Rétabli');
  }
  restore(json) {
    this.project = JSON.parse(json);
    this.lastSnap = json;
    this.selection.clear();
    if (!this.project.midi && this.state.view !== 'sid') this.state.view = 'sid';
    if (this.project.midi) rearrange(this);
    this.state.activeTrack = Math.min(this.state.activeTrack, Math.max(0, (this.project.midi?.tracks.length || 1) - 1));
    this.applyView();
    this.fillScale();
    this.state.curInstr = Math.min(this.state.curInstr, this.project.instruments.length - 1);
    this.fillPenInstr();
    this.instrPanel.render();
    this.renderSelPanel();
    this.refreshStats();
    this.roll.dirty = true;
    this.scheduleRender();
  }

  instrName(i) { return this.project.instruments[i]?.name || '?'; }
  penInstr() {
    // en vue Pattern, les notes n'ont pas d'instrument : il découle de la piste (et de la hauteur pour la batterie)
    if (this.state.view === 'pattern' && this.project?.midi) return undefined;
    return this.state.penInstr[this.state.activeVoice];
  }

  // ------------------------------------------------ pistes (MIDI) ou voix (SID)
  lanes() {
    const p = this.project;
    if (this.state.view === 'pattern' && p?.midi) {
      const pat = curPattern(p);
      return p.midi.tracks.map((tr) => ({ id: tr.id, name: tr.name, is_drum: tr.is_drum, notes: (pat.notes[tr.id] ||= []) }));
    }
    return p?.voices || [];
  }
  timelineLength() { return this.state.view === 'pattern' && this.project?.midi ? curPattern(this.project).length : (this.project?.length || 1000); }
  setPattern(id) {
    const m = this.project.midi;
    if (m.cur === id) return;
    m.cur = id;
    this.selection.clear();
    this.patVoices = null;
    rearrange(this);
    this.playlist.dirty = true;
    this.roll.dirty = true;
    if (this.state.view === 'pattern') { this.patternLoop(); requestAnimationFrame(() => this.roll.fit()); }
  }
  patternLoop() {
    this.state.loop = { start: 0, end: curPattern(this.project).length };
    this.state.loopOn = true;
    $('[data-action=loop]').classList.add('on');
    this.applyLoop();
  }
  /** Projet envoyé au rendu : le morceau, ou le pattern seul en vue Pattern. */
  renderTarget() {
    const p = this.project;
    if (this.state.view === 'pattern' && p.midi) {
      const pat = curPattern(p);
      return { ...p, midi: undefined, voices: this.patVoices || [{ notes: [] }, { notes: [] }, { notes: [] }], length: pat.length };
    }
    return p;
  }
  activeLane() { return this.state.view === 'pattern' ? this.state.activeTrack : this.state.activeVoice; }
  curLane() { return this.lanes()[this.activeLane()]; }
  curNotes() { return this.curLane()?.notes || []; }
  laneColor(i) { return this.state.view === 'pattern' ? trackColor(this.lanes()[i] || { id: i }) : VOICE_COLORS[i]; }
  laneLabel() { return this.state.view === 'pattern' ? (this.curLane()?.name || '—').toUpperCase() : t('VOIX ' + (this.state.activeVoice + 1)); }

  setView(v) {
    const p = this.project;
    if (!p || v === this.state.view) return;
    if (v !== 'sid' && !p.midi) {
      if (!confirm(t('Créer des pistes MIDI à partir des 3 voix SID ? Les voix seront ensuite recalculées depuis les pistes (un instrument par voix).'))) return;
      p.midi = layerFromVoices(p);
      this.state.view = v;
      this.commit('Pistes MIDI créées');
    }
    if (v !== 'sid' && p.midi.sidEdited) toast('Les voix SID ont été retouchées : toute modification des pistes MIDI les recalculera.', 'warn');
    const was = this.state.view;
    this.state.view = v;
    this.selection.clear();
    this.engine.stop();
    document.body.classList.remove('playing');
    if (v === 'pattern') this.patternLoop();
    else if (was === 'pattern') { this.state.loopOn = false; this.state.loop = null; $('[data-action=loop]').classList.remove('on'); this.applyLoop(); }
    this.applyView();
    this.renderSelPanel();
    this.roll.dirty = true;
    this.playlist.dirty = true;
    this.scheduleRender.flush();
    requestAnimationFrame(() => { if (v === 'pattern') this.roll.fit(); });
  }

  sideKey() { return this.state.view === 'sid' ? 'sideSid' : 'sideMidi'; }
  toggleSide() { saveSettings({ [this.sideKey()]: !this.sideOn() }); this.applyView(); }
  sideOn() { const v = settings[this.sideKey()]; return v === undefined ? this.state.view === 'sid' : v; }

  applyView() {
    const midi = this.state.view !== 'sid';
    document.body.classList.toggle('view-midi', midi);
    document.body.classList.toggle('view-playlist', this.state.view === 'playlist');
    document.body.classList.toggle('side-off', !this.sideOn());
    $('[data-action=toggle-side]').classList.toggle('on', this.sideOn());
    $$('#view-seg button').forEach((b) => b.classList.toggle('on', b.dataset.view === this.state.view));
    this.buildVoices();
  }

  setTrack(i) {
    if (i === this.state.activeTrack) return;
    this.state.activeTrack = i;
    this.selection.clear();
    $$('.track-row').forEach((r, k) => r.classList.toggle('active', k === i));
    if (this.curLane()?.is_drum) this.roll.centerOnNotes();
    this.renderSelPanel();
    this.roll.dirty = true;
  }
  penChord() { const v = $('#pen-chord').value; return v ? v.split(',').map(Number) : []; }
  chip() { return this.project ? this.project.chip : '6581'; }

  snapFrames() {
    const s = this.state.snap;
    if (s === 'frame') return 1;
    return Math.max(1, (this.project?.frames_per_beat || 25) * parseFloat(s));
  }

  setCurInstr(i) {
    this.state.curInstr = i;
    this.state.penInstr[this.state.activeVoice] = i;
    $('#pen-instr').value = String(i);
    this.instrPanel.render();
  }

  instrumentsChanged(nameOnly = false) {
    if (!nameOnly) this.scheduleRender();
    this.instrDirty = true;
    clearTimeout(this.instrTimer);
    this.instrTimer = setTimeout(() => { this.fillPenInstr(); this.renderSelPanel(); this.roll.dirty = true; this.commitInstruments(); }, 600);
  }
  commitInstruments() {
    // une modification d'instrument devient une étape d'annulation
    const snap = this.snapshot();
    if (snap !== this.lastSnap) {
      this.history.push(this.lastSnap ?? snap);
      this.future = [];
      this.lastSnap = snap;
    }
  }

  // =================================================================== audio
  effectiveMute() {
    const anySolo = this.state.solo.some(Boolean);
    return [0, 1, 2].map((v) => this.state.mute[v] || (anySolo && !this.state.solo[v]));
  }

  async renderAudio() {
    if (!this.project) return;
    const seq = ++this.renderSeq;
    const dot = $('#render-dot');
    dot.className = 'render-dot busy';
    const t = performance.now();
    try {
      const res = await fetch('/api/render', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: this.renderTarget(), mute: this.effectiveMute() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
      const buf = await res.arrayBuffer();
      if (seq !== this.renderSeq) return;
      this.sidBytes = +res.headers.get('x-sid-bytes') || 0;
      this.engine.load(parseRender(buf));
      dot.className = 'render-dot';
      dot.title = `Rendu SID en ${Math.round(performance.now() - t)} ms`;
      this.refreshStats();
    } catch (e) {
      if (seq !== this.renderSeq) return;
      dot.className = 'render-dot error';
      dot.title = e.message;
      this.status('Erreur : ' + e.message);
      toast(e.message, 'error');
    }
  }

  togglePlay() {
    if (!this.project) return;
    this.engine.ensure();
    if (this.engine.playing) { this.engine.pause(); document.body.classList.remove('playing'); }
    else if (this.engine.buffer) { this.engine.play(); document.body.classList.add('playing'); }
    else { this.renderAudio().then(() => { this.engine.play(); document.body.classList.add('playing'); }); }
  }

  stop() { this.engine.stop(); document.body.classList.remove('playing'); this.roll.scrollX = 0; this.roll.dirty = true; }

  seekFrame(f) { this.engine.seek(f / FRAME_RATE); this.roll.dirty = true; }

  setLoopRange(a, b) {
    this.state.loop = { start: a, end: b };
    this.roll.dirty = true;
  }
  loopRangeDone() {
    const l = this.state.loop;
    if (l && l.end - l.start >= 2) { this.state.loopOn = true; $('[data-action=loop]').classList.add('on'); }
    this.applyLoop();
  }
  applyLoop() {
    const l = this.state.loop;
    this.engine.setLoop(this.state.loopOn && l && l.end > l.start ? { start: l.start / FRAME_RATE, end: l.end / FRAME_RATE } : null);
    this.roll.dirty = true;
  }
  toggleLoop() {
    if (!this.state.loop || this.state.loop.end <= this.state.loop.start) {
      // boucle par défaut : les 4 mesures visibles à partir de la tête
      const bar = this.project.frames_per_beat * this.project.beats_per_bar;
      const f = Math.floor(this.engine.frame() / bar) * bar;
      this.state.loop = { start: Math.round(f), end: Math.round(f + bar * 4) };
    }
    this.state.loopOn = !this.state.loopOn;
    $('[data-action=loop]').classList.toggle('on', this.state.loopOn);
    this.applyLoop();
  }

  previewNote(pitch, instr = this.penInstr(), chord = []) {
    clearTimeout(this.pvTimer);
    this.pvTimer = setTimeout(() => this.doPreview(pitch, instr, chord), 10);
  }
  /** Instrument SID qui jouera une note de la piste courante (vue Pattern). */
  laneInstr(pitch) {
    const p = this.project, tr = this.curLane();
    const mp = p.midi.maps[voiceOfTrack(p, tr?.id)];
    if (tr?.is_drum || (mp && mp.instrument < 0)) return gmDrumInstr(pitch);
    return mp ? mp.instrument : 0;
  }
  async doPreview(pitch, instr, chord) {
    if (instr == null && this.project?.midi && this.state.view === 'pattern') instr = this.laneInstr(pitch);
    const ins = this.project?.instruments[instr];
    if (!ins) return;
    const seq = (this.pvSeq = (this.pvSeq || 0) + 1);
    try {
      const buf = await api.jsonToBinary('/api/preview', { instrument: ins, pitch, chord: chord || [], frames: 16, chip: this.chip() });
      if (seq !== this.pvSeq) return;
      this.engine.playOneShot(parseRender(buf));
    } catch (e) { /* aperçu silencieux */ }
  }
  previewInstrument(i) {
    const ins = this.project.instruments[i];
    const drum = /batterie|drum/i.test(ins.category || '') || ins.wave.some((w) => w.absolute);
    this.doPreview(drum ? 60 : 60, i, []);
  }

  // =================================================================== boucle d'affichage
  tick() {
    requestAnimationFrame(() => this.tick());
    if (!this.project) return;
    const playing = this.engine.playing;
    if (playing !== this.wasPlaying) { this.scopeDirty = true; this.wasPlaying = playing; }
    const frame = this.engine.frame();
    const regs = this.engine.regsAt(frame);
    if (this.state.view === 'playlist') {
      if (playing && this.state.follow && !this.playlist.drag) this.playlist.ensureVisible(frame);
      if (playing || this.playlist.dirty || this.lastFrame !== frame) { this.playlist.render(frame); this.lastFrame = frame; }
    } else if (playing && this.state.follow && !this.roll.drag) this.roll.ensureVisible(frame);
    if (this.state.view !== 'playlist' && (playing || this.roll.dirty || this.lastFrame !== frame)) {
      this.roll.render(frame, playing ? regs : null);
      this.lastFrame = frame;
    }
    // LCD
    const pos = this.engine.position();
    $('#lcd-time').textContent = fmtTime(pos);
    const beat = frame / this.project.frames_per_beat;
    const bpb = this.project.beats_per_bar;
    $('#lcd-bar').textContent = `${Math.floor(beat / bpb) + 1}.${Math.floor(beat % bpb) + 1}`;
    // voix
    if (playing || this.scopeDirty) {
      this.updateVoices(playing ? regs : null);
      this.updateRegs(playing ? regs : null);
      this.scopeDirty = playing;
    }
  }

  // =================================================================== panneau des voix
  buildVoices() {
    const root = $('#voices');
    root.replaceChildren();
    this.voiceEls = [];
    if (this.state.view === 'pattern' && this.project?.midi) buildTracksPanel(this, root);
    else if (this.state.view === 'playlist' && this.project?.midi) buildPatternsPanel(this, root);
    else for (let v = 0; v < 3; v++) {
      const scope = h('canvas.vc-scope');
      const info = h('div.vc-info', h('b', '—'), h('span', ''));
      const meter = h('i');
      const mBtn = h('button.vc-btn.m', { title: 'Muet (M)' }, 'M');
      const sBtn = h('button.vc-btn.s', { title: 'Solo' }, 'S');
      mBtn.onclick = (e) => { e.stopPropagation(); this.toggleMute(v); };
      sBtn.onclick = (e) => { e.stopPropagation(); this.state.solo[v] = !this.state.solo[v]; this.updateVoiceCards(); this.scheduleRender(); };
      const card = h('div.voice-card', { style: { '--vc': VOICE_COLORS[v] }, onclick: () => this.setVoice(v) },
        h('div.vc-head', h('span.vc-num', String(v + 1)), h('span.vc-title', 'Voix ' + (v + 1)), mBtn, sBtn),
        scope, info, h('div.vc-meter', meter));
      root.append(card);
      this.voiceEls.push({ card, scope, info, meter, mBtn, sBtn });
    }
    this.statsEl = h('div.stat-box');
    const remap = h('button.btn.small', { onclick: () => this.remap(), style: { width: '100%', justifyContent: 'center' } }, this.project?.midi ? 'Réglages des voix SID' : 'Réassigner les canaux MIDI');
    this.remapBtn = remap;
    root.append(h('div.voices-foot', remap));
    this.updateVoiceCards();
    this.refreshStats();
    this.scopeDirty = true;
  }

  toggleMute(v) { this.state.mute[v] = !this.state.mute[v]; this.updateVoiceCards(); this.scheduleRender(); }

  updateVoiceCards() {
    const em = this.effectiveMute();
    this.voiceEls.forEach((el, v) => {
      el.card.classList.toggle('active', v === this.state.activeVoice);
      el.card.classList.toggle('muted', em[v]);
      el.mBtn.classList.toggle('on', this.state.mute[v]);
      el.sBtn.classList.toggle('on', this.state.solo[v]);
    });
    this.remapBtn.hidden = !this.midi && !this.project?.midi;
  }

  updateVoices(regs) {
    this.voiceEls.forEach((el, v) => {
      const r = drawScope(el.scope, regs, v, VOICE_COLORS[v]);
      if (r && r.env > 0.02) {
        el.info.firstChild.textContent = r.pitch > 0 ? noteName(Math.round(r.pitch)) : '—';
        el.info.lastChild.textContent = waveName(r.ctrl);
        el.meter.style.width = Math.round(r.env * 100) + '%';
      } else {
        el.info.firstChild.textContent = '—';
        el.info.lastChild.textContent = this.project.voices[v].notes.length + ' notes';
        el.meter.style.width = '0%';
      }
    });
  }

  refreshStats() {
    if (!this.project) return;
    const p = this.project;
    $('#status-info').textContent = `${p.chip} · PAL 50 Hz · ${p.instruments.length} instruments · ${fmtTime(p.length / FRAME_RATE)} · $1000-$${(0x1000 + (this.sidBytes || 0)).toString(16).toUpperCase()}`;
  }

  /** Cale début et durée sur la grille (sélection, ou toute la piste / voix). */
  quantize() {
    if (!this.project || this.state.view === 'playlist') return;
    const s = this.snapFrames();
    const notes = this.selection.size ? [...this.selection] : this.curNotes();
    for (const n of notes) {
      const k0 = Math.round(n.start / s);
      const k1 = Math.max(k0 + 1, Math.round((n.start + n.len) / s));
      n.start = Math.round(k0 * s);
      n.len = Math.max(1, Math.round(k1 * s) - n.start);
    }
    this.commit('Quantifié');
  }

  /** Change le tempo en gardant chaque note sur le même temps (positions recalculées). */
  setTempo(bpm, commit = true) {
    const p = this.project;
    const fpb = (60 * FRAME_RATE) / bpm;
    const k = fpb / p.frames_per_beat;
    if (Math.abs(k - 1) < 1e-9) return;
    const sc = (n) => { const e = Math.round((n.start + n.len) * k); n.start = Math.round(n.start * k); n.len = Math.max(1, e - n.start); };
    for (const v of p.voices) v.notes.forEach(sc);
    if (p.midi) {
      for (const pat of p.midi.patterns) { pat.length = Math.max(1, Math.round(pat.length * k)); for (const id in pat.notes) pat.notes[id].forEach(sc); }
      for (const c of p.midi.clips) c.start = Math.round(c.start * k);
    }
    p.length = Math.max(1, Math.round(p.length * k));
    p.frames_per_beat = fpb;
    if (this.state.loop) { this.state.loop = { start: Math.round(this.state.loop.start * k), end: Math.round(this.state.loop.end * k) }; this.applyLoop(); }
    this.updateBpm();
    if (commit) this.commit('Tempo modifié');
  }

  updateBpm() { $('#lcd-bpm').textContent = Math.round((60 * FRAME_RATE) / this.project.frames_per_beat); }

  setVoice(v) {
    if (v === this.state.activeVoice) return;
    this.state.activeVoice = v;
    this.selection.clear();
    $$('#voice-seg button').forEach((b) => b.classList.toggle('on', +b.dataset.voice === v));
    this.state.curInstr = this.state.penInstr[v];
    $('#pen-instr').value = String(this.state.curInstr);
    this.instrPanel.render();
    this.updateVoiceCards();
    this.renderSelPanel();
    this.roll.dirty = true;
  }

  fillPenInstr() {
    const sel = $('#pen-instr');
    sel.replaceChildren(...this.project.instruments.map((ins, i) => h('option', { value: String(i) }, `${String(i).padStart(2, '0')} · ${ins.name}`)));
    sel.value = String(this.state.penInstr[this.state.activeVoice]);
  }

  // =================================================================== sélection
  selectionChanged(anchor, live = false) {
    if (anchor && !live && anchor.instr !== this.state.curInstr && this.project.instruments[anchor.instr]) {
      this.state.curInstr = anchor.instr;
      this.state.penInstr[this.state.activeVoice] = anchor.instr;
      $('#pen-instr').value = String(anchor.instr);
      if (!$('#tab-instr').hidden) this.instrPanel.render();
    }
    this.roll.dirty = true;
    clearTimeout(this.selTimer);
    this.selTimer = setTimeout(() => this.renderSelPanel(), live ? 120 : 0);
  }

  renderSelPanel() {
    const r = $('#tab-sel');
    if (!this.project) return;
    const sel = [...this.selection];
    $('[data-tab=sel]').textContent = sel.length ? `Sélection (${sel.length})` : 'Sélection';
    if (!sel.length) {
      r.replaceChildren(h('div.empty-note',
        'Aucune note sélectionnée.', h('br'), h('small', 'Cliquez une note, Maj+clic pour en ajouter, ou glissez un cadre avec l\'outil Sélection. Ctrl+A sélectionne toute la voix.')));
      return;
    }
    const lo = Math.min(...sel.map((n) => n.pitch)), hi = Math.max(...sel.map((n) => n.pitch));
    const st = Math.min(...sel.map((n) => n.start));
    const apply = (fn, label) => { sel.forEach(fn); this.commit(label); };
    const instSel = h('select', { style: { width: '100%' } }, this.project.instruments.map((ins, i) => h('option', { value: String(i) }, `${String(i).padStart(2, '0')} · ${ins.name}`)));
    const instrs = new Set(sel.map((n) => n.instr));
    if (instrs.size === 1) instSel.value = String(sel[0].instr); else instSel.prepend(h('option', { value: '', selected: true }, '(plusieurs)'));
    instSel.onchange = () => { if (instSel.value !== '') apply((n) => { n.instr = +instSel.value; }, 'Instrument appliqué'); };
    const chordSel = h('select', { style: { width: '100%' } }, CHORDS.map(([v, l]) => h('option', { value: v }, l)));
    const ck = (n) => (n.chord || []).join(',');
    const chords = new Set(sel.map(ck));
    if (chords.size === 1) {
      const v = ck(sel[0]);
      if (!CHORDS.some(([c]) => c === v)) chordSel.append(h('option', { value: v }, 'Perso : ' + v));
      chordSel.value = v;
    } else chordSel.prepend(h('option', { value: '*', selected: true }, '(plusieurs)'));
    chordSel.onchange = () => {
      if (chordSel.value === '*') return;
      const c = chordSel.value ? chordSel.value.split(',').map(Number) : [];
      apply((n) => { n.chord = [...c]; }, 'Accord appliqué');
    };
    const btn = (label, fn, title) => h('button.btn.small', { onclick: fn, title }, label);
    const voiceNotes = this.curNotes();
    const midiV = this.state.view === 'pattern';
    r.replaceChildren(
      h('div.sect', h('h4', midiV ? `${sel.length} note(s) · ${this.curLane().name}` : `${sel.length} note${sel.length > 1 ? 's' : ''} · voix ${this.state.activeVoice + 1}`),
        h('div.kv', h('span', 'Hauteurs'), h('b', lo === hi ? noteName(lo) : `${noteName(lo)} → ${noteName(hi)}`),
          h('span', 'Début'), h('b', `${fmtTime(st / FRAME_RATE)} (trame ${st})`),
          sel.length === 1 ? [h('span', 'Durée'), h('b', `${sel[0].len} trames · ${(sel[0].len / this.project.frames_per_beat).toFixed(2)} temps`)] : null)),
      midiV ? null : h('div.sect', h('h4', 'Instrument'), instSel),
      midiV ? null : h('div.sect', h('h4', 'Accord (arpège 50 Hz)'), chordSel, h('p.hint', 'L\'arpège alterne les notes de l\'accord à chaque trame : la polyphonie façon C64.')),
      h('div.sect', h('h4', 'Transposer'), h('div.grid4',
        btn('−8ve', () => apply((n) => { n.pitch = clamp(n.pitch - 12, 12, 107); }, 'Transposé')),
        btn('−1', () => apply((n) => { n.pitch = clamp(n.pitch - 1, 12, 107); }, 'Transposé')),
        btn('+1', () => apply((n) => { n.pitch = clamp(n.pitch + 1, 12, 107); }, 'Transposé')),
        btn('+8ve', () => apply((n) => { n.pitch = clamp(n.pitch + 12, 12, 107); }, 'Transposé')))),
      h('div.sect', h('h4', 'Durée & placement'), h('div.grid2',
        btn('÷ 2', () => apply((n) => { n.len = Math.max(1, Math.round(n.len / 2)); }, 'Durée ÷2')),
        btn('× 2', () => apply((n) => { n.len *= 2; }, 'Durée ×2')),
        btn('Legato', () => {
          const sorted = [...voiceNotes].sort((a, b) => a.start - b.start);
          sel.forEach((n) => { const nx = sorted.find((m) => m.start > n.start); if (nx) n.len = nx.start - n.start; });
          this.commit('Legato');
        }, 'Prolonge chaque note jusqu\'à la suivante'),
        btn('Quantifier', () => this.quantize(), 'Cale début et durée sur la grille (Q)'),
        btn('Staccato', () => apply((n) => { n.len = Math.max(1, Math.round(n.len * 0.5)); }, 'Staccato')),
        btn('Dupliquer →', () => this.duplicate(), 'Ctrl+D'))),
      h('div.sect', h('h4', midiV ? 'Actions' : 'Déplacer vers la voix'), h('div.grid4',
        midiV ? null : [0, 1, 2].map((v) => btn(String(v + 1), () => this.moveToVoice(v))),
        h('button.btn.small.danger', { onclick: () => this.deleteSel() }, 'Suppr.'))));
  }

  deleteSel() {
    if (!this.selection.size) return;
    const notes = this.curNotes();
    const n = this.selection.size;
    for (let i = notes.length - 1; i >= 0; i--) if (this.selection.has(notes[i])) notes.splice(i, 1);
    this.selection.clear();
    this.commit(`${n} note(s) supprimée(s)`);
  }

  moveToVoice(v) {
    if (v === this.state.activeVoice || !this.selection.size) return;
    const src = this.project.voices[this.state.activeVoice].notes;
    const moved = src.filter((n) => this.selection.has(n));
    this.project.voices[this.state.activeVoice].notes = src.filter((n) => !this.selection.has(n));
    this.project.voices[v].notes.push(...moved);
    this.setVoice(v);
    moved.forEach((n) => this.selection.add(n));
    this.commit(`Notes déplacées vers la voix ${v + 1}`);
  }

  selectAll() {
    this.selection.clear();
    this.curNotes().forEach((n) => this.selection.add(n));
    this.selectionChanged();
  }

  copy(cut = false) {
    const sel = [...this.selection];
    if (!sel.length) return;
    const st = Math.min(...sel.map((n) => n.start));
    this.clipboard = sel.map((n) => ({ ...clone(n), start: n.start - st }));
    if (cut) this.deleteSel(); else this.status(`${sel.length} note(s) copiée(s)`);
  }

  paste() {
    if (!this.clipboard) return;
    const s = this.snapFrames();
    const at = Math.round(Math.round(this.engine.frame() / s) * s);
    const notes = this.curNotes();
    this.selection.clear();
    for (const c of this.clipboard) { const n = { ...clone(c), start: c.start + at }; notes.push(n); this.selection.add(n); }
    this.commit(`${this.clipboard.length} note(s) collée(s)`);
  }

  duplicate() {
    const sel = [...this.selection];
    if (!sel.length) return;
    const st = Math.min(...sel.map((n) => n.start)), en = Math.max(...sel.map((n) => n.start + n.len));
    const bar = this.project.frames_per_beat * this.project.beats_per_bar;
    const span = Math.max(1, Math.round(Math.ceil((en - st) / this.snapFrames() - 0.001) * this.snapFrames()));
    const off = span >= bar * 0.9 ? Math.round(Math.ceil((en - st) / bar - 0.001) * bar) : span;
    const notes = this.curNotes();
    this.selection.clear();
    for (const n of sel) { const c = { ...clone(n), start: n.start + off }; notes.push(c); this.selection.add(c); }
    this.commit('Dupliqué');
  }

  /** Déplace / transpose la sélection, ou toutes les notes de la piste si rien n'est sélectionné (comme FL Studio). */
  nudge(df, dp) {
    const notes = this.selection.size ? [...this.selection] : this.curNotes();
    if (!notes.length) return;
    for (const n of notes) { n.start = Math.max(0, n.start + df); n.pitch = clamp(n.pitch + dp, 12, 107); }
    if (dp) { const a = notes[0]; this.previewNote(a.pitch, a.instr, a.chord); }
    this.commit(dp ? 'Transposé' : 'Déplacé');
  }

  // =================================================================== registres
  buildRegs() {
    const r = $('#tab-regs');
    const names = ['FREQ LO', 'FREQ HI', 'PW LO', 'PW HI', 'CONTRÔLE', 'ATK/DEC', 'SUS/REL'];
    const rows = [];
    this.regCells = [];
    for (let v = 0; v < 3; v++) {
      rows.push(h('tr', h('td.reg-voice', { colSpan: 3, style: { '--vc': VOICE_COLORS[v] } }, `VOIX ${v + 1}`), h('td.desc.reg-voice', { style: { '--vc': VOICE_COLORS[v] } }, '')));
      this.regCells.push(rows[rows.length - 1].lastChild);
      for (let i = 0; i < 7; i++) {
        const a = v * 7 + i;
        const val = h('td.val', '00');
        rows.push(h('tr', h('td.addr', '$D4' + a.toString(16).toUpperCase().padStart(2, '0')), h('td', names[i]), val, h('td.desc', '')));
        this.regCells.push(val);
      }
    }
    rows.push(h('tr', h('td.reg-voice', { colSpan: 4, style: { '--vc': '#8b7bff' } }, 'FILTRE & VOLUME')));
    ['FC LO', 'FC HI', 'RES/FILT', 'MODE/VOL'].forEach((nm, i) => {
      const a = 21 + i;
      const val = h('td.val', '00');
      rows.push(h('tr', h('td.addr', '$D4' + a.toString(16).toUpperCase()), h('td', nm), val, h('td.desc', '')));
      this.regCells.push(val);
    });
    r.replaceChildren(h('table.regs', h('tr', h('th', 'Adr.'), h('th', 'Registre'), h('th', 'Val.'), h('th', 'Décodé')), rows),
      h('p.hint', 'Valeurs écrites par le player 6502 à chaque trame, pendant la lecture.'));
    this.prevRegs = new Uint8Array(25);
  }

  updateRegs(regs) {
    if ($('#tab-regs').hidden || !this.regCells) return;
    let ci = 0;
    for (let v = 0; v < 3; v++) {
      const hdr = this.regCells[ci++];
      if (regs) {
        const f = regs[v * 7] | (regs[v * 7 + 1] << 8);
        const p = sidFreqToPitch(f);
        hdr.textContent = `${p > 0 ? noteName(Math.round(p)) : '—'} · ${(f * 985248 / 16777216).toFixed(1)} Hz · env ${regs[25 + v]}`;
      }
      for (let i = 0; i < 7; i++) {
        const a = v * 7 + i, cell = this.regCells[ci++];
        const val = regs ? regs[a] : 0;
        cell.textContent = val.toString(16).toUpperCase().padStart(2, '0');
        cell.classList.toggle('ch', !!regs && val !== this.prevRegs[a]);
        if (i === 4) cell.nextSibling.textContent = waveName(val) + (val & 1 ? ' · GATE' : '');
        if (i === 3) { const pw = (regs ? regs[a - 1] | ((val & 15) << 8) : 0); cell.nextSibling.textContent = Math.round(pw / 40.95) + ' %'; }
      }
    }
    for (let i = 21; i < 25; i++) {
      const cell = this.regCells[ci++];
      const val = regs ? regs[i] : 0;
      cell.textContent = val.toString(16).toUpperCase().padStart(2, '0');
      cell.classList.toggle('ch', !!regs && val !== this.prevRegs[i]);
      if (i === 23) cell.nextSibling.textContent = `rés. ${val >> 4} · voix ${[1, 2, 4].map((b, k) => (val & b ? k + 1 : '')).join('') || '—'}`;
      if (i === 24) cell.nextSibling.textContent = ['LP', 'BP', 'HP'].filter((_, k) => val & (0x10 << k)).join('+') + ` · vol ${val & 15}`;
    }
    if (regs) this.prevRegs.set(regs.subarray(0, 25));
  }

  // =================================================================== fichiers
  async importMidiToPattern(file) {
    const p = this.project;
    if (!p) return;
    if (!p.midi) {
      if (!confirm(t('Créer des pistes MIDI à partir des 3 voix SID ? Les voix seront ensuite recalculées depuis les pistes (un instrument par voix).'))) return;
      p.midi = layerFromVoices(p);
    }
    try {
      const r = await importMidiPattern(this, file);
      if (this.state.view !== 'pattern') this.setView('pattern');
      toast(t(`Pattern créé : ${r.notes} notes, ${r.added} nouvelle(s) piste(s).`), 'ok');
    } catch (e) { toast(e.message, 'error'); }
  }

  async importMidiFile(file) {
    try {
      const data = await api.bytes('/api/midi', await file.arrayBuffer());
      this.midiName = file.name;
      this.state.mapping = null;
      this.state.mappingFor = null;
      openMapping(this, data, file.name);
    } catch (e) { toast(e.message, 'error'); }
  }

  remap() {
    const p = this.project;
    if (p?.midi) {
      const song = songOf(p);
      openMapping(this, { song, suggestion: p.midi.maps, onApply: (maps) => { p.midi.maps = maps; const v = this.state.view; this.state.view = 'playlist'; this.commit('Voix SID réglées'); this.state.view = v; } }, p.title);
      return;
    }
    if (this.midi) openMapping(this, this.midi, this.midiName);
  }

  async loadDemo() {
    try {
      const buf = await (await fetch('demo/demo.mid')).arrayBuffer();
      await this.importMidiFile(new File([buf], 'demo.mid'));
    } catch (e) { toast('Démo introuvable : ' + e.message, 'error'); }
  }

  async openJson(file) { this.openProjectData(await file.text(), { name: file.name }); }

  openProjectData(text, file) {
    try {
      const p = JSON.parse(text);
      if (!p.voices || !p.instruments) throw new Error('Projet invalide');
      while (p.voices.length < 3) p.voices.push({ notes: [] });
      this.loadProject(p, { file: file.path || file.handle ? file : null, view: p.midi ? 'playlist' : 'sid' });
      if (file.path) addRecentFile(file.path, file.name);
      toast('Projet chargé.', 'ok');
    } catch (e) { toast('Impossible d\'ouvrir le projet : ' + e.message, 'error'); }
  }

  /** Ouvrir un projet : dialogue natif (desktop), sélecteur du navigateur, ou chemin connu. */
  async openProject(path = '') {
    try {
      const f = await openFile(['m2s', 'json'], path);
      if (f) this.openProjectData(new TextDecoder().decode(f.bytes), f);
    } catch (e) {
      if (path) { removeRecentFile(path); this.renderHome(); }
      toast(e.message, 'error');
    }
  }

  /** Enregistrer (dans le fichier courant) ou Enregistrer sous. */
  async saveProject(as = false) {
    if (!this.project) return;
    const snap = this.snapshot();
    const p = JSON.parse(snap);
    delete p._id;
    try {
      const res = await saveFile(new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' }), this.fileBase() + '.m2s', 'm2s', as ? null : this.file);
      if (!res && (isDesktop() || 'showSaveFilePicker' in window)) return; // annulé
      if (res) { this.file = res; addRecentFile(res.path, res.name); }
      this.savedSnap = snap;
      this.updateTitle();
      this.status(t('Projet enregistré') + (res ? ' : ' + res.name : ''));
    } catch (e) { toast(e.message, 'error'); }
  }

  isDirty() { return !!this.project && this.savedSnap !== this.snapshot(); }

  updateTitle() {
    const name = this.file?.name || this.project?.title || '';
    const mark = this.project && this.isDirty() ? '● ' : '';
    document.title = this.project ? `${mark}${name} — MIDI2SID` : 'MIDI2SID';
    $('#file-name').textContent = this.file ? this.file.name : '';
    $('#file-name').classList.toggle('dirty', !!mark);
  }

  /** Exporte un fichier (sid, wav, mid) : dialogue d'enregistrement quand c'est possible. */
  async exportBlob(blob, ext, msg) {
    const res = await saveFile(blob, this.fileBase() + '.' + ext, ext);
    if (res || !(isDesktop() || 'showSaveFilePicker' in window)) toast(msg, 'ok');
  }

  fileBase() { return (this.project.title || 'morceau').replace(/[^\w\- ]+/g, '_').trim() || 'morceau'; }

  async exportSid() {
    try {
      const blob = await api.jsonToBlob('/api/export/sid', this.project);
      await this.exportBlob(blob, 'sid', `Fichier SID exporté (${(blob.size / 1024).toFixed(1)} Ko) — lisible par VICE, sidplayfp, JSIDPlay…`);
    } catch (e) { toast(e.message, 'error'); }
  }

  async exportWav() {
    try {
      this.status('Rendu WAV…');
      const blob = await api.jsonToBlob('/api/export/wav', this.project);
      await this.exportBlob(blob, 'wav', 'WAV exporté.');
    } catch (e) { toast(e.message, 'error'); }
  }

  syncChip() { $$('#chip-seg button').forEach((b) => b.classList.toggle('on', b.dataset.chip === this.project.chip)); }

  status(msg) { $('#status').textContent = msg; }

  // =================================================================== modales
  makeModal() {
    const back = $('#modal-back'), box = $('#modal');
    let onClose = null;
    const m = {
      open(children, opts = {}) {
        box.replaceChildren(...children);
        onClose = opts.onClose || null;
        back.hidden = false;
        box.className = 'modal ' + (opts.cls || '');
      },
      close() { back.hidden = true; box.replaceChildren(); if (onClose) onClose(); onClose = null; },
      get isOpen() { return !back.hidden; },
    };
    back.addEventListener('mousedown', (e) => { if (e.target === back) m.close(); });
    return m;
  }

  showHelp() {
    const sections = [
      ['Général', [
        ['?', 'Afficher cette aide'], ['Ctrl+Alt+N', 'Nouveau projet'], ['Ctrl+O', 'Importer un MIDI'], ['Ctrl+I', 'Réglages du morceau (tempo, mesure, longueur)'], ['Ctrl+S', 'Enregistrer le projet'], ['Ctrl+Maj+S', 'Enregistrer sous…'], ['Ctrl+Maj+O', 'Ouvrir un projet'],
        ['Ctrl+,', 'Paramètres'], ['Ctrl+Z / Ctrl+Maj+Z', 'Annuler / rétablir'], ['Ctrl+Y', 'Rétablir'], ['Tab', 'Panneau latéral'], ['Échap', 'Fermer la fenêtre / désélectionner'],
      ]],
      ['Transport', [
        ['Espace', 'Lecture / pause'], ['Origine', 'Retour au début'], ['L', 'Boucle on/off'], ['Maj + glisser règle', 'Définir la boucle'], ['Clic sur la règle', 'Déplacer la tête de lecture'],
      ]],
      ['Piano roll (Pattern et Voix SID)', [
        ['D / B', 'Outil crayon'], ['S / V', 'Outil sélection'], ['Clic', 'Poser une note (crayon)'], ['Glisser bord droit', 'Changer la durée'],
        ['Clic droit (glisser)', 'Gomme'], ['Alt + glisser', 'Dupliquer les notes'], ['Ctrl + glisser', 'Sans grille'], ['Maj + clic', 'Ajouter à la sélection'],
        ['Ctrl+A', 'Tout sélectionner'], ['Ctrl+C / X / V', 'Copier / couper / coller (à la tête)'], ['Ctrl+D', 'Dupliquer après'], ['Suppr', 'Supprimer'],
        ['↑ ↓ (ou Maj)', 'Transposer d\'un demi-ton (sélection, sinon toute la piste)'], ['Ctrl + ↑ ↓', 'Transposer d\'une octave'], ['← → (ou Maj)', 'Décaler d\'un pas de grille'], ['Ctrl + ← →', 'Décaler d\'une trame'],
        ['Q', 'Quantifier (sélection ou piste)'], ['Double-clic (sélection)', 'Supprimer la note'], ['Clic sur le clavier', 'Écouter une note'],
      ]],
      ['Voix SID', [['1 2 3', 'Voix active'], ['M', 'Muet voix active']]],
      ['Playlist', [
        ['Clic (crayon)', 'Placer le pattern choisi'], ['Glisser dans le vide (sélection)', 'Cadre de sélection'], ['Ctrl + glisser', 'Cadre de sélection'],
        ['Maj + clic', 'Ajouter / retirer de la sélection'], ['Glisser', 'Déplacer (à la mesure)'], ['Maj + glisser', 'Déplacer au temps'], ['Alt + glisser', 'Copier les clips'],
        ['Suppr / clic droit', 'Retirer les clips'], ['Ctrl+A', 'Tout sélectionner'], ['Ctrl+D', 'Dupliquer la sélection'], ['← → (Maj)', 'Décaler d\'une mesure (d\'un temps)'],
        ['↑ ↓', 'Changer de ligne'], ['U', 'Rendre unique'], ['Double-clic', 'Éditer le pattern'], ['Ctrl + molette', 'Zoom'], ['Molette', 'Défilement'],
      ]],
      ['Vue', [
        ['+ / −', 'Zoom horizontal'], ['Ctrl + molette', 'Zoom horizontal'], ['Alt + molette', 'Zoom vertical'], ['Maj + molette', 'Défilement horizontal'], ['Clic molette', 'Déplacer la vue'],
      ]],
    ];
    const search = h('input.help-search', { type: 'search', placeholder: 'Rechercher un raccourci…' });
    const body = h('div.help-cols');
    const fill = () => {
      const q = search.value.trim().toLowerCase();
      body.replaceChildren(...sections.map(([title, rows]) => {
        const rs = rows.filter(([k, d]) => !q || (k + ' ' + d + ' ' + t(d)).toLowerCase().includes(q));
        return rs.length ? h('section.help-sec', h('h3', title), rs.map(([k, d]) => h('div.help-row', h('span', d), h('kbd', k)))) : null;
      }).filter(Boolean));
    };
    search.addEventListener('input', fill);
    fill();
    this.modal.open([
      h('div.modal-head', h('div', h('h2', 'Raccourcis clavier'), h('div.sub', 'Sur Mac, Ctrl correspond à Cmd')), search, h('button.ibtn.x', { onclick: () => this.modal.close() }, '✕')),
      h('div.modal-body.help-body', body),
    ]);
    setTimeout(() => search.focus(), 30);
  }

  /** Réglages globaux du morceau : tempo, mesure, longueur, puce, métadonnées. */
  showMeta() {
    const p = this.project;
    if (!p) return;
    const bar = () => p.frames_per_beat * p.beats_per_bar;
    const v = {
      title: p.title || '', author: p.author || '', released: p.released || '',
      bpm: Math.round((60 * FRAME_RATE) / p.frames_per_beat), beats: p.beats_per_bar,
      bars: Math.max(1, Math.round(p.length / bar())), chip: p.chip,
    };
    const txt = (key, ph) => { const i = h('input', { type: 'text', value: v[key], placeholder: ph, maxLength: 31 }); i.addEventListener('input', () => { v[key] = i.value; }); return i; };
    const num = (key, min, max) => { const i = h('input', { type: 'number', value: String(v[key]), min: String(min), max: String(max) }); i.addEventListener('change', () => { v[key] = clamp(Math.round(+i.value || v[key]), min, max); i.value = v[key]; }); return i; };
    const chip = h('select', h('option', { value: '6581' }, '6581'), h('option', { value: '8580' }, '8580'));
    chip.value = v.chip;
    chip.addEventListener('change', () => { v.chip = chip.value; });
    const midi = !!p.midi;
    const apply = () => {
      document.activeElement?.blur?.();
      this.modal.close();
      p.title = v.title; p.author = v.author; p.released = v.released;
      $('#song-title').value = p.title;
      if (v.chip !== p.chip) { p.chip = v.chip; this.syncChip(); }
      p.beats_per_bar = v.beats;
      this.setTempo(v.bpm, false);
      if (!midi) p.length = Math.max(25, Math.round(v.bars * bar()));
      this.commit('Réglages du morceau');
      if (midi) rearrange(this);
      this.updateBpm();
      this.roll.dirty = true;
      if (this.playlist) this.playlist.dirty = true;
    };
    this.modal.open([
      h('div.modal-head', h('div', h('h2', 'Morceau'), h('div.sub', 'Réglages globaux — les notes restent sur les mêmes temps')), h('button.ibtn.x', { onclick: () => this.modal.close() }, '✕')),
      h('div.modal-body', h('div.form-grid',
        h('label', 'Tempo (BPM)'), num('bpm', 30, 300),
        h('label', 'Temps par mesure'), num('beats', 2, 12),
        ...(midi ? [] : [h('label', 'Longueur (mesures)'), num('bars', 1, 999)]),
        h('label', 'Puce SID'), chip,
        h('label', 'Titre'), txt('title', 'Titre'),
        h('label', 'Auteur'), txt('author', 'Votre nom'),
        h('label', 'Publié'), txt('released', '2026 Mon groupe'))),
      h('div.modal-foot', h('div.spacer'), h('button.btn', { onclick: () => this.modal.close() }, 'Annuler'), h('button.btn.primary', { onclick: apply }, 'Appliquer')),
    ]);
  }

  // ------------------------------------------------ lecteur .sid
  async openSidPlayer(file) {
    let info;
    const bytes = await file.arrayBuffer();
    try { info = await api.bytes('/api/sid/info', bytes); } catch (e) { toast(e.message, 'error'); return; }
    this.engine.pause();
    document.body.classList.remove('playing');
    const eng = new Engine();
    eng.setVolume(this.engine.volume);
    const scopes = [0, 1, 2].map(() => h('canvas'));
    const bar = h('i');
    const time = h('b', '00:00');
    const songSel = h('select', Array.from({ length: info.songs }, (_, i) => h('option', { value: String(i + 1) }, `Sous-morceau ${i + 1}${i + 1 === info.start_song ? ' ★' : ''}`)));
    songSel.value = String(info.start_song);
    const chipSel = h('select', h('option', { value: '' }, 'Puce : auto (' + info.model + ')'), h('option', { value: '6581' }, '6581'), h('option', { value: '8580' }, '8580'));
    const durSel = h('select', [60, 120, 180, 300, 600].map((s) => h('option', { value: String(s) }, `${s / 60} min`)));
    durSel.value = '180';
    const playBtn = h('button.btn.primary', '▶ Lire');
    let raf = 0, loaded = false;
    const load = async () => {
      playBtn.textContent = 'Rendu…';
      playBtn.disabled = true;
      try {
        const q = `?song=${songSel.value}&seconds=${durSel.value}${chipSel.value ? '&chip=' + chipSel.value : ''}`;
        const buf = await api.bytes('/api/sid/render' + q, bytes, 'buf');
        eng.stop();
        eng.load(parseRender(buf));
        eng.play(0);
        loaded = true;
      } catch (e) { toast(e.message, 'error'); }
      playBtn.disabled = false;
      playBtn.textContent = '❚❚ Pause';
    };
    playBtn.onclick = () => {
      if (!loaded) load();
      else if (eng.playing) { eng.pause(); playBtn.textContent = '▶ Lire'; }
      else { eng.play(); playBtn.textContent = '❚❚ Pause'; }
    };
    [songSel, chipSel, durSel].forEach((s) => { s.onchange = () => { loaded = false; load(); }; });
    const prog = h('div.progress', bar);
    prog.onclick = (e) => { const r = prog.getBoundingClientRect(); eng.seek(((e.clientX - r.left) / r.width) * eng.duration); };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const fr = eng.frame();
      const regs = eng.playing ? eng.regsAt(fr) : null;
      scopes.forEach((c, v) => drawScope(c, regs, v, VOICE_COLORS[v], { glow: 10 }));
      bar.style.width = (eng.duration ? (eng.position() / eng.duration) * 100 : 0) + '%';
      time.textContent = fmtTime(eng.position()).slice(0, 5) + ' / ' + fmtTime(eng.duration).slice(0, 5);
    };
    this.modal.open([
      h('div.modal-head', h('div', h('h2', 'Lecteur SID'), h('div.sub', `${file.name} · ${info.kind} v${info.version}`)), h('button.ibtn.x', { onclick: () => this.modal.close() }, '✕')),
      h('div.modal-body.player',
        h('div.player-info', h('div', h('h3', info.name || 'Sans titre'), h('p', `${info.author || 'Auteur inconnu'} · ${info.released || ''}`)),
          h('div.kv', h('span', 'Chargement'), h('b', '$' + info.load.toString(16).toUpperCase().padStart(4, '0')),
            h('span', 'Init / Play'), h('b', `$${info.init.toString(16).toUpperCase()} / $${info.play.toString(16).toUpperCase()}`),
            h('span', 'Taille'), h('b', info.size + ' o'), h('span', 'Vidéo'), h('b', info.clock))),
        h('div.player-scopes', scopes),
        prog,
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '14px', alignItems: 'center', flexWrap: 'wrap' } }, playBtn, songSel, chipSel, durSel, h('div.spacer'), time),
        h('p.hint', 'Émulation 6502 + SID intégrée. Les morceaux RSID qui dépendent finement du matériel peuvent mal sonner.')),
    ], { onClose: () => { cancelAnimationFrame(raf); eng.stop(); } });
    loop();
    load();
  }

  // =================================================================== liaisons UI
  bind() {
    const act = {
      new: () => this.showNewProject(),
      settings: () => this.showSettings(),
      'toggle-side': () => this.toggleSide(),
      'view-pattern': () => this.setView('pattern'),
      'import-midi': () => $('#file-midi').click(),
      'import-midi-pat': () => $('#file-midi-pat').click(),
      remap: () => this.remap(),
      'open-project': () => this.openProject(),
      'save-project': () => this.saveProject(),
      'save-project-as': () => this.saveProject(true),
      'open-sid': () => $('#file-sid').click(),
      demo: () => this.loadDemo(),
      rewind: () => { this.seekFrame(0); this.roll.scrollX = 0; },
      play: () => this.togglePlay(),
      stop: () => this.stop(),
      loop: () => this.toggleLoop(),
      follow: (b) => { this.state.follow = !this.state.follow; b.classList.toggle('on', this.state.follow); },
      'export-sid': () => this.exportSid(),
      'export-wav': () => this.exportWav(),
      'export-mid': () => this.exportBlob(projectToMidi(this.project), 'mid', 'Fichier MIDI exporté.').catch((e) => toast(e.message, 'error')),
      home: () => this.showHome(),
      resume: () => this.hideHome(),
      meta: () => this.showMeta(),
      'detect-scale': () => { const s = detectScale(this.project); this.setScale(s.root, s.mode); },
      'zoom-in': () => this.roll.zoomBy(1.4),
      'zoom-out': () => this.roll.zoomBy(1 / 1.4),
      'zoom-fit': () => this.roll.fit(),
      undo: () => this.undo(),
      redo: () => this.redo(),
      help: () => this.showHelp(),
    };
    document.addEventListener('click', (e) => {
      const m = e.target.closest('[data-menu]');
      if (!m && e.target.closest('.dropdown.keep') && !e.target.closest('[data-action]')) return;
      $$('.dropdown.open').forEach((d) => { if (!m || d.id !== 'menu-' + m.dataset.menu) d.classList.remove('open'); });
      if (m) { $('#menu-' + m.dataset.menu).classList.toggle('open'); return; }
      const a = e.target.closest('[data-action]');
      if (a && act[a.dataset.action]) act[a.dataset.action](a);
    });

    $('#file-midi').onchange = (e) => { const f = e.target.files[0]; if (f) this.importMidiFile(f); e.target.value = ''; };
    $('#file-midi-pat').onchange = (e) => { const f = e.target.files[0]; if (f) this.importMidiToPattern(f); e.target.value = ''; };
    $('#file-json').onchange = (e) => { const f = e.target.files[0]; if (f) this.openJson(f); e.target.value = ''; };
    $('#file-sid').onchange = (e) => { const f = e.target.files[0]; if (f) this.openSidPlayer(f); e.target.value = ''; };
    $('#drop-zone').onclick = () => $('#file-midi').click();

    // glisser-déposer de fichiers
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
    window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
    window.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      dragDepth = 0;
      document.body.classList.remove('dragging');
      const f = e.dataTransfer.files[0];
      const n = f.name.toLowerCase();
      if (n.endsWith('.sid')) this.openSidPlayer(f);
      else if (n.endsWith('.json')) this.openJson(f);
      else this.importMidiFile(f);
    });

    $('#song-title').addEventListener('input', (e) => { if (this.project) this.project.title = e.target.value; });
    $('#song-title').addEventListener('change', () => this.commit('Titre modifié'));
    $('#volume').addEventListener('input', (e) => { this.engine.setVolume(+e.target.value); saveSettings({ volume: +e.target.value }); });
    $('#volume').value = settings.volume; this.engine.setVolume(settings.volume);
    $('#snap').value = settings.snap;
    $('#show-ghosts').checked = settings.ghosts;
    $('[data-action=follow]').classList.toggle('on', settings.follow);
    $$('#chip-seg button').forEach((b) => b.addEventListener('click', () => {
      if (!this.project) return;
      this.project.chip = b.dataset.chip;
      this.syncChip();
      this.commit('Puce ' + b.dataset.chip);
    }));
    $$('#tool-seg button').forEach((b) => b.addEventListener('click', () => this.setTool(b.dataset.tool)));
    $$('#voice-seg button').forEach((b) => b.addEventListener('click', () => this.setVoice(+b.dataset.voice)));
    $('#pen-instr').addEventListener('change', (e) => this.setCurInstr(+e.target.value));
    $('#snap').addEventListener('change', (e) => { this.state.snap = e.target.value; this.roll.lastLen = 0; this.roll.dirty = true; });
    $$('#view-seg button').forEach((b) => b.addEventListener('click', () => this.setView(b.dataset.view)));
    $('#scale-root').addEventListener('change', (e) => this.setScale(+e.target.value, this.project.scale?.mode || 'major'));
    $('#scale-mode').addEventListener('change', (e) => this.setScale(this.project.scale?.root || 0, e.target.value));
    $('#show-ghosts').addEventListener('change', (e) => { this.state.showGhosts = e.target.checked; this.roll.dirty = true; });
    $$('#side-tabs button').forEach((b) => b.addEventListener('click', () => {
      $$('#side-tabs button').forEach((x) => x.classList.toggle('on', x === b));
      ['instr', 'sel', 'regs'].forEach((t) => { $('#tab-' + t).hidden = t !== b.dataset.tab; });
      if (b.dataset.tab === 'instr') this.instrPanel.render();
      this.scopeDirty = true;
    }));

    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('beforeunload', (e) => { if (!isDesktop() && this.isDirty() && this.file) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('beforeunload', (e) => { if (this.history.length) { e.preventDefault(); e.returnValue = ''; } });
  }

  fillScale() {
    const rs = $('#scale-root'), ms = $('#scale-mode');
    rs.replaceChildren(...Array.from({ length: 12 }, (_, i) => h('option', { value: String(i) }, pitchClassName(i))));
    ms.replaceChildren(...SCALES.map(([id, name]) => h('option', { value: id }, name)));
    if (!this.project) return;
    const sc = this.project.scale || { root: 0, mode: 'chromatic' };
    rs.value = String(sc.root);
    ms.value = sc.mode;
    rs.disabled = sc.mode === 'chromatic';
  }

  setScale(root, mode, label = 'Gamme modifiée') {
    this.project.scale = { root, mode };
    this.fillScale();
    this.roll.dirty = true;
    const def = SCALES.find((s) => s[0] === mode);
    if (mode !== 'chromatic') {
      const inScale = scaleMask(this.project.scale);
      let out = 0;
      for (const v of this.project.voices) for (const n of v.notes) {
        const ins = this.project.instruments[n.instr];
        if (!(ins && ins.wave.some((w) => w.absolute)) && !inScale[n.pitch % 12]) out++;
      }
      this.status(`${pitchClassName(root)} ${def ? def[1] : ''} · ${out} note(s) hors gamme`);
      this.history.push(this.lastSnap);
      this.lastSnap = this.snapshot();
      return;
    }
    this.commit(label);
  }

  setLanguage(l) {
    if (l === getLang()) return;
    setLang(l);
    this.renderHome();
    this.fillScale();
    localizeInstruments(this.presets);
    if (this.project) {
      localizeInstruments(this.project.instruments);
      this.lastSnap = this.snapshot();
      this.fillPenInstr();
      this.instrPanel.render();
      this.renderSelPanel();
      this.refreshStats();
      this.scopeDirty = true;
      this.roll.dirty = true;
    }
  }

  setTool(t) {
    this.state.tool = t;
    $$('#tool-seg button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    this.roll.dirty = true;
  }

  onKey(e) {
    const tag = e.target.tagName;
    if (tag === 'INPUT' && !['range', 'checkbox'].includes(e.target.type)) return;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (this.modal.isOpen) { if (e.key === 'Escape') this.modal.close(); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 'o' && e.shiftKey) { e.preventDefault(); this.openProject(); return; }
    if (ctrl && k === 'o') { e.preventDefault(); $('#file-midi').click(); return; }
    if (ctrl && k === 's' && !this.project) { e.preventDefault(); return; }
    if (ctrl && e.altKey && k === 'n') { e.preventDefault(); this.showNewProject(); return; }
    if (ctrl && k === ',') { e.preventDefault(); this.showSettings(); return; }
    if (ctrl && k === 'i' && this.project) { e.preventDefault(); this.showMeta(); return; }
    if (e.key === 'Tab' && !ctrl && this.project && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) { e.preventDefault(); this.toggleSide(); return; }
    if (!this.project) return;
    if (this.state.view === 'playlist' && this.project.midi && this.playlist.onKey(e, ctrl, e.key.toLowerCase())) return;
    const grid = Math.max(1, Math.round(this.snapFrames()));
    const handled = () => e.preventDefault();
    if (ctrl) {
      if (k === 'z' && !e.shiftKey) { handled(); this.undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { handled(); this.redo(); }
      else if (k === 'a') { handled(); this.selectAll(); }
      else if (k === 'c') { handled(); this.copy(); }
      else if (k === 'x') { handled(); this.copy(true); }
      else if (k === 'v') { handled(); this.paste(); }
      else if (k === 'd') { handled(); this.duplicate(); }
      else if (k === 's') { handled(); this.saveProject(e.shiftKey); }
      else if (e.key === 'ArrowUp') { handled(); this.nudge(0, 12); }
      else if (e.key === 'ArrowDown') { handled(); this.nudge(0, -12); }
      else if (e.key === 'ArrowLeft') { handled(); this.nudge(-1, 0); }
      else if (e.key === 'ArrowRight') { handled(); this.nudge(1, 0); }
      return;
    }
    switch (e.key) {
      case ' ': handled(); this.togglePlay(); break;
      case 'Home': handled(); this.seekFrame(0); this.roll.scrollX = 0; break;
      case 'Delete': case 'Backspace': handled(); this.deleteSel(); break;
      case 'ArrowUp': handled(); this.nudge(0, 1); break;
      case 'ArrowDown': handled(); this.nudge(0, -1); break;
      case 'ArrowLeft': handled(); this.nudge(-grid, 0); break;
      case 'ArrowRight': handled(); this.nudge(grid, 0); break;
      case 'Escape': this.selection.clear(); this.selectionChanged(); break;
      case '1': case '2': case '3': this.setVoice(+e.key - 1); break;
      case '+': case '=': this.roll.zoomBy(1.3); break;
      case '-': this.roll.zoomBy(1 / 1.3); break;
      default:
        if (k === 'd' || k === 'b') this.setTool('draw');
        else if (k === 's' || k === 'v') this.setTool('select');
        else if (k === 'l') this.toggleLoop();
        else if (k === 'q') this.quantize();
        else if (k === 'm') this.toggleMute(this.state.activeVoice);
        else if (k === '?') this.showHelp();
    }
  }
}

startI18n();
window.app = new App();
