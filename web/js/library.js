// Bibliothèque locale (projets récents) et export MIDI.
import { FRAME_RATE } from './util.js';
import { flatten } from './tracks.js';

const KEY = 'm2s-recent';
const MAX = 30;

export function listRecent() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

/** Enregistre (ou met à jour) le projet dans les récents. */
export function saveRecent(project) {
  if (!project) return;
  if (!project._id) project._id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const notes = project.voices.reduce((a, v) => a + v.notes.length, 0);
  const list = listRecent().filter((r) => r.id !== project._id);
  list.unshift({ id: project._id, title: project.title, date: Date.now(), notes, frames: project.length, project });
  while (list.length > MAX) list.pop();
  try { localStorage.setItem(KEY, JSON.stringify(list)); }
  catch { list.splice(4); localStorage.setItem(KEY, JSON.stringify(list)); }
}

export function updateRecent(id, fn) {
  const list = listRecent();
  const r = list.find((x) => x.id === id);
  if (!r) return;
  fn(r);
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function clearRecent() { localStorage.removeItem(KEY); }

export function removeRecent(id) {
  localStorage.setItem(KEY, JSON.stringify(listRecent().filter((r) => r.id !== id)));
}

// ------------------------------------------------------------ export .mid
const GM_DRUM = [[/kick|grosse/i, 36], [/snare|claire/i, 38], [/hat|charleston/i, 42], [/cymb/i, 49], [/tom/i, 45]];

function vlq(n) {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s) => [...new TextEncoder().encode(s)];

/** Projet -> fichier MIDI type 1 (une piste par voix SID, batterie sur le canal 10). */
export function projectToMidi(p) {
  if (p.midi) return tracksToMidi(p);
  const PPQ = 480;
  const tick = (f) => Math.round((f / p.frames_per_beat) * PPQ);
  const usPerBeat = Math.round((p.frames_per_beat / FRAME_RATE) * 1e6);
  const tracks = [];
  const name = (p.title || 'SID').slice(0, 60);
  tracks.push([0, 0xff, 0x03, ...vlq(text(name).length), ...text(name),
    0, 0xff, 0x51, 3, (usPerBeat >> 16) & 255, (usPerBeat >> 8) & 255, usPerBeat & 255,
    0, 0xff, 0x58, 4, p.beats_per_bar || 4, 2, 24, 8, 0, 0xff, 0x2f, 0]);
  p.voices.forEach((v, vi) => {
    const ev = [];
    for (const n of v.notes) {
      const ins = p.instruments[n.instr] || {};
      const drum = (ins.wave || []).some((w) => w.absolute);
      let ch = vi, pitches = (n.chord && n.chord.length ? n.chord : [0]).map((o) => n.pitch + o);
      if (drum) {
        ch = 9;
        const m = GM_DRUM.find(([re]) => re.test(ins.name || ''));
        pitches = [m ? m[1] : 38];
      }
      for (const k of pitches) {
        if (k < 0 || k > 127) continue;
        ev.push([tick(n.start), 0x90 | ch, k, 100]);
        ev.push([tick(n.start + n.len), 0x80 | ch, k, 0]);
      }
    }
    ev.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const tn = `Voix ${vi + 1}`;
    const data = [0, 0xff, 0x03, tn.length, ...text(tn), 0, 0xc0 | vi, [80, 38, 81][vi]];
    let last = 0;
    for (const [t, ...e] of ev) { data.push(...vlq(Math.max(0, t - last)), ...e); last = t; }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(data);
  });
  const bytes = [...text('MThd'), ...u32(6), 0, 1, 0, tracks.length, PPQ >> 8, PPQ & 255];
  for (const tr of tracks) bytes.push(...text('MTrk'), ...u32(tr.length), ...tr);
  return new Blob([new Uint8Array(bytes)], { type: 'audio/midi' });
}

/** Export des pistes MIDI telles quelles (programme, canal, vélocité). */
function tracksToMidi(p) {
  const PPQ = 480;
  const tick = (f) => Math.round((f / p.frames_per_beat) * PPQ);
  const usPerBeat = Math.round((p.frames_per_beat / FRAME_RATE) * 1e6);
  const name = (p.title || 'SID').slice(0, 60);
  const tracks = [[0, 0xff, 0x03, ...vlq(text(name).length), ...text(name),
    0, 0xff, 0x51, 3, (usPerBeat >> 16) & 255, (usPerBeat >> 8) & 255, usPerBeat & 255,
    0, 0xff, 0x58, 4, p.beats_per_bar || 4, 2, 24, 8, 0, 0xff, 0x2f, 0]];
  const flat = flatten(p);
  for (const tr of p.midi.tracks) {
    const ch = tr.is_drum ? 9 : tr.channel & 15;
    const ev = [];
    for (const n of flat[tr.id] || []) {
      ev.push([tick(n.start), 0x90 | ch, n.pitch, n.vel || 100]);
      ev.push([tick(n.start + n.len), 0x80 | ch, n.pitch, 0]);
    }
    ev.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const tn = text(tr.name || 'Piste');
    const data = [0, 0xff, 0x03, ...vlq(tn.length), ...tn];
    if (!tr.is_drum) data.push(0, 0xc0 | ch, tr.program & 127);
    let last = 0;
    for (const [t, ...e] of ev) { data.push(...vlq(Math.max(0, t - last)), ...e); last = t; }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(data);
  }
  const bytes = [...text('MThd'), ...u32(6), 0, 1, 0, tracks.length, PPQ >> 8, PPQ & 255];
  for (const tr of tracks) bytes.push(...text('MTrk'), ...u32(tr.length), ...tr);
  return new Blob([new Uint8Array(bytes)], { type: 'audio/midi' });
}
