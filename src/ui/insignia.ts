import type { Faction } from '../config';
/** Marcas nacionais como eram pintadas nos veículos em 1945 (sem símbolos proibidos). */
export const INSIGNIA: Record<Faction, string> = {
  solar: '<path fill="#ece6d4" d="M32 6l6.2 18.1 19.1.3-15.3 11.5 5.6 18.3L32 43.2 16.4 54.2 22 35.9 6.7 24.4l19.1-.3z"/>',
  ferro: '<path fill="#ece6d4" d="M22 5h20v17h17v20H42v17H22V42H5V22h17z"/><path fill="#17170f" d="M27 5h10v22h22v10H37v22H27V37H5V27h22z"/>',
  boreal: '<path fill="#b3281e" stroke="#ece6d4" stroke-width="2.4" stroke-linejoin="round" d="M32 6l6.2 18.1 19.1.3-15.3 11.5 5.6 18.3L32 43.2 16.4 54.2 22 35.9 6.7 24.4l19.1-.3z"/>',
  viboras: '<circle cx="32" cy="32" r="25" fill="#ece6d4"/><circle cx="32" cy="32" r="21" fill="#b3281e"/>',
  uk: '<circle cx="32" cy="32" r="26" fill="#e0b93c"/><circle cx="32" cy="32" r="22.5" fill="#2c3f6b"/><circle cx="32" cy="32" r="13.5" fill="#ece6d4"/><circle cx="32" cy="32" r="8.5" fill="#b3281e"/>',
  italia: '<circle cx="32" cy="32" r="26" fill="#ece6d4"/><path fill="#3f7a4a" d="M32 9a23 23 0 0 0 0 46A23 23 0 0 0 32 9z"/><circle cx="32" cy="32" r="15.5" fill="#ece6d4"/><circle cx="32" cy="32" r="8" fill="#b3281e"/>',
};
export const insignia = (f: Faction) => `<svg class="ins" viewBox="0 0 64 64" aria-hidden="true">${INSIGNIA[f]}</svg>`;
export const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10V7a5 5 0 0 1 10 0v3h2v11H5V10zm2.4 0h5.2V7a2.6 2.6 0 0 0-5.2 0z"/></svg>';
