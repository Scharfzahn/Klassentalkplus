// Namensschilder (Migration 0026): animierte Hintergründe hinter dem Namen in der Mitgliederliste.
// Eigene Designs, reine CSS-Animationen; hier wird nur das Gerüst per DOM gebaut (strenge CSP: kein Inline-Stil im HTML,
// Positionen als CSS-Variablen über CSSOM). Die Aura-Schwellen entscheidet die Datenbank – die Werte hier sind nur zur Anzeige.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { el } from './util.js';

export const SCHILDER = [
  { key: 'usa', name: 'Sternenbanner', text: 'Wehende Streifen, funkelnde Sterne', schwelle: 10 },
  { key: 'stadt', name: 'Stadt bei Nacht', text: 'Skyline, Fenster gehen an und aus', schwelle: 25 },
  { key: 'schild', name: 'Dunkles Schild', text: 'Schwarz mit rotem, wanderndem Glühen', schwelle: 50 },
];
export const schildInfo = (key) => SCHILDER.find((s) => s.key === key) ?? null;

// kleine, feste Pseudo-Zufallsfolge: dieselben Sterne/Fenster bei jedem Neuzeichnen (kein Flackern)
function folge(start) {
  let x = start;
  return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
}

function usa() {
  const z = folge(7);
  const sterne = Array.from({ length: 9 }, (_, i) => el('span', {
    class: 'nschild__stern', style: { '--x': `${10 + (i % 3) * 28 + z() * 8}%`, '--y': `${10 + Math.floor(i / 3) * 28 + z() * 6}%`, '--d': `${(z() * 2.4).toFixed(2)}s` },
  }));
  return [el('span', { class: 'nschild__streifen' }), el('span', { class: 'nschild__feld' }, sterne)];
}

function stadt() {
  const z = folge(3);
  const haeuser = [];
  for (let i = 0; i < 9; i++) {
    const hoch = 35 + Math.round(z() * 55);
    const fenster = Array.from({ length: 6 }, () => el('span', {
      class: `nschild__fenster${z() > .55 ? ' nschild__fenster--an' : ''}`,
      style: { '--d': `${(z() * 6).toFixed(2)}s`, '--t': `${(4 + z() * 5).toFixed(2)}s` },
    }));
    haeuser.push(el('span', { class: 'nschild__haus', style: { '--h': `${hoch}%` } }, fenster));
  }
  return [el('span', { class: 'nschild__mond' }), el('span', { class: 'nschild__skyline' }, haeuser)];
}

function schild() {
  return [el('span', { class: 'nschild__glut' }), el('span', { class: 'nschild__kante' })];
}

const BAU = { usa, stadt, schild };

/** Hintergrund-Knoten für ein Schild (dekorativ, aria-hidden) oder null. */
export function schildHintergrund(key) {
  if (!BAU[key]) return null;
  return el('span', { class: `nschild nschild--${key}`, 'aria-hidden': 'true' }, BAU[key]());
}
