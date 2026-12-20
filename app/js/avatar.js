// Profilbilder: Anzeige (Bild oder Anfangsbuchstabe auf flacher Farbe) und Ändern (zuschneiden, verkleinern, hochladen).
// Die Bilder liegen im öffentlichen Bucket "avatars" (<meine-id>/<uuid>.<webp|jpg>), der Pfad steht in profiles.avatar_path.
// Jede Änderung bekommt einen neuen Dateinamen – alte Dateien werden danach gelöscht.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as chat from './chat.js';
import { dekoEinsetzen, dekoPfadVon } from './deko.js';
import { icon } from './icons.js';
import { el, farbeFuer, initiale } from './util.js';

const BUCKET = 'avatars';
export const BILD_PIXEL = 256;
const MAX_QUELLE = 15 * 1024 * 1024;

export const avatarUrl = (pfad) => (pfad ? sb.storage.from(BUCKET).getPublicUrl(pfad).data.publicUrl : null);

function bildEinsetzen(knoten, pfad) {
  knoten.querySelector(':scope > .avatar__bild')?.remove();
  knoten.dataset.pfad = pfad ?? '';
  if (!pfad) return;
  const bild = el('img', { class: 'avatar__bild', src: avatarUrl(pfad), alt: '', decoding: 'async', draggable: 'false' });
  bild.addEventListener('error', () => bild.remove()); // kaputter Link → Anfangsbuchstabe bleibt stehen
  knoten.prepend(bild);
}

/**
 * Rundes Profilbild der Person `id`. Fremde Elemente (Statuspunkt o. Ä.) kommen als `kinder` hinein.
 * Zeigt das Bild, sonst den Anfangsbuchstaben; `punkteAktualisieren`/`avatareAbgleichen` halten es aktuell.
 */
export function avatarKnoten(id, name, { klasse = '', bot = false, tag = 'div', kinder = [], eigen = {}, deko } = {}) {
  const p = id && !bot ? chat.person(id) : null;
  const n = el(tag, {
    class: `avatar${klasse ? ` ${klasse}` : ''}`, style: { '--farbe': farbeFuer(id ?? name) }, 'aria-hidden': 'true',
    ...(p ? { 'data-avatar-id': id } : {}), ...eigen,
  }, [bot ? icon('roboter') : el('span', { class: 'avatar__buchstabe', text: initiale(name) }), ...kinder]);
  if (p?.avatar_path) bildEinsetzen(n, p.avatar_path);
  // Deko (Migration 0039): `deko` erzwingt einen Pfad (Vorschau im Shop; '' = keine), sonst die der Person
  const dekoPfad = deko !== undefined ? deko || null : dekoPfadVon(p);
  if (dekoPfad) dekoEinsetzen(n, dekoPfad);
  if (deko !== undefined) n.removeAttribute('data-avatar-id'); // Vorschau bleibt, wie sie ist
  if (bot) { // Klasse8TBot: festes Bild aus der App; fehlt es, bleibt das Roboter-Symbol stehen
    const b = el('img', { class: 'avatar__bild', src: 'img/klasse8t-bot.jpg', alt: '', decoding: 'async', draggable: 'false' });
    b.addEventListener('error', () => b.remove());
    n.prepend(b);
  }
  return n;
}

/** Alle Bilder unter `wurzel` auf den aktuellen Stand bringen (Person hat ihr Bild gewechselt). */
export function avatareAbgleichen(wurzel = document) {
  wurzel.querySelectorAll('[data-avatar-id]').forEach((n) => {
    const pfad = chat.person(n.dataset.avatarId)?.avatar_path ?? '';
    if ((n.dataset.pfad ?? '') !== pfad) bildEinsetzen(n, pfad || null);
    const deko = dekoPfadVon(chat.person(n.dataset.avatarId)) ?? '';
    if ((n.dataset.deko ?? '') !== deko) dekoEinsetzen(n, deko || null);
  });
}
// Der Shop lädt oft erst nach den ersten Avataren (oder ändert sich): Dekos nachtragen
chat.beobachten((art) => { if (art === 'shop') avatareAbgleichen(); });

// ---------------------------------------------------------------- Bild vorbereiten und speichern
/** Datei → quadratisches Bild (mittig zugeschnitten, 256×256), als webp (sonst jpeg). Wirft verständliche Fehler. */
export async function bildVorbereiten(datei) {
  if (!datei || !/^image\//.test(datei.type)) throw new Error('Das ist kein Bild.');
  if (datei.size > MAX_QUELLE) throw new Error('Das Bild ist zu groß (höchstens 15 MB).');
  let bmp;
  try { bmp = await createImageBitmap(datei, { imageOrientation: 'from-image' }); } catch { throw new Error('Dieses Bild kann ich nicht lesen.'); }
  try {
    const seite = Math.min(bmp.width, bmp.height);
    const leinwand = document.createElement('canvas');
    leinwand.width = leinwand.height = BILD_PIXEL;
    const g = leinwand.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, (bmp.width - seite) / 2, (bmp.height - seite) / 2, seite, seite, 0, 0, BILD_PIXEL, BILD_PIXEL);
    for (const typ of ['image/webp', 'image/jpeg']) {
      const blob = await new Promise((fertig) => leinwand.toBlob(fertig, typ, 0.86));
      if (blob && blob.type === typ) return blob; // Safari kann kein webp schreiben → nimmt dann jpeg
    }
    throw new Error('Das Bild konnte nicht verkleinert werden.');
  } finally { bmp.close?.(); }
}

async function aufraeumen(behalten) {
  try {
    const speicher = sb.storage.from(BUCKET);
    const { data } = await speicher.list(chat.state.meId, { limit: 100 });
    const weg = (data ?? []).map((d) => `${chat.state.meId}/${d.name}`).filter((pfad) => pfad !== behalten);
    if (weg.length) await speicher.remove(weg);
  } catch { /* nicht schlimm: bleibt höchstens eine alte Datei liegen */ }
}

/** Fertig vorbereitetes Bild hochladen und als Profilbild setzen. */
export async function avatarSpeichern(blob) {
  const endung = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const pfad = `${chat.state.meId}/${crypto.randomUUID()}.${endung}`;
  const { error } = await sb.storage.from(BUCKET).upload(pfad, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error('Das Bild konnte nicht hochgeladen werden.');
  try {
    await chat.einstellungSetzen({ avatar_path: pfad });
  } catch (e) {
    await sb.storage.from(BUCKET).remove([pfad]).catch(() => {});
    throw e;
  }
  await aufraeumen(pfad);
}

export async function avatarEntfernen() {
  await chat.einstellungSetzen({ avatar_path: null });
  await aufraeumen(null);
}
