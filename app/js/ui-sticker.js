// Sticker: Anzeige in Nachrichten, Auswahl-Blatt mit MEINER Sammlung (antippen = senden), Sticker-Pause und Hinzufügen
// (einzelne Bilder oder ganze Pakete aus WhatsApp: .webp-Dateien und .wastickers).
// Die Bilder liegen im öffentlichen Bucket "stickers" (png/webp/gif, höchstens 512 KB) im Ordner der Person.
// Jede Person hat ihre eigene Sammlung; wer einen Sticker im Chat sieht, kann ihn als Kopie übernehmen (siehe ui-chat.js).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { bestaetigen, blatt } from './ui.js';
import { el, haptik, leeren, toast } from './util.js';
import { zipLesen } from './zip.js';

const MAX_SEITE = 256; // längste Seite eines verkleinerten Stickers in Pixeln
const MAX_QUELLE = 15 * 1024 * 1024;

// ---------------------------------------------------------------- Bilder vorbereiten
/**
 * Bild → hochladbarer Sticker { blob, endung }.
 * WebP (so liefert WhatsApp seine Sticker) und GIF bleiben unverändert, solange sie ≤ 512 KB sind – dann geht die Animation nicht verloren.
 * Alles andere (PNG, JPEG, zu große stehende Bilder) wird auf höchstens 256 px verkleinert.
 */
export async function stickerVorbereiten(datei) {
  if (!datei || !/^image\//.test(datei.type)) throw new Error('Das ist kein Bild.');
  if (datei.size > MAX_QUELLE) throw new Error('Das Bild ist zu groß (höchstens 15 MB).');
  if ((datei.type === 'image/webp' || datei.type === 'image/gif') && datei.size <= chat.STICKER_MAX_BYTES) return { blob: datei, endung: datei.type === 'image/gif' ? 'gif' : 'webp' };
  if (datei.type === 'image/gif') throw new Error('Das GIF ist zu groß (höchstens 512 KB).');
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
    for (const [typ, e] of [['image/webp', 'webp'], ['image/png', 'png']]) { // Safari schreibt kein webp → png
      const blob = await new Promise((fertig) => leinwand.toBlob(fertig, typ, 0.9));
      if (blob && blob.type === typ) {
        if (blob.size > chat.STICKER_MAX_BYTES) throw new Error('Das Bild ist auch verkleinert zu groß (höchstens 512 KB).');
        return { blob, endung: e };
      }
    }
    throw new Error('Das Bild konnte nicht verkleinert werden.');
  } finally { bmp.close?.(); }
}

/** Sinnvoller Name aus dem Dateinamen („thumbs_up-2.webp“ → „thumbs up 2“); sonst „Sticker“. */
export function stickerNameAusDatei(dateiname) {
  const n = String(dateiname ?? '').split('/').pop().replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
  return /^[\d\s]*$/.test(n) || /^(sticker|image|img|bild|photo)\s*[\d\s]*$/i.test(n) ? 'Sticker' : n;
}

/**
 * Ausgewählte Dateien (Bilder und/oder .wastickers/.zip) → Liste { name, datei } mit echten Bild-Dateien.
 * Pakete werden entpackt, Titelbilder („tray“) und Fremdes übersprungen.
 */
export async function dateienEinlesen(dateien) {
  const ergebnis = [];
  const uebersprungen = [];
  for (const d of dateien) {
    if (/\.(wastickers|zip)$/i.test(d.name) || d.type === 'application/zip') {
      const eintraege = await zipLesen(await d.arrayBuffer());
      for (const e of eintraege) {
        const typ = { webp: 'image/webp', png: 'image/png', gif: 'image/gif' }[e.name.split('.').pop().toLowerCase()];
        if (!typ || /(^|\/)(tray|__macosx|\.)/i.test(e.name)) { if (typ && !/tray/i.test(e.name)) uebersprungen.push(e.name); continue; }
        ergebnis.push({ name: stickerNameAusDatei(e.name), datei: new File([e.daten], e.name.split('/').pop(), { type: typ }) });
      }
    } else if (/^image\//.test(d.type)) {
      ergebnis.push({ name: stickerNameAusDatei(d.name), datei: d });
    } else {
      uebersprungen.push(d.name);
    }
  }
  return { ergebnis, uebersprungen };
}

// ---------------------------------------------------------------- Anzeige in Nachrichten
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

// ---------------------------------------------------------------- Auswahl-Blatt
/**
 * Auswahl-Blatt. `beiWahl(sticker)` wird beim Antippen gerufen (das Blatt schließt vorher).
 * Zeigt nur meine eigenen Sticker. „Hinzufügen“, solange die Admins es erlauben; „Verwalten“: Antippen löscht nach Rückfrage.
 */
