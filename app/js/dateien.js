// Bilder, Videos und Dateien – Datenschicht: prüfen, Bilder verkleinern (dabei fliegen EXIF/GPS raus),
// hochladen, signierte Links, Herunterladen. Gleiche Ablage wie Sprachnachrichten: privater Bucket
// "chat-files", Pfad <meine-id>/<kanal-id>/<uuid>.<endung>. Gelesen wird nur über kurzlebige signierte Links.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as chat from './chat.js';
import { signierterLink, linkVergessen } from './sprache.js';

const BUCKET = 'chat-files';
const MB = 1024 * 1024;
export const GRENZE = { bild: 10 * MB, video: 25 * MB, datei: 10 * MB };
export const BILD_PIXEL = 1600;

// Erlaubte Typen: [Mime, Art, Endung]. Muss zur Liste des Buckets (Migrationen 0001 und 0014) passen.
const TYPEN = [
  ['image/jpeg', 'bild', 'jpg'], ['image/png', 'bild', 'png'], ['image/webp', 'bild', 'webp'], ['image/gif', 'bild', 'gif'],
  ['video/mp4', 'video', 'mp4'], ['video/webm', 'video', 'webm'], ['video/quicktime', 'video', 'mov'],
  ['application/pdf', 'datei', 'pdf'], ['text/plain', 'datei', 'txt'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'datei', 'docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'datei', 'xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'datei', 'pptx'],
];
const NACH_MIME = new Map(TYPEN.map(([m, a, e]) => [m, { art: a, endung: e }]));
const NACH_ENDUNG = new Map(TYPEN.map(([m, a, e]) => [e, m])); // Fallback, wenn der Browser keinen Typ meldet
NACH_ENDUNG.set('jpeg', 'image/jpeg');
NACH_ENDUNG.set('m4v', 'video/mp4');

/** Accept-Liste für das Datei-Feld. */
export const ACCEPT = [...NACH_MIME.keys(), ...NACH_ENDUNG.keys()].map((x) => (x.includes('/') ? x : `.${x}`)).join(',');

export const artVonMime = (mime) => NACH_MIME.get(String(mime ?? '').split(';')[0])?.art ?? null;
export const istVideo = (m) => m?.kind === 'file' && artVonMime(m.attachment_mime) === 'video';

export function groesseText(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MB).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
}

/** Dateiname ohne Pfad und Steuerzeichen, höchstens 120 Zeichen (die Datenbank erlaubt 200). */
export function sauberer(name) {
  const n = String(name ?? '').replace(/[\\/]+/g, '_').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim();
  if (!n) return 'datei';
  const punkt = n.lastIndexOf('.');
  if (n.length <= 120) return n;
  return punkt > 0 && n.length - punkt <= 10 ? n.slice(0, 120 - (n.length - punkt)) + n.slice(punkt) : n.slice(0, 120);
}

/** Typ und Größe prüfen. Rückgabe: { art, mime, endung } oder wirft einen Fehler mit verständlicher Meldung. */
export function pruefen(datei) {
  const ext = (datei.name?.split('.').pop() ?? '').toLowerCase();
  const mime = NACH_MIME.has(String(datei.type).split(';')[0]) ? String(datei.type).split(';')[0] : NACH_ENDUNG.get(ext);
  const info = mime && NACH_MIME.get(mime);
  if (!info) throw new Error('Diesen Dateityp kann ich nicht senden. Erlaubt sind Bilder, Videos, PDF, Text und Office-Dateien.');
  if (datei.size === 0) throw new Error('Diese Datei ist leer.');
  if (datei.size > GRENZE[info.art] && info.art !== 'bild') {
    throw new Error(`Die Datei ist zu groß (${groesseText(datei.size)}). ${info.art === 'video' ? 'Videos' : 'Dateien'} dürfen höchstens ${groesseText(GRENZE[info.art])} haben.`);
  }
  return { art: info.art, mime, endung: info.endung };
}

/**
 * Bild verkleinern (längste Seite höchstens 1600 px) und neu kodieren. Dadurch gehen EXIF-Daten, auch der
 * Aufnahmeort (GPS), garantiert verloren, und die Drehung aus der Kamera wird eingerechnet. GIFs bleiben unverändert.
 */
