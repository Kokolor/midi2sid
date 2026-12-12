// Paramètres de l'application (mémorisés dans le navigateur).
const KEY = 'm2s-settings';
const DEFAULTS = {
  chip: '6581', bpm: 120, beats: 4, bars: 16, author: '',
  snap: '0.25', follow: true, ghosts: true, autosave: true, volume: 0.8,
};

export const settings = { ...DEFAULTS, ...(() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })() };

export function saveSettings(patch = {}) {
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
}
