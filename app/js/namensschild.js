// Namensschilder: animierte Hintergründe hinter dem Namen (Mitgliederliste, eigene Leiste).
// Quellen: Schilder aus dem Shop (Migration 0030, Admins laden sie hoch) und ein eigenes Bild/Video ab 30 Aura (0028/0029/0047).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as chat from './chat.js';
import { el, reduziert } from './util.js';

export const EIGEN = { key: 'eigen', name: 'Eigenes Bild', text: 'Bild, GIF oder WebM-Video, bis 3 MB', schwelle: 30 };
export const schildUrl = (pfad) => sb.storage.from('namensschilder').getPublicUrl(pfad).data.publicUrl;

// Videos, die das Gerät nicht von selbst starten ließ (z. B. iPhone im Stromsparmodus): beim nächsten Antippen nochmal versuchen
const wartend = new Set();
const nochmal = () => { for (const v of wartend) if (v.isConnected) v.play().catch(() => {}); wartend.clear(); };
addEventListener('pointerdown', nochmal, { capture: true, passive: true });

// Nur Videos, die im Bild (oder knapp davor) sind, laufen. Ein Shop oder eine lange Liste mit vielen Schild-Videos ließ sonst alle
// gleichzeitig dekodieren und war zäh. Unsichtbare werden angehalten (und starten erst, wenn sie ins Bild kommen).
const aus = new WeakSet();
const beobachter = typeof IntersectionObserver === 'function' ? new IntersectionObserver((liste) => {
  for (const e of liste) {
    const v = e.target;
    if (e.isIntersecting) { aus.delete(v); if (!reduziert()) v.play().catch(() => wartend.add(v)); }
    else { aus.add(v); v.pause(); }
  }
}, { rootMargin: '200px' }) : null;

// Wächter: iOS pausiert Videos (Ansicht gewechselt, App im Hintergrund, Ende ohne Schleife) und startet sie nicht wieder.
// Darum regelmäßig alle sichtbaren Schild-Videos prüfen und stehengebliebene wieder anwerfen.
function anwerfen() {
  if (document.hidden || reduziert()) return;
  for (const v of document.querySelectorAll('video.nschild__bild')) {
    if (v.ended || (v.duration && v.currentTime >= v.duration - 0.05)) v.currentTime = 0;
    if (v.paused && v.readyState >= 2 && !aus.has(v)) v.play().catch(() => wartend.add(v));
  }
}
setInterval(anwerfen, 1200);
for (const art of ['visibilitychange', 'pageshow', 'hashchange', 'focus']) addEventListener(art, () => setTimeout(anwerfen, 50));
document.addEventListener('visibilitychange', () => setTimeout(anwerfen, 50));

/** Stummes Video in Schleife. iOS startet nur, wenn muted/playsinline schon VOR der Quelle gesetzt sind. */
export function schildVideo(src) {
  const v = document.createElement('video');
  v.className = 'nschild__bild';
  v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
  for (const a of ['muted', 'loop', 'playsinline', 'webkit-playsinline', 'disablepictureinpicture', 'disableremoteplayback']) v.setAttribute(a, '');
  v.setAttribute('preload', beobachter ? 'metadata' : 'auto');
  v.tabIndex = -1;
  const los = () => { if (!reduziert() && !aus.has(v)) v.play().catch(() => wartend.add(v)); };
  if (beobachter) { aus.add(v); beobachter.observe(v); } // startet, sobald es im Bild ist
  else if (!reduziert()) { v.autoplay = true; v.setAttribute('autoplay', ''); }
  v.addEventListener('ended', () => { v.currentTime = 0; los(); }); // Schleife auch dort, wo loop allein nicht greift
  v.addEventListener('loadeddata', los, { once: true });
  v.src = src;
  return v;
}

/** Hintergrund-Knoten zu einer Datei im Bucket (dekorativ, aria-hidden). */
export function schildAusPfad(pfad, klasse = 'eigen') {
  if (!pfad) return null;
  const url = schildUrl(pfad);
  const medium = /\.webm$/.test(pfad) ? schildVideo(url) : el('img', { class: 'nschild__bild', src: url, alt: '', decoding: 'async', loading: 'lazy', draggable: 'false' });
  return el('span', { class: `nschild nschild--${klasse}`, 'aria-hidden': 'true' }, [medium]);
}

/** Was trägt diese Person? { key, pfad } oder null. Shop-Schild vor eigenem Bild. */
export function schildVon(p) {
  const a = p?.namensschild_artikel && chat.shopArtikel(p.namensschild_artikel);
  if (a) return { key: `shop:${a.id}`, pfad: a.pfad, klasse: 'shop' };
  if (p?.namensschild === 'eigen' && p.namensschild_bild) return { key: `eigen:${p.namensschild_bild}`, pfad: p.namensschild_bild, klasse: 'eigen' };
  return null;
}
export function schildFuer(p) {
  const s = schildVon(p);
  return s ? schildAusPfad(s.pfad, s.klasse) : null;
}
