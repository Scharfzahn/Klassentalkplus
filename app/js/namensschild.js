// Namensschilder (Migration 0026, eigene Bilder/Videos 0028/0029): animierte Hintergründe hinter dem Namen.
// Die Standard-Schilder sind kurze WebM-Videos (app/img/schilder), stumm und in Schleife. Die Aura-Schwellen entscheidet die Datenbank – die Werte hier sind nur zur Anzeige.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import { el, reduziert } from './util.js';

export const SCHILDER = [
  { key: 'usa', name: 'Sternenbanner', text: 'Wehende Flagge', schwelle: 10 },
  { key: 'stadt', name: 'Unter dem Meer', text: 'Wasser, Fische und Blasen', schwelle: 25 },
  { key: 'schild', name: 'Dunkler Lord', text: 'Schwarz mit rotem Glühen', schwelle: 50 },
];
export const EIGEN = { key: 'eigen', name: 'Eigenes Bild', text: 'Bild, GIF oder WebM-Video, bis 3 MB', schwelle: 50 };
export const schildInfo = (key) => SCHILDER.find((s) => s.key === key) ?? (key === 'eigen' ? EIGEN : null);
const bildUrl = (pfad) => sb.storage.from('namensschilder').getPublicUrl(pfad).data.publicUrl;

// Videos, die das Gerät nicht von selbst starten ließ (z. B. iPhone im Stromsparmodus): beim nächsten Antippen nochmal versuchen
const wartend = new Set();
const nochmal = () => { for (const v of wartend) if (v.isConnected) v.play().catch(() => {}); wartend.clear(); };
addEventListener('pointerdown', nochmal, { capture: true, passive: true });

/** Stummes Video in Schleife. iOS startet nur, wenn muted/playsinline schon VOR der Quelle gesetzt sind. */
function schildVideo(src) {
  const v = document.createElement('video');
  v.className = 'nschild__bild';
  v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
  for (const a of ['muted', 'loop', 'playsinline', 'webkit-playsinline', 'disablepictureinpicture', 'disableremoteplayback']) v.setAttribute(a, '');
  v.setAttribute('preload', 'auto');
  v.tabIndex = -1;
  const los = () => { if (!reduziert()) v.play().catch(() => wartend.add(v)); };
  if (!reduziert()) { v.autoplay = true; v.setAttribute('autoplay', ''); }
  // Schleife auch dort, wo loop allein nicht greift
  v.addEventListener('ended', () => { v.currentTime = 0; los(); });
  v.addEventListener('loadeddata', los, { once: true });
  v.src = src;
  return v;
}

/** Hintergrund-Knoten für ein Schild (dekorativ, aria-hidden) oder null. */
export function schildHintergrund(key, bild = null) {
  if (!schildInfo(key) || (key === 'eigen' && !bild)) return null;
  const url = key === 'eigen' ? bildUrl(bild) : `img/schilder/${key}.webm`;
  const medium = key !== 'eigen' || /\.webm$/.test(bild) ? schildVideo(url)
    : el('img', { class: 'nschild__bild', src: url, alt: '', decoding: 'async', draggable: 'false' });
  return el('span', { class: `nschild nschild--${key}`, 'aria-hidden': 'true' }, [medium]);
}
