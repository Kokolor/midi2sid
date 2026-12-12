// Accès aux fichiers, commun au site et à l'application desktop.
// - Desktop : dialogues natifs via le serveur local (/api/native/*), chemins mémorisés.
// - Navigateur Chrome / Edge : File System Access API (enregistrer dans le même fichier).
// - Autres navigateurs : téléchargement et sélecteur de fichier classiques.
import { download } from './util.js';

export const isDesktop = () => !!window.__M2S_TOKEN;
const hasFsApi = () => 'showSaveFilePicker' in window;
const hdr = () => ({ 'x-m2s-token': window.__M2S_TOKEN || '' });

const MIME = { m2s: 'application/json', json: 'application/json', sid: 'application/octet-stream', wav: 'audio/wav', mid: 'audio/midi' };
const DESC = { m2s: 'Projet MIDI2SID', sid: 'Fichier SID', wav: 'Audio WAV', mid: 'Fichier MIDI' };

/**
 * Enregistre `blob`. `target` = fichier déjà associé ({ path } ou { handle }) pour réécrire sans dialogue.
 * Renvoie { name, path?, handle? }, ou null si annulé / simple téléchargement.
 */
export async function saveFile(blob, name, ext, target = null) {
  if (isDesktop()) {
    const q = new URLSearchParams({ name, ext, path: target?.path || '' });
    const r = await fetch('/api/native/save?' + q, { method: 'POST', headers: hdr(), body: blob });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j.cancelled ? null : { name: j.name, path: j.path };
  }
  if (hasFsApi()) {
    let handle = target?.handle;
    if (!handle) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: DESC[ext] || ext, accept: { [MIME[ext] || 'application/octet-stream']: ['.' + ext] } }] });
      } catch (e) { if (e.name === 'AbortError') return null; throw e; }
    }
    const w = await handle.createWritable();
    await w.write(blob);
    await w.close();
    return { name: handle.name, handle };
  }
  download(blob, name);
  return null;
}

/**
 * Ouvre un fichier. Renvoie { name, bytes: ArrayBuffer, path?, handle? } ou null.
 * `path` : rouvrir directement un fichier connu (desktop).
 */
export async function openFile(exts, path = '') {
  if (isDesktop()) {
    const q = new URLSearchParams({ ext: exts.join(','), path });
    const r = await fetch('/api/native/open?' + q, { method: 'POST', headers: hdr() });
    if (r.status === 204) return null;
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const p = decodeURIComponent(r.headers.get('x-path') || '');
    return { name: p.split(/[\\/]/).pop(), path: p, bytes: await r.arrayBuffer() };
  }
  if ('showOpenFilePicker' in window) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: [{ description: 'MIDI2SID', accept: { 'application/octet-stream': exts.map((e) => '.' + e) } }] });
      const f = await handle.getFile();
      return { name: f.name, handle, bytes: await f.arrayBuffer() };
    } catch (e) { if (e.name === 'AbortError') return null; throw e; }
  }
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = exts.map((e) => '.' + e).join(',');
    i.onchange = async () => { const f = i.files[0]; resolve(f ? { name: f.name, bytes: await f.arrayBuffer() } : null); };
    i.click();
  });
}

// ------------------------------------------------ fichiers récents (desktop)
const RKEY = 'm2s-files';
export function recentFiles() { try { return JSON.parse(localStorage.getItem(RKEY)) || []; } catch { return []; } }
export function addRecentFile(path, name) {
  if (!path) return;
  const l = recentFiles().filter((r) => r.path !== path);
  l.unshift({ path, name, date: Date.now() });
  localStorage.setItem(RKEY, JSON.stringify(l.slice(0, 15)));
}
export function removeRecentFile(path) { localStorage.setItem(RKEY, JSON.stringify(recentFiles().filter((r) => r.path !== path))); }
