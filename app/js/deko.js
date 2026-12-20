// Avatar-Dekorationen (Migration 0039): ein Rahmen/Effekt um das Profilbild, wie bei Discord. Sie liegen im Shop (art = deko).
// Eingebaute Dekos (pfad = „deko:gold“) sind reines CSS (style.css, .deko--gold …); eigene sind ein Bild/GIF/WebM mit transparenter Mitte
// aus dem Bucket namensschilder (Admins laden sie hoch). Das Profilbild sitzt in der Mitte (rund 83 % der Fläche).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { schildUrl, schildVideo } from './namensschild.js';
import { el } from './util.js';

export const EINGEBAUT = /^deko:[a-z0-9-]{2,24}$/;

/** Dekorations-Knoten (dekorativ, aria-hidden) zu einem Pfad: eingebaut = CSS, sonst Bild/Video aus dem Bucket. */
export function dekoAusPfad(pfad) {
  if (!pfad) return null;
  if (EINGEBAUT.test(pfad)) return el('span', { class: `deko deko--${pfad.slice(5)}`, 'aria-hidden': 'true' });
  const url = schildUrl(pfad);
  const medium = /\.webm$/.test(pfad) ? schildVideo(url) : el('img', { class: 'nschild__bild', src: url, alt: '', decoding: 'async', loading: 'lazy', draggable: 'false' });
  return el('span', { class: 'deko deko--bild', 'aria-hidden': 'true' }, [medium]);
}

/** Was trägt diese Person? Der Pfad der Deko oder null (auch null, solange der Shop noch nicht geladen ist). */
export function dekoPfadVon(p) {
  const a = p?.avatar_deko_artikel && chat.shopArtikel(p.avatar_deko_artikel);
  return a && a.art === 'deko' ? a.pfad : null;
}

/** Deko eines Avatar-Knotens auf `pfad` stellen (null = keine). Sie sitzt direkt hinter dem Bild/Buchstaben, vor dem Statuspunkt. */
export function dekoEinsetzen(avatar, pfad) {
  avatar.querySelector(':scope > .deko')?.remove();
  avatar.dataset.deko = pfad ?? '';
  const d = dekoAusPfad(pfad);
  if (!d) return;
  const buchstabe = avatar.querySelector(':scope > .avatar__buchstabe, :scope > .ico');
  if (buchstabe) buchstabe.after(d); else avatar.append(d);
}
