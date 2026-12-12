// Piano roll sur canvas : dessin, sélection, déplacement, redimensionnement,
// zoom, défilement, règle (lecture / boucle) et vue d'ensemble.

import { t } from './i18n.js';
import { scaleMask, GM_DRUM_NAMES } from './util.js';
import { setupCanvas, roundRect, isBlack, noteShort, clamp, VOICE_COLORS, MIN_PITCH, MAX_PITCH, sidFreqToPitch } from './util.js';

const KEY_W = 62;
const RULER_H = 30;
const ROWS = MAX_PITCH - MIN_PITCH + 1;

export class PianoRoll {
  constructor(canvas, overview, app) {
    this.cv = canvas;
    this.ov = overview;
    this.app = app;
    this.zoomX = 4;
    this.rowH = 15;
    this.scrollX = 0;
    this.scrollY = MAX_PITCH - 84; // Do6 en haut
    this.drag = null;
    this.hover = null;
    this.lastLen = 0;
    this.dirty = true;
    this.mouse = { x: -1, y: -1 };
    canvas.tabIndex = 0;

    canvas.addEventListener('mousedown', (e) => this.onDown(e));
    window.addEventListener('mousemove', (e) => this.onMove(e));
    window.addEventListener('mouseup', (e) => this.onUp(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('dblclick', (e) => this.onDbl(e));
    canvas.addEventListener('mouseleave', () => { this.mouse = { x: -1, y: -1 }; this.hover = null; this.dirty = true; });
    overview.addEventListener('mousedown', (e) => this.onOverview(e));
    new ResizeObserver(() => { this.dirty = true; }).observe(canvas);
  }

  get project() { return this.app.project; }
  get voice() { return this.app.activeLane(); }
  notesOf(v) { return this.project ? (this.app.lanes()[v]?.notes || []) : []; }

  // ------------------------------------------------ géométrie
  xOf(f) { return KEY_W + (f - this.scrollX) * this.zoomX; }
  frameAt(x) { return this.scrollX + (x - KEY_W) / this.zoomX; }
  yOf(p) { return RULER_H + (MAX_PITCH - p - this.scrollY) * this.rowH; }
  pitchAt(y) { return MAX_PITCH - Math.floor((y - RULER_H) / this.rowH + this.scrollY); }
  get width() { return this.cv.clientWidth; }
  get height() { return this.cv.clientHeight; }
  viewFrames() { return (this.width - KEY_W) / this.zoomX; }

  snap() { return this.app.snapFrames(); }
  snapRound(f) { const s = this.snap(); return Math.max(0, Math.round(Math.round(f / s) * s)); }
  snapFloor(f) { const s = this.snap(); return Math.max(0, Math.round(Math.floor(f / s + 1e-6) * s)); }

  clampScroll() {
    const len = this.project ? this.app.timelineLength() : 1000;
    this.scrollX = clamp(this.scrollX, 0, Math.max(0, len + 200 - this.viewFrames() * 0.5));
    const visRows = (this.height - RULER_H) / this.rowH;
    this.scrollY = clamp(this.scrollY, 0, Math.max(0, ROWS - visRows));
  }

  fit() {
    if (!this.project) return;
    const w = this.width - KEY_W - 20;
    this.zoomX = clamp(w / Math.max(50, this.app.timelineLength()), 0.2, 40);
    this.scrollX = 0;
    this.centerOnNotes();
    this.dirty = true;
  }

  centerOnNotes() {
    let lo = 127, hi = 0;
    const lane = this.app.curLane();
    const drum = this.app.state.view === 'pattern' && lane?.is_drum;
    for (const v of drum ? [lane] : this.app.lanes()) for (const n of v.notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
    if (hi < lo) { lo = drum ? 35 : 48; hi = drum ? 51 : 72; }
    const visRows = (this.height - RULER_H) / this.rowH;
    const mid = (lo + hi) / 2;
    this.scrollY = MAX_PITCH - mid - visRows / 2;
    this.clampScroll();
  }

  zoomBy(factor, anchorX = (this.width + KEY_W) / 2) {
    const f = this.frameAt(anchorX);
    this.zoomX = clamp(this.zoomX * factor, 0.2, 40);
    this.scrollX = f - (anchorX - KEY_W) / this.zoomX;
    this.clampScroll();
    this.dirty = true;
  }

  ensureVisible(frame) {
    const x = this.xOf(frame);
    if (x > this.width - 40 || x < KEY_W) {
      this.scrollX = Math.max(0, frame - this.viewFrames() * 0.08);
      this.dirty = true;
    }
  }

  // ------------------------------------------------ test de collision
  hit(x, y) {
    if (!this.project) return null;
    const notes = this.notesOf(this.voice);
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      const x0 = this.xOf(n.start), x1 = this.xOf(n.start + n.len), y0 = this.yOf(n.pitch);
      if (x >= x0 && x <= Math.max(x1, x0 + 4) && y >= y0 && y < y0 + this.rowH) {
        const edge = x > Math.max(x0 + (x1 - x0) * 0.6, x1 - 7);
        return { note: n, edge };
      }
    }
    return null;
  }

  pos(e) {
    const r = this.cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ------------------------------------------------ souris
  onDown(e) {
    if (!this.project) return;
    this.cv.focus();
    const { x, y } = this.pos(e);
    const app = this.app;
    const sel = app.selection;

    if (e.button === 1) { // molette : panoramique
      this.drag = { mode: 'pan', x, y, sx: this.scrollX, sy: this.scrollY };
      e.preventDefault();
      return;
    }

    if (y < RULER_H && x > KEY_W) {
      const f = Math.max(0, this.frameAt(x));
      if (e.shiftKey) {
        const s = this.snapRound(f);
        this.drag = { mode: 'loop', a: s };
        app.setLoopRange(s, s);
      } else {
        this.drag = { mode: 'seek' };
        app.seekFrame(f);
      }
      return;
    }

    if (x < KEY_W) {
      const p = this.pitchAt(y);
      if (p >= MIN_PITCH && p <= MAX_PITCH) {
        this.drag = { mode: 'keys', pitch: p };
        app.previewNote(p);
        this.keyDown = p;
        this.dirty = true;
      }
      return;
    }

    const hit = this.hit(x, y);
    const f = this.frameAt(x);
    const p = clamp(this.pitchAt(y), MIN_PITCH, MAX_PITCH);

    if (e.button === 2) {
      // clic droit : gomme (glisser pour effacer plusieurs notes)
      this.drag = { mode: 'erase', erased: 0 };
      if (hit) this.eraseNote(hit.note);
      return;
    }

    if (hit) {
      const n = hit.note;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (sel.has(n)) { sel.delete(n); app.selectionChanged(); this.dirty = true; return; }
        sel.add(n);
      } else if (!sel.has(n)) {
        sel.clear();
        sel.add(n);
      }
      if (e.altKey) {
        // Alt+glisser : duplique la sélection
        const notes = this.notesOf(this.voice);
        const copies = [...sel].map((s) => ({ ...s, chord: [...(s.chord || [])] }));
        notes.push(...copies);
        sel.clear();
        copies.forEach((c) => sel.add(c));
        this.anchorCopy = copies[[...sel].length - 1];
      }
      const anchor = e.altKey ? [...sel][0] : n;
      app.selectionChanged(anchor);
      const orig = new Map([...sel].map((s) => [s, { start: s.start, len: s.len, pitch: s.pitch }]));
      this.drag = {
        mode: hit.edge ? 'resize' : 'move', anchor, orig, f0: f, p0: p, lastDp: 0, moved: false,
      };
      if (!hit.edge) app.previewNote(n.pitch, n.instr, n.chord);
      this.dirty = true;
      return;
    }

    if (this.app.state.tool === 'draw' && !e.shiftKey) {
      const start = this.snapFloor(f);
      const s = this.snap();
      const len = Math.max(1, Math.round(Math.max(1, Math.round((this.lastLen || s) / s)) * s + start) - start);
      const note = { start, len, pitch: p, instr: app.penInstr(), chord: app.penChord() };
      this.notesOf(this.voice).push(note);
      sel.clear();
      sel.add(note);
      app.selectionChanged(note);
      app.previewNote(p, note.instr, note.chord);
      this.drag = {
        mode: 'create', anchor: note, orig: new Map([[note, { start, len, pitch: p }]]), f0: f, p0: p, x0: x, lastDp: 0, moved: false,
      };
      this.dirty = true;
      return;
    }

    // cadre de sélection
    if (!e.shiftKey) sel.clear();
    this.drag = { mode: 'rect', x0: x, y0: y, x1: x, y1: y, base: new Set(sel) };
    app.selectionChanged();
    this.dirty = true;
  }

  onMove(e) {
    const { x, y } = this.pos(e);
    this.mouse = { x, y };
    const d = this.drag;
    if (!d) {
      this.updateCursor(x, y);
      this.dirty = true;
      return;
    }
    const free = e.ctrlKey || e.metaKey;
    const f = this.frameAt(x);
    const p = clamp(this.pitchAt(y), MIN_PITCH, MAX_PITCH);
    const s = this.snap();
    switch (d.mode) {
      case 'pan':
        this.scrollX = d.sx - (x - d.x) / this.zoomX;
        this.scrollY = d.sy - (y - d.y) / this.rowH;
        this.clampScroll();
        break;
      case 'seek':
        this.app.seekFrame(Math.max(0, f));
        break;
      case 'loop': {
        const b = this.snapRound(Math.max(0, f));
        this.app.setLoopRange(Math.min(d.a, b), Math.max(d.a, b));
        break;
      }
      case 'keys':
        if (p !== d.pitch && x < KEY_W) { d.pitch = p; this.keyDown = p; this.app.previewNote(p); }
        break;
      case 'erase': {
        const h = this.hit(x, y);
        if (h) this.eraseNote(h.note);
        break;
      }
      case 'move': {
        let df = f - d.f0;
        df = free ? Math.round(df) : Math.round(Math.round(df / s) * s);
        // le point d'ancrage se cale sur la grille
        if (!free) {
          const o = d.orig.get(d.anchor);
          df = this.snapRound(o.start + df) - o.start;
        }
        let minStart = Infinity, minP = 127, maxP = 0;
        for (const o of d.orig.values()) { minStart = Math.min(minStart, o.start); minP = Math.min(minP, o.pitch); maxP = Math.max(maxP, o.pitch); }
        df = Math.max(df, -minStart);
        const dp = clamp(p - d.p0, MIN_PITCH - minP, MAX_PITCH - maxP);
        for (const [n, o] of d.orig) { n.start = o.start + df; n.pitch = o.pitch + dp; }
        if (dp !== d.lastDp) { d.lastDp = dp; this.app.previewNote(d.anchor.pitch, d.anchor.instr, d.anchor.chord); }
        if (df || dp) d.moved = true;
        this.app.selectionChanged(d.anchor, true);
        break;
      }
      case 'resize':
      case 'create': {
        const o = d.orig.get(d.anchor);
        let end = free ? Math.round(f) : Math.round(Math.ceil(f / s - 0.0001) * s);
        // création : la longueur par défaut est gardée tant qu'on ne glisse pas
        if (d.mode === 'create' && !d.moved && Math.abs(x - d.x0) < 6) break;
        end = Math.max(end, o.start + 1);
        const dl = end - (o.start + o.len);
        for (const [n, oo] of d.orig) n.len = Math.max(1, oo.len + dl);
        d.moved = true;
        this.app.selectionChanged(d.anchor, true);
        break;
      }
      case 'rect': {
        d.x1 = x; d.y1 = y;
        const fa = this.frameAt(Math.min(d.x0, x)), fb = this.frameAt(Math.max(d.x0, x));
        const pa = this.pitchAt(Math.max(d.y0, y)), pb = this.pitchAt(Math.min(d.y0, y));
        const sel = this.app.selection;
        sel.clear();
        d.base.forEach((n) => sel.add(n));
        for (const n of this.notesOf(this.voice)) {
          if (n.start + n.len >= fa && n.start <= fb && n.pitch >= pa && n.pitch <= pb) sel.add(n);
        }
        this.app.selectionChanged();
        break;
      }
    }
    this.dirty = true;
  }

  onUp() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.keyDown = null;
    if (d.mode === 'move' || d.mode === 'resize' || d.mode === 'create') {
      if (d.mode !== 'move') this.lastLen = d.anchor.len;
      if (d.mode === 'create' || d.moved || this.anchorCopy) this.app.commit(d.mode === 'create' ? 'Note ajoutée' : 'Notes modifiées');
      this.anchorCopy = null;
    } else if (d.mode === 'erase' && d.erased) {
      this.app.commit('Notes effacées');
    } else if (d.mode === 'loop') {
      this.app.loopRangeDone();
    }
    this.dirty = true;
  }

  onDbl(e) {
    const { x, y } = this.pos(e);
    const h = this.hit(x, y);
    if (h && this.app.state.tool === 'select') this.eraseNote(h.note, true);
  }

  eraseNote(n, commit = false) {
    const notes = this.notesOf(this.voice);
    const i = notes.indexOf(n);
    if (i < 0) return;
    notes.splice(i, 1);
    this.app.selection.delete(n);
    if (this.drag) this.drag.erased = (this.drag.erased || 0) + 1;
    this.app.selectionChanged();
    if (commit) this.app.commit('Note effacée');
    this.dirty = true;
  }

  onWheel(e) {
    e.preventDefault();
    const { x } = this.pos(e);
    if (e.ctrlKey || e.metaKey) {
      this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, Math.max(x, KEY_W));
    } else if (e.altKey) {
      const old = this.rowH;
      this.rowH = clamp(this.rowH * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 7, 30);
      this.scrollY += ((this.mouse.y - RULER_H) / old) - ((this.mouse.y - RULER_H) / this.rowH);
      this.clampScroll();
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      this.scrollX += (e.deltaX || e.deltaY) / this.zoomX;
      this.clampScroll();
    } else {
      this.scrollY += e.deltaY / this.rowH / 1.5;
      this.clampScroll();
    }
    this.dirty = true;
  }

