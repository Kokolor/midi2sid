// Playlist : arrangement des patterns sur une grille de mesures.
import { setupCanvas, roundRect, clamp, CHAN_COLORS } from './util.js';
import { t } from './i18n.js';

const RULER = 24, HEAD = 34, LANE_H = 46;
export const patColor = (pat) => CHAN_COLORS[(pat.id * 5 + 3) % 16];

export class Playlist {
  constructor(canvas, app) {
    this.cv = canvas;
    this.app = app;
    this.pxBar = 70;
    this.scrollX = 0;
    this.dirty = true;
    this.drag = null;
    this.sel = new Set();
    new ResizeObserver(() => { this.dirty = true; }).observe(canvas);
    canvas.addEventListener('mousedown', (e) => this.down(e));
    window.addEventListener('mousemove', (e) => this.move(e));
    window.addEventListener('mouseup', () => this.up());
    canvas.addEventListener('dblclick', (e) => { const c = this.hit(e); if (c) this.app.setView('pattern'); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) this.pxBar = clamp(this.pxBar * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 16, 400);
      else this.scrollX = Math.max(0, this.scrollX + (e.deltaX || e.deltaY));
      this.dirty = true;
    }, { passive: false });
  }

  get m() { return this.app.project.midi; }
  get bar() { const p = this.app.project; return p.frames_per_beat * p.beats_per_bar; }
  xOf(f) { return HEAD + (f / this.bar) * this.pxBar - this.scrollX; }
  fOf(x) { return ((x - HEAD + this.scrollX) / this.pxBar) * this.bar; }
  pat(id) { return this.m.patterns.find((p) => p.id === id); }

  pos(e) { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  laneAt(y) { return Math.max(0, Math.floor((y - RULER) / LANE_H)); }
  hit(e) {
    const { x, y } = this.pos(e);
    const lane = this.laneAt(y);
    const f = this.fOf(x);
    for (let i = this.m.clips.length - 1; i >= 0; i--) {
      const c = this.m.clips[i], p = this.pat(c.p);
      if (p && c.lane === lane && f >= c.start && f < c.start + p.length) return c;
    }
    return null;
  }
  snap(f, fine) {
    const s = fine ? this.app.project.frames_per_beat : this.bar;
    return Math.round(Math.round(f / s) * s);
  }
  cleanSel() { for (const c of [...this.sel]) if (!this.m.clips.includes(c)) this.sel.delete(c); }
  select(list) { this.sel = new Set(list); this.dirty = true; }

  down(e) {
    if (!this.app.project?.midi) return;
    this.cleanSel();
    const { x, y } = this.pos(e);
    if (y < RULER) { this.app.seekFrame(Math.max(0, this.fOf(x))); this.drag = { seek: true }; return; }
    if (x < HEAD) return;
    const c = this.hit(e);
    if (e.button === 2) {
      if (!c) return;
      const del = this.sel.has(c) ? [...this.sel] : [c];
      this.m.clips = this.m.clips.filter((k) => !del.includes(k));
      this.sel.clear();
      this.app.commit(del.length > 1 ? `${del.length} clips supprimés` : 'Clip supprimé');
      return;
    }
    if (e.button !== 0) return;
    if (c) {
      if (e.shiftKey) { if (this.sel.has(c)) this.sel.delete(c); else this.sel.add(c); this.dirty = true; return; }
      if (!this.sel.has(c)) this.select([c]);
      this.app.setPattern(c.p);
      this.app.buildVoices();
      let moving = [...this.sel];
      const ai = moving.indexOf(c);
      if (e.altKey) {
        moving = moving.map((k) => ({ ...k }));
        this.m.clips.push(...moving);
        this.select(moving);
      }
      const anchor = moving[ai] || moving[0];
      this.drag = { clips: moving, orig: moving.map((k) => ({ start: k.start, lane: k.lane })), anchor, f0: this.fOf(x), l0: this.laneAt(y), moved: !!e.altKey };
      return;
    }
    if (this.app.state.tool === 'select' || e.ctrlKey) {
      this.drag = { rect: true, x0: x, y0: y, x1: x, y1: y, base: e.shiftKey ? [...this.sel] : [] };
      if (!e.shiftKey) this.sel.clear();
      this.dirty = true;
      return;
    }
    const p = this.pat(this.m.cur) || this.m.patterns[0];
    if (!p) return;
    const nc = { p: p.id, start: Math.round(Math.max(0, Math.floor(this.fOf(x) / this.bar) * this.bar)), lane: this.laneAt(y) };
    this.m.clips.push(nc);
    this.select([nc]);
    this.drag = { clips: [nc], orig: [{ start: nc.start, lane: nc.lane }], anchor: nc, f0: this.fOf(x), l0: nc.lane, moved: true };
  }
  move(e) {
    if (!this.drag || !this.app.project?.midi) return;
    const { x, y } = this.pos(e);
    const d = this.drag;
    if (d.seek) { this.app.seekFrame(Math.max(0, this.fOf(x))); return; }
    if (d.rect) {
      d.x1 = x; d.y1 = y;
      const fa = this.fOf(Math.min(d.x0, x)), fb = this.fOf(Math.max(d.x0, x));
      const la = this.laneAt(Math.min(d.y0, y)), lb = this.laneAt(Math.max(d.y0, y));
      const inside = this.m.clips.filter((c) => {
        const p = this.pat(c.p);
        return p && c.lane >= la && c.lane <= lb && c.start < fb && c.start + p.length > fa;
      });
      this.select([...new Set([...d.base, ...inside])]);
      return;
    }
    const ia = d.clips.indexOf(d.anchor);
    const oa = d.orig[ia >= 0 ? ia : 0];
    let df = this.snap(oa.start + this.fOf(x) - d.f0, e.shiftKey) - oa.start;
    df = Math.max(df, -Math.min(...d.orig.map((o) => o.start)));
    let dl = this.laneAt(y) - d.l0;
    dl = Math.max(dl, -Math.min(...d.orig.map((o) => o.lane)));
    d.clips.forEach((c, i) => { c.start = d.orig[i].start + df; c.lane = d.orig[i].lane + dl; });
    if (df || dl) d.moved = true;
    this.dirty = true;
  }
  up() {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    this.dirty = true;
    if (d.clips && d.moved) this.app.commit('Playlist modifiée');
  }

  /** Raccourcis propres à la playlist ; renvoie true si la touche est traitée. */
  onKey(e, ctrl, k) {
    this.cleanSel();
    const sel = [...this.sel];
    const done = () => { e.preventDefault(); return true; };
    if (ctrl && k === 'a') { this.select(this.m.clips); return done(); }
    if (ctrl && (k === 'd' || k === 'b') && sel.length) {
      const start = Math.min(...sel.map((c) => c.start));
      const end = Math.max(...sel.map((c) => c.start + (this.pat(c.p)?.length || 0)));
      const copies = sel.map((c) => ({ ...c, start: Math.round(c.start + this.snapUp(end - start)) }));
      this.m.clips.push(...copies);
      this.select(copies);
      this.app.commit('Clips dupliqués');
      return done();
    }
    if (ctrl) return false;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
      this.m.clips = this.m.clips.filter((c) => !this.sel.has(c));
      this.sel.clear();
      this.app.commit(sel.length > 1 ? `${sel.length} clips supprimés` : 'Clip supprimé');
      return done();
    }
    if (e.key === 'Escape') { this.sel.clear(); this.dirty = true; return done(); }
    if (k === 'u' && sel.length) { this.makeUnique(sel); return done(); }
    if (sel.length && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      const step = e.shiftKey ? this.app.project.frames_per_beat : this.bar;
      const df = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dl = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (sel.some((c) => c.start + df < -0.5 || c.lane + dl < 0)) return done();
      sel.forEach((c) => { c.start = Math.round(c.start + df); c.lane += dl; });
      this.app.commit('Playlist modifiée');
      return done();
    }
    return false;
  }
  snapUp(f) { return Math.ceil(f / this.bar - 0.01) * this.bar; }

  /** Donne aux clips sélectionnés leur propre copie du pattern. */
  makeUnique(sel) {
    const byPat = new Map();
    for (const c of sel) {
      const src = this.pat(c.p);
      if (!src) continue;
      if (!byPat.has(src.id)) {
        const id = this.m.patterns.reduce((a, x) => Math.max(a, x.id), -1) + 1;
        const copy = JSON.parse(JSON.stringify(src));
        copy.id = id;
        copy.name = src.name + ' ' + t('(copie)');
        this.m.patterns.push(copy);
        byPat.set(src.id, id);
      }
      c.p = byPat.get(src.id);
    }
    this.app.setPattern(sel[0].p);
    this.app.commit('Pattern rendu unique');
    this.app.buildVoices();
  }

  ensureVisible(f) {
    const { w } = this.cv.getBoundingClientRect();
    const x = this.xOf(f);
    if (x > w - 40 || x < HEAD) { this.scrollX = Math.max(0, this.scrollX + x - HEAD - 40); this.dirty = true; }
  }

  render(frame) {
    this.dirty = false;
    if (this.app.project?.midi) this.cleanSel();
    const { ctx, w, h } = setupCanvas(this.cv);
    const p = this.app.project;
    if (!p?.midi) return;
    const bar = this.bar, bpb = p.beats_per_bar;
    ctx.fillStyle = '#0b0f1e';
    ctx.fillRect(0, 0, w, h);
    const lanes = Math.max(8, ...this.m.clips.map((c) => c.lane + 2));
    for (let l = 0; l < lanes; l++) {
      const y = RULER + l * LANE_H;
      ctx.fillStyle = l % 2 ? '#0e1326' : '#10162c';
      ctx.fillRect(HEAD, y, w - HEAD, LANE_H);
    }
    // grille
    const b0 = Math.floor(this.scrollX / this.pxBar), b1 = b0 + Math.ceil(w / this.pxBar) + 1;
    for (let b = b0; b <= b1; b++) {
      for (let k = 0; k < bpb; k++) {
        const x = Math.round(this.xOf((b + k / bpb) * bar)) + 0.5;
        if (x < HEAD) continue;
        ctx.fillStyle = k === 0 ? 'rgba(160,170,255,0.16)' : 'rgba(255,255,255,0.04)';
        ctx.fillRect(x, RULER, 1, h - RULER);
      }
    }
    // clips
    ctx.font = '600 11px Inter, Segoe UI, sans-serif';
    for (const c of this.m.clips) {
      const pat = this.pat(c.p);
      if (!pat) continue;
      const x = this.xOf(c.start), cw = (pat.length / bar) * this.pxBar, y = RULER + c.lane * LANE_H + 3;
      if (x + cw < HEAD || x > w) continue;
      const col = patColor(pat), cur = pat.id === this.m.cur, isSel = this.sel.has(c);
      ctx.save();
      ctx.beginPath(); ctx.rect(HEAD, RULER, w - HEAD, h - RULER); ctx.clip();
      ctx.fillStyle = col + (cur ? '55' : '33');
      roundRect(ctx, x + 1, y, cw - 2, LANE_H - 6, 5); ctx.fill();
      ctx.strokeStyle = isSel ? '#ffffff' : col + (cur ? 'ff' : '99');
      ctx.lineWidth = isSel ? 2 : 1; ctx.stroke();
      if (isSel) { ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill(); }
      // aperçu des notes
      let lo = 127, hi = 0;
      for (const k in pat.notes) for (const n of pat.notes[k]) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
      if (hi >= lo) {
        const r = Math.max(12, hi - lo + 1), top = y + 16, hh = LANE_H - 26;
        ctx.fillStyle = col;
        for (const k in pat.notes) for (const n of pat.notes[k]) {
          if (n.start >= pat.length) continue;
          const nx = x + (n.start / bar) * this.pxBar, ny = top + (1 - (n.pitch - lo + 0.5) / r) * hh;
          ctx.fillRect(nx, ny, Math.max(1, (Math.min(n.len, pat.length - n.start) / bar) * this.pxBar - 1), 1.5);
        }
      }
      ctx.fillStyle = '#e8ebff';
      ctx.fillText(pat.name, x + 6, y + 12);
      ctx.restore();
    }
    if (this.drag?.rect) {
      const d = this.drag;
      ctx.strokeStyle = '#8b7bff'; ctx.fillStyle = 'rgba(139,123,255,0.12)'; ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.strokeRect(Math.min(d.x0, d.x1) + 0.5, Math.min(d.y0, d.y1) + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.setLineDash([]);
    }
    // en-têtes de lignes
    ctx.fillStyle = '#0d1120';
    ctx.fillRect(0, RULER, HEAD, h);
    ctx.fillStyle = '#525a82';
    ctx.font = '600 10px Inter, Segoe UI, sans-serif';
    for (let l = 0; l < lanes; l++) ctx.fillText(String(l + 1), 12, RULER + l * LANE_H + LANE_H / 2 + 4);
    // règle
    ctx.fillStyle = '#0f1428';
    ctx.fillRect(0, 0, w, RULER);
    ctx.fillStyle = '#8b93b8';
    for (let b = b0; b <= b1; b++) {
      const x = this.xOf(b * bar);
      if (x >= HEAD - 1) ctx.fillText(String(b + 1), x + 4, 16);
    }
    const end = this.xOf(p.length);
    if (end > HEAD) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(end, RULER, w - end, h - RULER); }
    // tête de lecture
    const px = this.xOf(frame);
    if (px >= HEAD) { ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(px), 0, 1.5, h); }
    if (!this.m.clips.length) {
      ctx.fillStyle = '#6b7396';
      ctx.font = '13px Inter, Segoe UI, sans-serif';
      ctx.fillText(t('Cliquez dans la grille pour placer le pattern sélectionné.'), HEAD + 16, RULER + 28);
    }
  }
}
