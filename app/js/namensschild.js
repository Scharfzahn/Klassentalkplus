// Namensschilder (Migration 0026): animierte Hintergründe hinter dem Namen in der Mitgliederliste.
// Eigene Designs als animierte SVG-Bilder (app/img/schilder, erzeugt mit tools/namensschilder.py). Die Aura-Schwellen entscheidet die Datenbank – die Werte hier sind nur zur Anzeige.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import { el, reduziert } from './util.js';

export const SCHILDER = [
  { key: 'usa', name: 'Sternenbanner', text: 'Wehende Streifen, funkelnde Sterne', schwelle: 10 },
  { key: 'stadt', name: 'Stadt bei Nacht', text: 'Skyline, Fenster gehen an und aus', schwelle: 25 },
  { key: 'schild', name: 'Dunkles Schild', text: 'Schwarz mit rotem, wanderndem Glühen', schwelle: 50 },
];
export const EIGEN = { key: 'eigen', name: 'Eigenes Bild', text: 'Bild, GIF oder WebM-Video, bis 3 MB', schwelle: 50 };
export const schildInfo = (key) => SCHILDER.find((s) => s.key === key) ?? (key === 'eigen' ? EIGEN : null);
const bildUrl = (pfad) => sb.storage.from('namensschilder').getPublicUrl(pfad).data.publicUrl;

/** Hintergrund-Knoten für ein Schild (dekorativ, aria-hidden) oder null. Das Bild ist ein animiertes SVG aus app/img/schilder
 *  (erzeugt mit tools/namensschilder.py); es hält bei prefers-reduced-motion selbst still. */
export function schildHintergrund(key, bild = null) {
  if (!schildInfo(key) || (key === 'eigen' && !bild)) return null;
  if (key === 'eigen' && /\.webm$/.test(bild)) {
    // WebM: stummes Video in Schleife; bei „Bewegung reduzieren“ nur das erste Bild
    const v = el('video', { class: 'nschild__bild', src: bildUrl(bild), muted: true, loop: true, playsinline: true, preload: 'metadata', disablepictureinpicture: true, tabindex: '-1' });
    v.muted = true;
    if (!reduziert()) { v.autoplay = true; v.play?.().catch(() => {}); }
    return el('span', { class: 'nschild nschild--eigen', 'aria-hidden': 'true' }, [v]);
  }
  return el('span', { class: `nschild nschild--${key}`, 'aria-hidden': 'true' }, [
    el('img', { class: 'nschild__bild', src: key === 'eigen' ? bildUrl(bild) : `img/schilder/${key}.svg`, alt: '', decoding: 'async', draggable: 'false' }),
  ]);
}