  onOverview(e) {
    if (!this.project) return;
    const move = (ev) => {
      const r = this.ov.getBoundingClientRect();
      const fx = clamp((ev.clientX - r.left) / r.width, 0, 1) * this.app.timelineLength();
      this.scrollX = Math.max(0, fx - this.viewFrames() / 2);
      this.clampScroll();
      this.dirty = true;
    };
    move(e);
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  updateCursor(x, y) {
    let c = 'default';
    if (y < RULER_H && x > KEY_W) c = 'text';
    else if (x < KEY_W) c = 'pointer';
    else {
      const h = this.hit(x, y);
      if (h) c = h.edge ? 'ew-resize' : 'grab';
      else if (this.app.state.tool === 'draw') c = 'crosshair';
    }
    this.hover = this.hit(x, y);
    this.cv.style.cursor = c;
  }

  // ------------------------------------------------ dessin
  render(playFrame, regs) {
    if (!this.project) return;
    const { ctx, w, h } = setupCanvas(this.cv);
    const fpb = this.project.frames_per_beat;
    const bpb = this.project.beats_per_bar || 4;
    const rowH = this.rowH;
    const f0 = this.scrollX, f1 = this.frameAt(w);
    const pTop = MAX_PITCH - Math.floor(this.scrollY), pBot = this.pitchAt(h) - 1;

    // fond des rangées : clair = dans la gamme, foncé = hors gamme
    const sc = this.project.scale;
    const chromatic = !sc || sc.mode === 'chromatic';
    const mask = scaleMask(sc);
    const root = sc ? sc.root : 0;
    ctx.fillStyle = '#0b0f1e';
    ctx.fillRect(0, 0, w, h);
    for (let p = pTop; p >= Math.max(MIN_PITCH, pBot); p--) {
      if (p > MAX_PITCH) continue;
      const y = this.yOf(p);
      const pc = p % 12;
      if (chromatic) ctx.fillStyle = isBlack(p) ? '#0c1022' : '#111731';
      else if (pc === root) ctx.fillStyle = '#18204a';
      else ctx.fillStyle = mask[pc] ? '#121935' : '#090c18';
      ctx.fillRect(KEY_W, y, w - KEY_W, rowH);
      const bottom = chromatic ? 0 : root;
      if (pc === bottom) { ctx.fillStyle = '#2b3566'; ctx.fillRect(KEY_W, y + rowH - 1, w - KEY_W, 1); }
      else if (chromatic && pc === 5) { ctx.fillStyle = '#19203d'; ctx.fillRect(KEY_W, y + rowH - 1, w - KEY_W, 1); }
    }
    // zone hors morceau
    const xe = this.xOf(this.app.timelineLength());
    if (xe < w) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(Math.max(xe, KEY_W), RULER_H, w - xe, h); }

    // boucle
    const lp = this.app.state.loop;
    if (lp && lp.end > lp.start) {
      const a = this.xOf(lp.start), b = this.xOf(lp.end);
      ctx.fillStyle = this.app.state.loopOn ? 'rgba(139,123,255,0.07)' : 'rgba(139,123,255,0.03)';
      ctx.fillRect(Math.max(a, KEY_W), RULER_H, b - a, h);
    }

    // lignes verticales
    const s = this.snap();
    const drawLines = (step, color) => {
      if (step * this.zoomX < 5) return;
      ctx.fillStyle = color;
      const k0 = Math.floor(f0 / step), k1 = Math.ceil(f1 / step);
      for (let k = k0; k <= k1; k++) {
        // les notes vivent sur des trames entières : la grille aussi
        const x = Math.round(this.xOf(Math.round(k * step)));
        if (x >= KEY_W) ctx.fillRect(x, RULER_H, 1, h - RULER_H);
      }
    };
    drawLines(s, 'rgba(255,255,255,0.035)');
    drawLines(fpb, 'rgba(255,255,255,0.07)');
    drawLines(fpb * bpb, 'rgba(160,170,255,0.18)');

    // notes fantômes des autres voix
    if (this.app.state.showGhosts) {
      for (let v = 0; v < this.app.lanes().length; v++) {
        if (v === this.voice) continue;
        ctx.fillStyle = this.app.laneColor(v) + '30';
        for (const n of this.notesOf(v)) {
          if (n.start > f1 || n.start + n.len < f0) continue;
          const x = this.xOf(n.start), y = this.yOf(n.pitch);
          if (y < RULER_H - rowH || y > h) continue;
          roundRect(ctx, x, y + 2, Math.max(2, n.len * this.zoomX), rowH - 4, 3);
          ctx.fill();
        }
      }
    }

    // notes de la voix active
    const col = this.app.laneColor(this.voice);
    const sel = this.app.selection;
    ctx.font = `600 ${Math.min(11, rowH - 4)}px Inter, Segoe UI, sans-serif`;
    ctx.textBaseline = 'middle';
    for (const n of this.notesOf(this.voice)) {
      if (n.start > f1 || n.start + n.len < f0) continue;
      const x = this.xOf(n.start), y = this.yOf(n.pitch), nw = Math.max(3, n.len * this.zoomX - 1);
      if (y < RULER_H - rowH * 50 || y > h) continue;
      const isSel = sel.has(n);
      const playing = playFrame >= n.start && playFrame < n.start + n.len;
      // accord : notes de l'arpège en filigrane
      if (n.chord && n.chord.length > 1) {
        ctx.fillStyle = col + '40';
        for (const off of n.chord) {
          if (!off) continue;
          const yy = this.yOf(n.pitch + off);
          ctx.fillRect(x + 1, yy + rowH / 2 - 1.5, nw - 2, 3);
        }
      }
      roundRect(ctx, x, y + 1, nw, rowH - 2, Math.min(4, rowH / 3));
      const g = ctx.createLinearGradient(0, y, 0, y + rowH);
      g.addColorStop(0, isSel ? '#ffffff' : col);
      g.addColorStop(1, isSel ? col : shade(col, -0.25));
      ctx.fillStyle = g;
      ctx.globalAlpha = playing ? 1 : 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (isSel || playing) {
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.strokeStyle = isSel ? '#ffffff' : 'rgba(255,255,255,0.7)';
        ctx.stroke();
      }
      if (this.hover && this.hover.note === n && !this.drag) {
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fill();
        if (this.hover.edge) { ctx.fillStyle = '#fff'; ctx.fillRect(x + nw - 3, y + 3, 2, rowH - 6); }
      }
      if (nw > 34 && rowH >= 11) {
        ctx.fillStyle = 'rgba(5,8,20,0.85)';
        const label = noteShort(n.pitch) + (n.chord && n.chord.length > 1 ? ' ♫' : '') + (nw > 90 && n.instr != null ? '  ' + this.app.instrName(n.instr) : '');
        ctx.save();
        ctx.beginPath(); ctx.rect(x + 2, y, nw - 4, rowH); ctx.clip();
        ctx.fillText(label, x + 5, y + rowH / 2 + 0.5);
        ctx.restore();
      }
    }

    // cadre de sélection
    const d = this.drag;
    if (d && d.mode === 'rect') {
      ctx.fillStyle = 'rgba(139,123,255,0.12)';
      ctx.strokeStyle = '#8b7bff';
      ctx.lineWidth = 1;
      const rx = Math.min(d.x0, d.x1), ry = Math.min(d.y0, d.y1);
      ctx.fillRect(rx, ry, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.strokeRect(rx + .5, ry + .5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }

    // fantôme du crayon
    if (!d && this.app.state.tool === 'draw' && !this.hover && this.mouse.x > KEY_W && this.mouse.y > RULER_H) {
      const st = this.snapFloor(this.frameAt(this.mouse.x));
      const p = this.pitchAt(this.mouse.y);
      const len = this.lastLen || Math.max(1, Math.round(s));
      ctx.strokeStyle = col + 'aa';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      roundRect(ctx, this.xOf(st) + .5, this.yOf(p) + 1.5, len * this.zoomX - 1, rowH - 3, 3);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // clavier
    const active = new Map();
    if (regs) {
      for (let v = 0; v < this.app.lanes().length; v++) {
        const b = v * 7;
        if ((regs[b + 4] & 1) && regs[25 + v] > 8) {
          const pp = Math.round(sidFreqToPitch(regs[b] | (regs[b + 1] << 8)));
          if (!active.has(pp)) active.set(pp, VOICE_COLORS[v]);
        }
      }
    }
    ctx.fillStyle = '#0d1120';
    ctx.fillRect(0, RULER_H, KEY_W, h);
    ctx.font = '600 9.5px Inter, Segoe UI, sans-serif';
    const drumLane = this.app.state.view === 'pattern' && this.app.curLane()?.is_drum;
    for (let p = pTop; p >= Math.max(MIN_PITCH, pBot); p--) {
      if (p > MAX_PITCH) continue;
      const y = this.yOf(p);
      const black = isBlack(p);
      const ac = active.get(p) || (this.keyDown === p ? '#8b7bff' : null);
      ctx.fillStyle = ac || (black ? '#1a1f36' : '#d9dcec');
      ctx.fillRect(black ? 0 : 0, y, black ? KEY_W * 0.62 : KEY_W - 1, rowH - (black ? 1 : 0.5));
      if (!black) { ctx.fillStyle = '#9aa0bd'; ctx.fillRect(0, y + rowH - 1, KEY_W - 1, 1); }
      if (!chromatic && mask[p % 12]) {
        // repère de gamme sur le clavier (tonique plus marquée)
        ctx.fillStyle = p % 12 === root ? '#8b7bff' : 'rgba(139,123,255,0.45)';
        ctx.fillRect(KEY_W - 5, y + 2, 3, rowH - 4);
      }
      const drumName = drumLane && GM_DRUM_NAMES[p];
      if (drumName && rowH >= 9) {
        ctx.fillStyle = ac ? '#000' : (black ? '#c9cde6' : '#3b4266');
        ctx.fillText(t(drumName), 4, y + rowH / 2 + 0.5);
      } else if (p % 12 === 0 && rowH >= 9 && !drumLane) {
        ctx.fillStyle = ac ? '#000' : '#525a82';
        ctx.fillText('C' + (p / 12 - 1), KEY_W - 22, y + rowH / 2 + 0.5);
      }
    }
    ctx.fillStyle = '#242c4d';
    ctx.fillRect(KEY_W - 1, RULER_H, 1, h);

    // règle
    ctx.fillStyle = '#0f1428';
    ctx.fillRect(0, 0, w, RULER_H);
    ctx.fillStyle = '#242c4d';
    ctx.fillRect(0, RULER_H - 1, w, 1);
    if (lp && lp.end > lp.start) {
      const a = this.xOf(lp.start), b = this.xOf(lp.end);
      ctx.fillStyle = this.app.state.loopOn ? 'rgba(139,123,255,0.55)' : 'rgba(139,123,255,0.2)';
      ctx.fillRect(Math.max(a, KEY_W), RULER_H - 7, Math.max(0, b - Math.max(a, KEY_W)), 6);
    }
    const bar = fpb * bpb;
    let barStep = 1;
    while (bar * barStep * this.zoomX < 46) barStep *= 2;
    ctx.font = '600 10.5px ui-monospace, Consolas, monospace';
    ctx.textBaseline = 'alphabetic';
    for (let k = Math.floor(f0 / bar / barStep) * barStep; k * bar <= f1; k += barStep) {
      const x = Math.round(this.xOf(k * bar));
      if (x < KEY_W) continue;
      ctx.fillStyle = '#3a4575';
      ctx.fillRect(x, 10, 1, RULER_H - 10);
      ctx.fillStyle = '#8a93b8';
      ctx.fillText(String(k + 1), x + 4, 18);
    }
    if (fpb * this.zoomX > 14) {
      ctx.fillStyle = '#2a3360';
      for (let k = Math.floor(f0 / fpb); k * fpb <= f1; k++) {
        if (k % bpb === 0) continue;
        const x = Math.round(this.xOf(k * fpb));
        if (x >= KEY_W) ctx.fillRect(x, 21, 1, RULER_H - 21);
      }
    }
    ctx.fillStyle = '#0f1428';
    ctx.fillRect(0, 0, KEY_W, RULER_H);
    ctx.fillStyle = this.app.laneColor(this.voice);
    ctx.font = '700 11px Inter, Segoe UI, sans-serif';
    ctx.fillText(this.app.laneLabel().slice(0, 9), 9, 19);

    // tête de lecture
    if (playFrame >= 0) {
      const x = Math.round(this.xOf(playFrame)) + 0.5;
      if (x >= KEY_W && x <= w) {
        ctx.strokeStyle = '#ffffff';
        ctx.shadowColor = '#8b7bff';
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x, RULER_H); ctx.lineTo(x, h); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(x - 6, RULER_H - 10); ctx.lineTo(x + 6, RULER_H - 10); ctx.lineTo(x, RULER_H - 1); ctx.fill();
      }
    }
    this.renderOverview(playFrame);
    this.dirty = false;
  }

  renderOverview(playFrame) {
    const { ctx, w, h } = setupCanvas(this.ov);
    ctx.fillStyle = '#0d1120';
    ctx.fillRect(0, 0, w, h);
    const len = Math.max(1, this.app.timelineLength());
    const sx = w / len;
    let lo = 127, hi = 0;
    for (const v of this.app.lanes()) for (const n of v.notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
    if (hi < lo) { lo = 40; hi = 80; }
    const range = Math.max(12, hi - lo + 1);
    for (let v = 0; v < this.app.lanes().length; v++) {
      ctx.fillStyle = this.app.laneColor(v) + (v === this.voice ? 'ee' : '77');
      for (const n of this.notesOf(v)) {
        const y = 4 + (1 - (n.pitch - lo + 0.5) / range) * (h - 8);
        ctx.fillRect(n.start * sx, y - 1, Math.max(1, n.len * sx), 2);
      }
    }
    const vx = this.scrollX * sx, vw = this.viewFrames() * sx;
    ctx.fillStyle = 'rgba(139,123,255,0.1)';
    ctx.fillRect(vx, 0, vw, h);
    ctx.strokeStyle = 'rgba(139,123,255,0.7)';
    ctx.strokeRect(vx + .5, .5, vw - 1, h - 1);
    if (playFrame >= 0) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(Math.round(playFrame * sx), 0, 1, h);
    }
  }
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => clamp(Math.round(c + (amt < 0 ? c * amt : (255 - c) * amt)), 0, 255);
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
