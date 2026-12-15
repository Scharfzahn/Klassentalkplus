// Aussehen: Modus (System / Hell / Dunkel) und Farb-Theme (Akzentfarbe). Nur lokal gespeichert.
// Die eigentlichen Farben stehen als Variablen in css/style.css ([data-farbe], [data-modus]).
// SPDX-License-Identifier: AGPL-3.0-or-later

export const MODI = [['system', 'System'], ['hell', 'Hell'], ['dunkel', 'Dunkel']];
/** [Schlüssel, Name, Farbe für die Vorschau-Kachel] – die Farben müssen zu style.css passen. */
export const FARBEN = [
  ['indigo', 'Indigo', '#5865f2'],
  ['blau', 'Blau', '#2563eb'],
  ['tuerkis', 'Türkis', '#0b8a9c'],
  ['gruen', 'Grün', '#198754'],
  ['orange', 'Orange', '#c2570c'],
  ['rot', 'Rot', '#d1292d'],
  ['pink', 'Pink', '#c2255c'],
  ['violett', 'Violett', '#7048e8'],
];

const lesen = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const schreiben = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
const wurzel = document.documentElement;
const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
const metaOriginal = metas.map((m) => [m.content, m.getAttribute('media')]);

export const modus = () => (['hell', 'dunkel'].includes(lesen('kf_modus')) ? lesen('kf_modus') : 'system');
export const farbe = () => (FARBEN.some(([k]) => k === lesen('kf_farbe')) ? lesen('kf_farbe') : 'indigo');

function leiste() {
  // Browser-Leiste passend zum gewählten Modus einfärben (bei „System“ wieder die Originalwerte)
  const m = modus();
  metas.forEach((meta, i) => {
    if (m === 'system') { meta.content = metaOriginal[i][0]; meta.setAttribute('media', metaOriginal[i][1]); return; }
    meta.content = m === 'hell' ? '#f2f3f5' : '#2b2d31';
    meta.removeAttribute('media');
  });
  // Mit nur einer Meta-Angabe ohne Bedingung gewinnt die letzte: beide setzen denselben Wert, also egal.
}

let weich = 0;
function weichWechseln() {
  // Kurz alle Farben überblenden, damit der Wechsel nicht springt (CSS: .theme-wechsel)
  wurzel.classList.add('theme-wechsel');
  clearTimeout(weich);
  weich = setTimeout(() => wurzel.classList.remove('theme-wechsel'), 450);
}

export function modusSetzen(m) {
  weichWechseln();
  if (m === 'hell' || m === 'dunkel') { schreiben('kf_modus', m); wurzel.dataset.modus = m; }
  else { try { localStorage.removeItem('kf_modus'); } catch { /* egal */ } delete wurzel.dataset.modus; }
  leiste();
}

export function farbeSetzen(f) {
  weichWechseln();
  schreiben('kf_farbe', f);
  if (f === 'indigo') delete wurzel.dataset.farbe; else wurzel.dataset.farbe = f;
}

/** Beim Start: Zustand aus dem Speicher auf die Seite übertragen (theme-start.js hat das meiste schon getan). */
export function themeAnwenden() {
  const m = modus(); const f = farbe();
  if (m === 'system') delete wurzel.dataset.modus; else wurzel.dataset.modus = m;
  if (f === 'indigo') delete wurzel.dataset.farbe; else wurzel.dataset.farbe = f;
  leiste();
}
