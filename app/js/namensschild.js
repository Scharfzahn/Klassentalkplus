// Namensschilder (Migration 0026): animierte Hintergründe hinter dem Namen in der Mitgliederliste.
// Eigene Designs als animierte SVG-Bilder (app/img/schilder, erzeugt mit tools/namensschilder.py). Die Aura-Schwellen entscheidet die Datenbank – die Werte hier sind nur zur Anzeige.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { el } from './util.js';

export const SCHILDER = [
  { key: 'usa', name: 'Sternenbanner', text: 'Wehende Streifen, funkelnde Sterne', schwelle: 10 },
  { key: 'stadt', name: 'Stadt bei Nacht', text: 'Skyline, Fenster gehen an und aus', schwelle: 25 },
  { key: 'schild', name: 'Dunkles Schild', text: 'Schwarz mit rotem, wanderndem Glühen', schwelle: 50 },
];
export const schildInfo = (key) => SCHILDER.find((s) => s.key === key) ?? null;

/** Hintergrund-Knoten für ein Schild (dekorativ, aria-hidden) oder null. Das Bild ist ein animiertes SVG aus app/img/schilder
 *  (erzeugt mit tools/namensschilder.py); es hält bei prefers-reduced-motion selbst still. */
export function schildHintergrund(key) {
  if (!schildInfo(key)) return null;
  return el('span', { class: `nschild nschild--${key}`, 'aria-hidden': 'true' }, [
    el('img', { class: 'nschild__bild', src: `img/schilder/${key}.svg`, alt: '', decoding: 'async', draggable: 'false' }),
  ]);
}