export function stickerBlatt({ beiWahl }) {
  const raster = el('div', { class: 'sticker-raster', role: 'list', 'aria-label': 'Sticker' });
  const leer = el('p', { class: 'verw-hilfe', hidden: true });
  const wurzel = el('div', { class: 'sticker-blatt' });
  const meldung = el('p', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
  const pauseZeile = el('p', { class: 'sticker-pause', role: 'status', hidden: true });
  const verwaltenKnopf = el('button', { class: 'btn', type: 'button', onclick: () => { verwalten = !verwalten; haptik('tipp'); zeichne(); } });
  const eingabe = el('input', { class: 'nur-vorlesen', type: 'file', multiple: true, accept: 'image/png,image/webp,image/gif,image/jpeg,.webp,.wastickers,.zip', tabindex: '-1', 'aria-hidden': 'true' });
  let verwalten = false;
  let neu = null; // Stapel vor dem Speichern: [{ blob, endung, url, name, datei }]
  let laeuft = false;
  let fortschritt = '';
  let timer = null;
  let zu = () => {};

  const meldungSetzen = (t) => { meldung.textContent = t ?? ''; meldung.hidden = !t; };
  const vorschauVerwerfen = () => { neu?.forEach((n) => URL.revokeObjectURL(n.url)); neu = null; };
  const loeschbar = (s) => chat.darfStickerLoeschen(s);

  function pauseZeichnen() {
    const rest = chat.stickerPauseRest();
    pauseZeile.hidden = rest <= 0;
    if (rest > 0) pauseZeile.textContent = `Sticker-Pause: noch ${rest} ${rest === 1 ? 'Sekunde' : 'Sekunden'}.`;
    raster.classList.toggle('sticker-raster--pause', rest > 0 && !verwalten);
    if (rest <= 0 && timer) { clearInterval(timer); timer = null; }
  }

  function zeichne() {
    leeren(raster);
    leeren(wurzel);
    const liste = chat.meineSticker();
    for (const s of liste) {
      const weg = verwalten && loeschbar(s);
      raster.append(el('div', { role: 'listitem' }, [el('button', {
        class: `sticker-wahl${weg ? ' sticker-wahl--weg' : ''}`, type: 'button', disabled: verwalten && !weg,
        'aria-label': verwalten ? `${s.name} löschen` : `${s.name} senden`,
        onclick: () => {
          if (verwalten) return loeschen(s);
          const rest = chat.stickerPauseRest();
          if (rest > 0) { haptik('fehler'); toast(`Sticker-Pause: noch ${rest} ${rest === 1 ? 'Sekunde' : 'Sekunden'}.`, 'fehler'); return; }
          haptik('tipp'); zu(); beiWahl(s);
        },
      }, [
        el('img', { src: chat.stickerUrl(s.path), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }),
        weg && el('span', { class: 'sticker-wahl__x', 'aria-hidden': 'true' }, [icon('loeschen')]),
      ])]));
    }
    const darfNeu = chat.darfStickerHinzufuegen();
    leer.hidden = liste.length > 0;
    leer.textContent = darfNeu
      ? 'Du hast noch keine Sticker. Füge den ersten hinzu – oder importiere deine aus WhatsApp. Du kannst auch Sticker aus dem Chat übernehmen: antippen → „Zu meinen Stickern“.'
      : 'Du hast noch keine Sticker. Hinzufügen ist gerade nur für Admins erlaubt – übernehmen kannst du Sticker aus dem Chat aber auch nicht. Frag die Admins.';
    leeren(verwaltenKnopf).append(verwalten ? 'Fertig' : 'Verwalten');
    verwaltenKnopf.hidden = !!neu || !liste.some(loeschbar);
    wurzel.append(pauseZeile, leer, raster);
    if (neu) wurzel.append(neuFormular());
    else if (darfNeu) {
      wurzel.append(el('button', { class: 'btn btn--voll', type: 'button', onclick: () => { meldungSetzen(''); eingabe.click(); } }, [icon('plus'), 'Sticker hinzufügen']));
      wurzel.append(el('p', { class: 'verw-hilfe', text: 'Aus WhatsApp: Wähle mehrere .webp-Dateien oder ein .wastickers-Paket aus. Deine Sammlung sieht nur du. Schickst du einen Sticker, sehen ihn alle im Kanal und können ihn für sich übernehmen.' }));
    }
    pauseZeichnen();
  }

  function neuFormular() {
    const platz = chat.stickerPlatz();
    const zeilen = neu.map((n, i) => {
      const name = el('input', { class: 'feld', maxlength: 30, value: n.name, autocomplete: 'off', 'aria-label': `Name von Sticker ${i + 1}` });
      name.addEventListener('input', () => { n.name = name.value; pruefen(); });
      return el('li', { class: 'sticker-import__zeile' }, [
        el('img', { src: n.url, alt: '' }),
        name,
        el('button', { class: 'knopf-klein', type: 'button', 'aria-label': `Sticker ${i + 1} entfernen`, disabled: laeuft, onclick: () => { URL.revokeObjectURL(n.url); neu.splice(i, 1); if (!neu.length) neu = null; zeichne(); } }, [icon('schliessen')]),
      ]);
    });
    const ok = el('button', { class: 'btn btn--primaer', type: 'button', onclick: speichern });
    const pruefen = () => {
      const fehlt = neu.some((n) => !n.name.trim());
      ok.disabled = laeuft || fehlt || neu.length > platz;
      ok.textContent = laeuft ? fortschritt : (neu.length === 1 ? 'Hinzufügen' : `${neu.length} Sticker hinzufügen`);
    };
    async function speichern() {
      if (laeuft || !neu) return;
      laeuft = true; pruefen();
      const rest = [];
      let geschafft = 0;
      for (const [i, n] of neu.entries()) {
        fortschritt = neu.length > 1 ? `Speichere ${i + 1} von ${neu.length} …` : 'Speichere …';
        pruefen();
        try { await chat.stickerHinzufuegen({ name: n.name.trim(), blob: n.blob, endung: n.endung }); geschafft += 1; URL.revokeObjectURL(n.url); } catch (e) { n.fehler = e.message; rest.push(n); }
      }
      await chat.ladeSticker();
      laeuft = false;
      neu = rest.length ? rest : null;
      if (geschafft) { haptik('erfolg'); toast(geschafft === 1 ? 'Sticker hinzugefügt.' : `${geschafft} Sticker hinzugefügt.`, 'ok'); }
      if (rest.length) { haptik('fehler'); meldungSetzen(`${rest.length} ${rest.length === 1 ? 'Sticker' : 'Sticker'} ${rest.length === 1 ? 'konnte' : 'konnten'} nicht gespeichert werden: ${rest[0].fehler}`); } else meldungSetzen('');
      zeichne();
    }
    queueMicrotask(() => { pruefen(); if (neu?.length === 1) wurzel.querySelector('.sticker-import__zeile input')?.focus(); });
    return el('div', { class: 'sticker-neu' }, [
      neu.length > platz && el('p', { class: 'meldung meldung--fehler', role: 'alert', text: `Du kannst noch ${platz} Sticker hinzufügen (höchstens ${chat.STICKER_MAX_PRO_PERSON} pro Person). Entferne ein paar aus der Liste.` }),
      el('ul', { class: 'sticker-import', 'aria-label': 'Neue Sticker' }, zeilen),
      el('div', { class: 'profil__aktionen' }, [ok, el('button', { class: 'btn', type: 'button', disabled: laeuft, text: 'Verwerfen', onclick: () => { vorschauVerwerfen(); meldungSetzen(''); zeichne(); } })]),
    ]);
  }

  function loeschen(s) {
    bestaetigen('Sticker löschen?', `„${s.name}“ wird aus deiner Sammlung gelöscht. Nachrichten, in denen du ihn geschickt hast, zeigen dann „nicht mehr verfügbar“. Kopien anderer bleiben.`, 'Löschen', async () => {
      try { await chat.stickerLoeschen(s); haptik('erfolg'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
    });
  }

  eingabe.addEventListener('change', async () => {
    const dateien = [...(eingabe.files ?? [])];
    eingabe.value = '';
    if (!dateien.length) return;
    try {
      const { ergebnis, uebersprungen } = await dateienEinlesen(dateien);
      if (!ergebnis.length) throw new Error('In der Auswahl war kein Sticker-Bild (.webp, .png, .gif) zu finden.');
      const stapel = [];
      const fehler = [];
      const gesehen = new Set();
      for (const { name, datei } of ergebnis) {
        const schluessel = `${datei.size}:${datei.name}`;
        if (gesehen.has(schluessel)) continue; // dieselbe Datei doppelt ausgewählt
        gesehen.add(schluessel);
        try { const v = await stickerVorbereiten(datei); stapel.push({ ...v, name, url: URL.createObjectURL(v.blob) }); } catch (e) { fehler.push(`${datei.name}: ${e.message}`); }
      }
      if (!stapel.length) throw new Error(fehler[0] ?? 'Kein Sticker konnte gelesen werden.');
      vorschauVerwerfen();
      neu = stapel;
      const hinweise = [...fehler, ...(uebersprungen.length ? [`${uebersprungen.length} andere Datei${uebersprungen.length === 1 ? '' : 'en'} übersprungen.`] : [])];
      meldungSetzen(hinweise.length ? `Nicht übernommen – ${hinweise.slice(0, 3).join(' · ')}${hinweise.length > 3 ? ' …' : ''}` : '');
    } catch (e) { haptik('fehler'); meldungSetzen(e.message); }
    zeichne();
  });

  const abo = chat.beobachten((art) => { if (['sticker', 'einstellungen'].includes(art) && wurzel.isConnected && !neu && !laeuft) zeichne(); });
  timer = setInterval(pauseZeichnen, 1000);
  zeichne();
  zu = blatt([
    el('h2', { text: 'Sticker' }),
    verwaltenKnopf,
    meldung,
    wurzel,
    eingabe,
  ], { klasse: 'blatt--hoch blatt--sticker', beiSchliessen: () => { abo(); clearInterval(timer); vorschauVerwerfen(); } });
  return zu;
}
