// Sticker: Anzeige in Nachrichten, Auswahl-Blatt (antippen = senden) und für Admins Hinzufügen/Löschen.
// Die Bilder liegen im öffentlichen Bucket "stickers" (png/webp/gif, höchstens 512 KB). Hochladen darf nur ein Admin (Datenbank prüft).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { bestaetigen, blatt } from './ui.js';
import { el, haptik, leeren, toast } from './util.js';

const MAX_SEITE = 256; // längste Seite eines hochgeladenen Stickers in Pixeln
const MAX_QUELLE = 15 * 1024 * 1024;

/** Datei → hochladbarer Sticker { blob, endung }. GIFs bleiben unverändert (sonst ginge die Animation verloren). */
export async function stickerVorbereiten(datei) {
  if (!datei || !/^image\//.test(datei.type)) throw new Error('Das ist kein Bild.');
  if (datei.size > MAX_QUELLE) throw new Error('Das Bild ist zu groß (höchstens 15 MB).');
  if (datei.type === 'image/gif') {
    if (datei.size > chat.STICKER_MAX_BYTES) throw new Error('Das GIF ist zu groß (höchstens 512 KB).');
    return { blob: datei, endung: 'gif' };
  }
  let bmp;
  try { bmp = await createImageBitmap(datei, { imageOrientation: 'from-image' }); } catch { throw new Error('Dieses Bild kann ich nicht lesen.'); }
  try {
    const f = Math.min(1, MAX_SEITE / Math.max(bmp.width, bmp.height));
    const leinwand = document.createElement('canvas');
    leinwand.width = Math.max(1, Math.round(bmp.width * f));
    leinwand.height = Math.max(1, Math.round(bmp.height * f));
    const g = leinwand.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, leinwand.width, leinwand.height);
    for (const [typ, endung] of [['image/webp', 'webp'], ['image/png', 'png']]) { // Safari schreibt kein webp → png
      const blob = await new Promise((fertig) => leinwand.toBlob(fertig, typ, 0.9));
      if (blob && blob.type === typ) {
        if (blob.size > chat.STICKER_MAX_BYTES) throw new Error('Das Bild ist auch verkleinert zu groß (höchstens 512 KB).');
        return { blob, endung };
      }
    }
    throw new Error('Das Bild konnte nicht verkleinert werden.');
  } finally { bmp.close?.(); }
}

/** Sticker in einer Nachricht. Ist er inzwischen gelöscht worden, steht ein Platzhalter da. */
export function stickerKnoten(msg) {
  const s = msg.sticker_id ? chat.stickerNachId(msg.sticker_id) : null;
  if (!s) return el('div', { class: 'blase__text blase__text--geloescht', text: 'Dieser Sticker ist nicht mehr verfügbar.' });
  const bild = el('img', { class: 'sticker', src: chat.stickerUrl(s.path), alt: `Sticker: ${s.name}`, width: 144, height: 144, loading: 'lazy', decoding: 'async', draggable: 'false' });
  bild.addEventListener('error', () => bild.replaceWith(el('div', { class: 'blase__text blase__text--geloescht', text: 'Sticker konnte nicht geladen werden.' })));
  return el('div', { class: 'blase__sticker' }, [bild]);
}

/** Kurzer Text für Zitate und Vorschauen. */
export const stickerText = (msg) => `Sticker${chat.stickerNachId(msg.sticker_id)?.name ? `: ${chat.stickerNachId(msg.sticker_id).name}` : ''}`;

/**
 * Auswahl-Blatt. `beiWahl(sticker)` wird beim Antippen gerufen (das Blatt schließt vorher).
 * Admins sehen zusätzlich „Hinzufügen“ und „Verwalten“ (Antippen löscht nach Rückfrage).
 */