export async function bildVorbereiten(datei, info) {
  if (info.mime === 'image/gif') {
    if (datei.size > GRENZE.bild) throw new Error(`Das GIF ist zu groß (${groesseText(datei.size)}). Höchstens ${groesseText(GRENZE.bild)}.`);
    return { blob: datei, mime: info.mime, endung: 'gif', breite: null, hoehe: null };
  }
  let bild;
  try {
    bild = await createImageBitmap(datei, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Dieses Bild konnte nicht gelesen werden.');
  }
  try {
    const f = Math.min(1, BILD_PIXEL / Math.max(bild.width, bild.height));
    const breite = Math.max(1, Math.round(bild.width * f));
    const hoehe = Math.max(1, Math.round(bild.height * f));
    const leinwand = document.createElement('canvas');
    leinwand.width = breite;
    leinwand.height = hoehe;
    const g = leinwand.getContext('2d');
    if (!g) throw new Error('Dieses Bild konnte nicht verarbeitet werden.');
    g.drawImage(bild, 0, 0, breite, hoehe);
    let mime = 'image/webp';
    let blob = await new Promise((fertig) => leinwand.toBlob(fertig, mime, 0.85));
    if (!blob || blob.type !== 'image/webp') { // Safari kann (ältere Versionen) kein WebP schreiben
      mime = 'image/jpeg';
      blob = await new Promise((fertig) => leinwand.toBlob(fertig, mime, 0.85));
    }
    if (!blob) throw new Error('Dieses Bild konnte nicht verarbeitet werden.');
    if (blob.size > GRENZE.bild) throw new Error('Das Bild ist auch verkleinert noch zu groß.');
    return { blob, mime, endung: mime === 'image/webp' ? 'webp' : 'jpg', breite, hoehe };
  } finally {
    bild.close?.();
  }
}

/** Datei für den Versand vorbereiten: { art, blob, mime, endung, name, groesse }. */
export async function vorbereiten(datei) {
  const info = pruefen(datei);
  const grundname = sauberer(datei.name).replace(/\.[^.]*$/, '') || 'datei';
  if (info.art === 'bild') {
    const b = await bildVorbereiten(datei, info);
    return { art: 'bild', blob: b.blob, mime: b.mime, endung: b.endung, name: `${grundname}.${b.endung}`, groesse: b.blob.size };
  }
  return { art: info.art, blob: datei, mime: info.mime, endung: info.endung, name: sauberer(datei.name), groesse: datei.size };
}

const uploadFehler = (e) => {
  const code = Number(e?.statusCode ?? e?.status);
  if (code === 413) return 'Die Datei ist zu groß.';
  if (code === 401 || code === 403 || /row-level security|Unauthorized/i.test(e?.message ?? '')) return 'Das darfst du hier nicht (bist du stummgeschaltet?).';
  if (code === 400 || code === 415) return /mime/i.test(`${e?.error ?? ''} ${e?.message ?? ''}`) ? 'Dieser Dateityp ist hier nicht erlaubt.' : 'Hochladen hat nicht geklappt.';
  if (!code) return 'Keine Verbindung – versuche es gleich nochmal.';
  return 'Hochladen hat nicht geklappt.';
};

/**
 * Erst hochladen, dann die Nachricht einfügen. Schlägt das Einfügen fehl oder wird abgebrochen, wird die Datei wieder
 * gelöscht (keine Waisen im Speicher). `steuerung.abgebrochen = true` bricht ab (die laufende Übertragung wird dann verworfen).
 */
export async function hochladenUndSenden(kanalId, a, { text = '', antwortAuf = null, steuerung = {} } = {}) {
  const pfad = `${chat.state.meId}/${kanalId}/${crypto.randomUUID()}.${a.endung}`;
  const weg = () => sb.storage.from(BUCKET).remove([pfad]).then(() => {}, () => {});
  const { error } = await sb.storage.from(BUCKET).upload(pfad, a.blob, { contentType: a.mime, upsert: false });
  if (steuerung.abgebrochen) { if (!error) await weg(); throw Object.assign(new Error('Abgebrochen.'), { abgebrochen: true }); }
  if (error) throw new Error(uploadFehler(error));
  try {
    return await chat.sendeAnhang(kanalId, { art: a.art, pfad, mime: a.mime, name: a.name, groesse: a.groesse, text }, antwortAuf);
  } catch (e) {
    await weg();
    throw e;
  }
}

/** Signierter Link (gemerkt für die Sitzung). */
export async function link(pfad) {
  try { return await signierterLink(pfad); } catch { throw new Error('Die Datei konnte nicht geladen werden.'); }
}
export const linkErneuern = (pfad) => { linkVergessen(pfad); return link(pfad); };

/** Datei herunterladen: ein kurzlebiger Link mit Dateiname, der Browser lädt statt zu öffnen. */
export async function herunterladen(pfad, name) {
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(pfad, 120, { download: sauberer(name) });
  if (error || !data?.signedUrl) throw new Error('Die Datei konnte nicht geladen werden.');
  const a = document.createElement('a');
  a.href = data.signedUrl;
  a.rel = 'noopener';
  a.download = sauberer(name);
  document.body.append(a);
  a.click();
  a.remove();
}

/** Kurzer Text für Antwort-Leisten und Zitate. */
export function anhangText(m) {
  const t = m.attachment_name ? `: ${m.attachment_name}` : '';
  if (m.kind === 'image') return `Bild${t}`;
  if (istVideo(m)) return `Video${t}`;
  return `Datei${t}`;
}
