// Communication avec le serveur Rust et lecture audio (Web Audio).

import { FRAME_RATE } from './util.js';

async function check(res) {
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error || msg; } catch { /* */ }
    throw new Error(msg);
  }
  return res;
}

export const api = {
  async json(url, body) {
    const r = await check(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    return r.json();
  },
  async jsonToBinary(url, body) {
    const r = await check(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    return r.arrayBuffer();
  },
  async jsonToBlob(url, body) {
    const r = await check(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    return r.blob();
  },
  async bytes(url, data, as = 'json') {
    const r = await check(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: data }));
    return as === 'json' ? r.json() : r.arrayBuffer();
  },
  async get(url) { return (await check(await fetch(url))).json(); },
};

/** Décode la réponse binaire du serveur ("M2S1"). */
export function parseRender(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'M2S1') throw new Error('Réponse de rendu invalide');
  const frames = dv.getUint32(4, true), count = dv.getUint32(8, true), rate = dv.getUint32(12, true);
  const dump = new Uint8Array(buf, 16, frames * 28);
  const pcmOff = 16 + frames * 28;
  const pcm = new Int16Array(buf.slice(pcmOff, pcmOff + count * 2));
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) samples[i] = pcm[i] / 32768;
  return { frames, rate, dump, samples };
}

export class Engine {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.dump = null;
    this.frames = 0;
    this.src = null;
    this.playing = false;
    this.offset = 0; // position (s) quand on ne joue pas / au départ
    this.t0 = 0;
    this.loop = null; // {start, end} en secondes
    this.volume = 0.8;
    this.onEnded = null;
    this.preview = null;
  }

  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.volume;
      this.gain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setVolume(v) { this.volume = v; if (this.gain) this.gain.gain.value = v; }

  get duration() { return this.buffer ? this.buffer.duration : 0; }

  load(result) {
    const ctx = this.ensure();
    const b = ctx.createBuffer(1, Math.max(1, result.samples.length), result.rate);
    b.copyToChannel(result.samples, 0);
    const wasPlaying = this.playing;
    const pos = this.position();
    if (wasPlaying) this._stopSrc();
    this.buffer = b;
    this.dump = result.dump;
    this.frames = result.frames;
    if (wasPlaying) this.play(Math.min(pos, b.duration - 0.01));
    else this.offset = Math.min(this.offset, b.duration);
  }

  position() {
    if (!this.playing) return this.offset;
    let p = this.offset + (this.ctx.currentTime - this.t0);
    if (this.loop && this.src && this.src.loop) {
      const { start, end } = this.loop;
      if (p >= end) p = start + ((p - start) % (end - start));
    }
    return p;
  }

  frame() { return Math.floor(this.position() * FRAME_RATE); }

  /** Registres SID de la trame courante (25 octets + 3 enveloppes). */
  regsAt(frame) {
    if (!this.dump || frame < 0 || frame >= this.frames) return null;
    return this.dump.subarray(frame * 28, frame * 28 + 28);
  }

  play(from = this.offset) {
    if (!this.buffer) return;
    this.ensure();
    this._stopSrc();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.gain);
    if (this.loop && this.loop.end > this.loop.start + 0.05) {
      src.loop = true;
      src.loopStart = this.loop.start;
      src.loopEnd = Math.min(this.loop.end, this.buffer.duration);
      if (from < this.loop.start || from >= this.loop.end) from = this.loop.start;
    }
    from = Math.max(0, Math.min(from, this.buffer.duration - 0.001));
    src.start(0, from);
    src.onended = () => {
      if (this.src !== src) return;
      this.playing = false;
      this.offset = 0;
      this.src = null;
      this.onEnded && this.onEnded();
    };
    this.src = src;
    this.offset = from;
    this.t0 = this.ctx.currentTime;
    this.playing = true;
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position();
    this._stopSrc();
    this.playing = false;
  }

  stop() { this._stopSrc(); this.playing = false; this.offset = 0; }

  seek(sec) {
    sec = Math.max(0, Math.min(sec, this.duration || 0));
    if (this.playing) this.play(sec); else this.offset = sec;
  }

  setLoop(loop) {
    this.loop = loop;
    if (this.playing) this.play(this.position());
  }

  _stopSrc() {
    if (this.src) {
      const s = this.src;
      this.src = null;
      try { s.onended = null; s.stop(); } catch { /* */ }
      s.disconnect();
    }
  }

  /** Lecture ponctuelle (aperçu d'une note), indépendante du transport. */
  playOneShot(result) {
    const ctx = this.ensure();
    if (this.preview) { try { this.preview.stop(); } catch { /* */ } }
    const b = ctx.createBuffer(1, Math.max(1, result.samples.length), result.rate);
    b.copyToChannel(result.samples, 0);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(this.gain);
    s.start();
    this.preview = s;
  }
}