export function stickerBlatt({ beiWahl }) {
  const admin = chat.istAdmin();
  const raster = el('div', { class: 'sticker-raster', role: 'list', 'aria-label': 'Sticker' });
  const leer = el('p', { class: 'verw-hilfe', hidden: true });
  const wurzel = el('div', { class: 'sticker-blatt' });
  const meldung = el('p', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
  let verwalten = false;
  let neu = null; // { blob, endung, url } – Vorschau vor dem Speichern
  let laeuft = false;
  let zu = () => {};

  const verwaltenKnopf = !admin ? null : el('button', { class: 'btn', type: 'button', onclick: () => { verwalten = !verwalten; haptik('tipp'); zeichne(); } });
  const eingabe = !admin ? null : el('input', { class: 'nur-vorlesen', type: 'file', accept: 'image/png,image/webp,image/gif,image/jpeg', tabindex: '-1', 'aria-hidden': 'true' });
  const vorschauVerwerfen = () => { if (neu) URL.revokeObjectURL(neu.url); neu = null; };

  function zeichne() {
    leeren(raster);
    leeren(wurzel);
    const liste = chat.state.sticker;
    for (const s of liste) {
      raster.append(el('div', { role: 'listitem' }, [el('button', {
        class: `sticker-wahl${verwalten ? ' sticker-wahl--weg' : ''}`, type: 'button',
        'aria-label': verwalten ? `${s.name} löschen` : `${s.name} senden`,
        onclick: () => (verwalten ? loeschen(s) : (haptik('tipp'), zu(), beiWahl(s))),
      }, [
        el('img', { src: chat.stickerUrl(s.path), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }),
        verwalten && el('span', { class: 'sticker-wahl__x', 'aria-hidden': 'true' }, [icon('loeschen')]),
      ])]));
    }
    leer.hidden = liste.length > 0;
    leer.textContent = admin ? 'Noch keine Sticker. Füge den ersten hinzu.' : 'Noch keine Sticker. Admins können welche hinzufügen.';
    if (verwaltenKnopf) {
      leeren(verwaltenKnopf).append(verwalten ? 'Fertig' : 'Verwalten');
      verwaltenKnopf.hidden = !liste.length || !!neu;
    }
    wurzel.append(leer, raster);
    if (neu) wurzel.append(neuFormular());
    else if (admin) wurzel.append(el('button', { class: 'btn btn--voll', type: 'button', onclick: () => { meldungSetzen(''); eingabe.click(); } }, [icon('plus'), 'Sticker hinzufügen']));
  }

  const meldungSetzen = (t) => { meldung.textContent = t ?? ''; meldung.hidden = !t; };

  function neuFormular() {
    const name = el('input', { class: 'feld', maxlength: 30, placeholder: 'Name (z. B. Daumen hoch)', autocomplete: 'off', 'aria-label': 'Name des Stickers' });
    const ok = el('button', { class: 'btn btn--primaer', type: 'button', disabled: true, text: 'Hinzufügen', onclick: speichern });
    name.addEventListener('input', () => { ok.disabled = laeuft || !name.value.trim(); });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!ok.disabled) speichern(); } });
    async function speichern() {
      if (laeuft || !neu) return;
      laeuft = true; ok.disabled = true; ok.textContent = 'Speichere …';
      try {
        await chat.stickerHinzufuegen({ name: name.value.trim(), blob: neu.blob, endung: neu.endung });
        vorschauVerwerfen();
        haptik('erfolg');
        toast('Sticker hinzugefügt.', 'ok');
        meldungSetzen('');
      } catch (e) { haptik('fehler'); meldungSetzen(e.message); }
      laeuft = false;
      zeichne();
    }
    queueMicrotask(() => name.focus());
    return el('div', { class: 'sticker-neu' }, [
      el('div', { class: 'sticker-neu__bild' }, [el('img', { src: neu.url, alt: 'Vorschau des neuen Stickers' })]),
      name,
      el('div', { class: 'profil__aktionen' }, [ok, el('button', { class: 'btn', type: 'button', text: 'Verwerfen', onclick: () => { vorschauVerwerfen(); zeichne(); } })]),
    ]);
  }

  function loeschen(s) {
    bestaetigen('Sticker löschen?', `„${s.name}“ wird für alle gelöscht. Frühere Nachrichten zeigen dann „nicht mehr verfügbar“.`, 'Löschen', async () => {
      try { await chat.stickerLoeschen(s); haptik('erfolg'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
    });
  }

  eingabe?.addEventListener('change', async () => {
    const datei = eingabe.files?.[0];
    eingabe.value = '';
    if (!datei) return;
    try {
      const v = await stickerVorbereiten(datei);
      vorschauVerwerfen();
      neu = { ...v, url: URL.createObjectURL(v.blob) };
      meldungSetzen('');
    } catch (e) { haptik('fehler'); meldungSetzen(e.message); }
    zeichne();
  });

  const abo = chat.beobachten((art) => { if (art === 'sticker' && wurzel.isConnected && !neu) zeichne(); });
  zeichne();
  zu = blatt([
    el('h2', { text: 'Sticker' }),
    verwaltenKnopf,
    meldung,
    wurzel,
    eingabe,
  ].filter(Boolean), { klasse: 'blatt--hoch blatt--sticker', beiSchliessen: () => { abo(); vorschauVerwerfen(); } });
  return zu;
}
