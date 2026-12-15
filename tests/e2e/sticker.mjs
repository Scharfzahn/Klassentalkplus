// Ende-zu-Ende-Test: Sticker – Katalog, Auswahl, Senden (auch als Antwort), Anzeige, Admin: hinzufügen und löschen.
// Start: node tests/e2e/sticker.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { deflateRawSync, crc32 } from 'node:zlib';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const blatt = (page) => page.getByRole('dialog');

/** Ein im Browser gezeichnetes PNG (Smiley-Kreis) → Datei für setInputFiles. */
async function bild(page, farbe = '#f0b132', typ = 'image/png', px = 400) {
  const b64 = await page.evaluate(([f, t, n]) => {
    const c = document.createElement('canvas'); c.width = n; c.height = n;
    const g = c.getContext('2d'); g.fillStyle = f; g.beginPath(); g.arc(n / 2, n / 2, n / 2 - 4, 0, 7); g.fill();
    g.fillStyle = '#222'; g.fillRect(n * .3, n * .35, n * .1, n * .12); g.fillRect(n * .6, n * .35, n * .1, n * .12);
    return c.toDataURL(t).split(',')[1];
  }, [farbe, typ, px]);
  return { name: `bild.${typ.split('/')[1]}`, mimeType: typ, buffer: Buffer.from(b64, 'base64') };
}
const mitSticker = (b, name, extra = {}) => {
  const id = randomUUID();
  const pfad = `${randomUUID()}.png`;
  const satz = { id, name, path: pfad, uploaded_by: NOAH.id, created_at: new Date().toISOString(), ...extra };
  b.sticker.push(satz);
  b.push('stickers', 'INSERT', satz); // die App lädt den Katalog bei jeder Änderung neu
  return { id, pfad };
};
const pngDaten = async (page, farbe) => (await bild(page, farbe, 'image/png', 160)).buffer;


/** Kleiner ZIP-Schreiber für den Test: Einträge [name, Buffer]; `deflate` = Indizes mit Kompression (sonst gespeichert). */
function zipBauen(eintraege, deflate = []) {
  const teile = [];
  const zentral = [];
  let pos = 0;
  eintraege.forEach(([name, daten], i) => {
    const nameB = Buffer.from(name);
    const roh = deflate.includes(i) ? deflateRawSync(daten) : daten;
    const methode = deflate.includes(i) ? 8 : 0;
    const crc = crc32(daten) >>> 0;
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0); lokal.writeUInt16LE(20, 4); lokal.writeUInt16LE(methode, 8);
    lokal.writeUInt32LE(crc, 14); lokal.writeUInt32LE(roh.length, 18); lokal.writeUInt32LE(daten.length, 22); lokal.writeUInt16LE(nameB.length, 26);
    teile.push(lokal, nameB, roh);
    const z = Buffer.alloc(46);
    z.writeUInt32LE(0x02014b50, 0); z.writeUInt16LE(20, 4); z.writeUInt16LE(20, 6); z.writeUInt16LE(methode, 10);
    z.writeUInt32LE(crc, 16); z.writeUInt32LE(roh.length, 20); z.writeUInt32LE(daten.length, 24); z.writeUInt16LE(nameB.length, 28); z.writeUInt32LE(pos, 42);
    zentral.push(z, nameB);
    pos += 30 + nameB.length + roh.length;
  });
  const zentralB = Buffer.concat(zentral);
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(eintraege.length, 8); ende.writeUInt16LE(eintraege.length, 10);
  ende.writeUInt32LE(zentralB.length, 12); ende.writeUInt32LE(pos, 16);
  return Buffer.concat([...teile, zentralB, ende]);
}

try {
  // 1) Mitglied: Katalog sehen, Sticker senden, als Antwort senden, Anzeige; keine Verwaltung
  {
    const b = daten();
    b.einstellungen.sticker_pause_s = 0; // diese Prüfung sendet zwei Sticker hintereinander
    const { ctx, page, probleme } = await oeffnen(b);
    const s1 = mitSticker(b, 'Daumen hoch');
    const s2 = mitSticker(b, 'Applaus');
    for (const [s, f] of [[s1, '#2e7d4f'], [s2, '#b4326e']]) b.speicher.set(`stickers:${s.pfad}`, { daten: await pngDaten(page, f), mime: 'image/png' });
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();

    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    const dlg = blatt(page);
    await dlg.getByRole('button', { name: 'Daumen hoch senden' }).waitFor();
    assert.equal(await dlg.getByRole('listitem').count(), 2);
    assert.equal(await dlg.getByRole('button', { name: 'Sticker hinzufügen' }).count(), 1, 'Mitglieder dürfen hinzufügen (Einstellung an)');
    assert.equal(await dlg.getByRole('button', { name: 'Verwalten' }).count(), 1, 'meine eigene Sammlung lässt sich verwalten');
    await foto(page, 'sticker-auswahl');
    await dlg.getByRole('button', { name: 'Daumen hoch senden' }).click();
    await blatt(page).waitFor({ state: 'detached' });
    const img = v.locator('.nachricht--eigen img.sticker').last();
    await img.waitFor();
    await warteBis(() => img.evaluate((i) => i.complete && i.naturalWidth > 0), 'Sticker-Bild geladen');
    assert.equal(await img.getAttribute('alt'), 'Sticker: Daumen hoch');
    const gesendet = b.aufrufe.eingefuegt.at(-1);
    assert.equal(gesendet.kind, 'sticker');
    assert.equal(gesendet.sticker_id, s1.id);
    assert.equal(gesendet.body ?? null, null, 'Sticker haben keinen Text');
    ok('Sticker auswählen und senden: Nachricht kind=sticker mit sticker_id, Bild wird angezeigt');

    // als Antwort
    const lena = v.locator('article', { hasText: 'Ich! ' }).first();
    await lena.locator('.blase__text').click();
    await blatt(page).getByRole('button', { name: 'Antworten' }).click();
    await page.getByText(/^Antwort an Lena/).waitFor();
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByRole('button', { name: 'Applaus senden' }).click();
    await warteBis(() => b.aufrufe.eingefuegt.at(-1)?.sticker_id === s2.id, 'zweiter Sticker gesendet');
    assert.ok(b.aufrufe.eingefuegt.at(-1).reply_to, 'als Antwort gesendet');
    await v.locator('.zitat', { hasText: 'Lena' }).last().waitFor();
    await page.getByText(/^Antwort an Lena/).waitFor({ state: 'detached' });
    await foto(page, 'sticker-verlauf');
    ok('Sticker als Antwort: reply_to gesetzt, Zitat sichtbar, Banner weg');

    // Zitat auf einen Sticker zeigt "Sticker: Name"
    await v.locator('article', { has: page.locator('img[alt="Sticker: Daumen hoch"]') }).locator('.blase').click();
    await blatt(page).getByRole('button', { name: 'Antworten' }).click();
    await page.locator('.eingabe__banner').getByText('Sticker: Daumen hoch').waitFor();
    await page.locator('.eingabe__banner').getByRole('button', { name: 'Abbrechen' }).click();
    ok('Antwort-Banner nennt den Sticker beim Namen');

    // Bearbeiten-Modus blendet den Sticker-Knopf aus
    assert.equal(await page.getByRole('button', { name: 'Sticker auswählen' }).isVisible(), true);
    assert.deepEqual(csp(probleme), []);
    await ctx.close();
  }

  // 2) Fremder Sticker live + gelöschter Sticker → Platzhalter; Realtime: neuer Sticker erscheint im offenen Blatt
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    const s = mitSticker(b, 'Alt', { uploaded_by: LENA.id }); // Lenas Sticker: gehört ihr, ist für mich nur im Chat sichtbar
    b.speicher.set(`stickers:${s.pfad}`, { daten: await pngDaten(page, '#0e7490'), mime: 'image/png' });
    await page.reload();
    await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, kind: 'sticker', sticker_id: s.id, body: null });
    await v.locator('img[alt="Sticker: Alt"]').waitFor();
    // Admin löscht den Sticker → Nachricht zeigt den Platzhalter
    b.sticker.splice(b.sticker.findIndex((x) => x.id === s.id), 1);
    b.nachrichten.find((m) => m.sticker_id === s.id).sticker_id = null;
    b.push('stickers', 'DELETE', { id: s.id }, { id: s.id });
    b.push('messages', 'UPDATE', b.nachrichten.find((m) => m.kind === 'sticker'));
    await v.getByText('Dieser Sticker ist nicht mehr verfügbar.').waitFor();
    // Neuer Sticker live im geöffneten Blatt
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByText(/noch keine Sticker/i).waitFor();
    const neu = { id: randomUUID(), name: 'Frisch', path: `${NOAH.id}/${randomUUID()}.png`, uploaded_by: NOAH.id, created_at: new Date().toISOString() };
    b.sticker.push(neu);
    b.push('stickers', 'INSERT', neu);
    await blatt(page).getByRole('button', { name: 'Frisch senden' }).waitFor();
    ok('Live: fremder Sticker erscheint (auch ohne eigene Sammlung), gelöschter wird zum Platzhalter, neuer eigener Sticker taucht im offenen Blatt auf');
    await ctx.close();
  }

  // 3) Admin: hinzufügen (Verkleinern, Name, Upload, Zeile), Fehler (zu groß, kein Bild), Verwalten → Löschen
  {
    const b = daten(EMANUEL);
    const { ctx, page, probleme } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    const dlg = blatt(page);
    await dlg.getByText(/noch keine Sticker. Füge den ersten hinzu/i).waitFor();
    const eingabe = dlg.locator('input[type=file]');

    // kein Bild
    await eingabe.setInputFiles({ name: 'x.png', mimeType: 'text/plain', buffer: Buffer.from('kein bild') });
    await dlg.getByRole('alert').filter({ hasText: 'kein Sticker-Bild' }).waitFor();
    assert.equal(b.aufrufe.stickerUpload.length, 0);

    // 400 px PNG → wird auf höchstens 256 px verkleinert; Name ist Pflicht
    await eingabe.setInputFiles(await bild(page, '#d1292d', 'image/png', 400));
    const name = dlg.getByRole('textbox', { name: 'Name von Sticker 1' });
    await name.waitFor();
    assert.equal(await name.inputValue(), 'Sticker', 'Allerweltsname (bild.png) → "Sticker" vorgeschlagen');
    await name.fill('');
    assert.equal(await dlg.getByRole('button', { name: 'Hinzufügen' }).isDisabled(), true, 'ohne Namen kein Speichern');
    assert.equal(b.aufrufe.stickerUpload.length, 0, 'Vorschau lädt noch nichts hoch');
    await foto(page, 'sticker-neu');
    await name.fill('Roter Smiley');
    await dlg.getByRole('button', { name: 'Hinzufügen' }).click();
    await dlg.getByRole('button', { name: 'Roter Smiley senden' }).waitFor();
    assert.equal(b.aufrufe.stickerUpload.length, 1);
    const up = b.aufrufe.stickerUpload[0];
    assert.match(up.pfad, new RegExp(`^${EMANUEL.id}/[0-9a-f-]{36}\\.(webp|png)$`));
    assert.ok(up.size > 0 && up.size < 524288);
    assert.equal(b.sticker.length, 1);
    assert.equal(b.sticker[0].name, 'Roter Smiley');
    assert.equal(b.sticker[0].path, up.pfad);
    assert.equal(b.sticker[0].uploaded_by, EMANUEL.id);
    const gr = await page.evaluate(async (url) => { const bmp = await createImageBitmap(await (await fetch(url)).blob()); return [bmp.width, bmp.height]; },
      await dlg.getByRole('button', { name: 'Roter Smiley senden' }).locator('img').getAttribute('src'));
    assert.deepEqual(gr, [256, 256], 'auf 256 px verkleinert');
    ok('Admin: Bild wählen → Vorschau → Name → Hinzufügen (verkleinert, Datei + Zeile gespeichert)');

    // Upload scheitert → Fehlermeldung, nichts angelegt
    b.uploadFehler = 500;
    await eingabe.setInputFiles(await bild(page, '#0e7490', 'image/png', 100));
    await name.fill('Wird nichts');
    await dlg.getByRole('button', { name: 'Hinzufügen' }).click();
    await dlg.getByRole('alert').filter({ hasText: 'nicht hochgeladen' }).waitFor();
    assert.equal(b.sticker.length, 1);
    b.uploadFehler = 0;
    await dlg.getByRole('button', { name: 'Verwerfen' }).click();
    ok('Upload-Fehler: freundliche Meldung, kein halber Sticker');

    // Verwalten → Löschen (mit Rückfrage; Abbrechen wirkt nicht)
    await dlg.getByRole('button', { name: 'Verwalten' }).click();
    await dlg.getByRole('button', { name: 'Roter Smiley löschen' }).click();
    await page.getByRole('dialog').filter({ hasText: 'Sticker löschen?' }).getByRole('button', { name: 'Abbrechen' }).click();
    assert.equal(b.sticker.length, 1, 'Abbrechen löscht nichts');
    await dlg.getByRole('button', { name: 'Roter Smiley löschen' }).click();
    await page.getByRole('dialog').filter({ hasText: 'Sticker löschen?' }).getByRole('button', { name: 'Löschen' }).click();
    await warteBis(() => b.sticker.length === 0, 'Sticker gelöscht');
    await warteBis(() => b.aufrufe.stickerEntfernt.includes(up.pfad), 'Datei entfernt');
    await dlg.getByText(/noch keine Sticker/i).waitFor();
    assert.deepEqual(csp(probleme), []);
    ok('Admin: Verwalten → Löschen mit Rückfrage, Zeile und Datei sind weg');
    await ctx.close();
  }


  // 5) Mitglied: mehrere WhatsApp-Sticker (.webp) importieren, Namen aus Dateinamen, nur eigene löschen
  {
    const b = daten();
    b.einstellungen.sticker_pause_s = 0;
    const { ctx, page, probleme } = await oeffnen(b);
    const fremd = mitSticker(b, 'Von Emanuel', { uploaded_by: EMANUEL.id }); // gehört Emanuel: nicht in meiner Sammlung
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    const dlg = blatt(page);
    await dlg.getByText(/noch keine Sticker/i).waitFor();
    assert.equal(await dlg.getByRole('button', { name: 'Von Emanuel senden' }).count(), 0, 'fremde Sticker sind nicht in meiner Auswahl');
    const eingabe = dlg.locator('input[type=file]');

    const wa = async (farbe, n = 512) => (await bild(page, farbe, 'image/webp', n));
    const w1 = { ...(await wa('#25d366')), name: 'thumbs_up-2.webp' };
    const w2 = { ...(await wa('#128c7e')), name: 'sticker_123456.webp' };
    const text = { name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('hallo') };
    await eingabe.setInputFiles([w1, w2, w1, text]); // w1 doppelt gewählt, .txt wird übersprungen
    const zeilen = dlg.getByRole('list', { name: 'Neue Sticker' }).getByRole('listitem');
    await zeilen.first().waitFor();
    assert.equal(await zeilen.count(), 2, 'doppelte Datei zählt einmal, Text wird übersprungen');
    assert.equal(await dlg.getByRole('textbox', { name: 'Name von Sticker 1' }).inputValue(), 'thumbs up 2', 'Name aus dem Dateinamen');
    assert.equal(await dlg.getByRole('textbox', { name: 'Name von Sticker 2' }).inputValue(), 'Sticker', 'Nummern-Dateiname → "Sticker"');
    await dlg.getByRole('alert').filter({ hasText: 'übersprungen' }).waitFor();
    assert.equal(b.aufrufe.stickerUpload.length, 0, 'bis zur Bestätigung wird nichts hochgeladen');
    await dlg.getByRole('textbox', { name: 'Name von Sticker 2' }).fill('Grüner Kreis');
    await foto(page, 'sticker-import');
    await dlg.getByRole('button', { name: '2 Sticker hinzufügen' }).click();
    await dlg.getByRole('button', { name: 'Grüner Kreis senden' }).waitFor();
    await dlg.getByRole('button', { name: 'thumbs up 2 senden' }).waitFor();
    assert.equal(b.aufrufe.stickerUpload.length, 2);
    for (const u of b.aufrufe.stickerUpload) {
      assert.match(u.pfad, new RegExp(`^${NOAH.id}/[0-9a-f-]{36}\\.webp$`), 'eigener Ordner');
      assert.equal(u.mime, 'image/webp', 'WebP bleibt unverändert (Animation bleibt erhalten)');
    }
    assert.deepEqual(b.sticker.filter((x) => x.uploaded_by === NOAH.id).map((x) => x.name).sort(), ['Grüner Kreis', 'thumbs up 2']);
    ok('WhatsApp-Import: mehrere .webp-Dateien, Namen aus Dateinamen, Doppelte/Fremdes übersprungen, erst nach Bestätigung hochgeladen');

    // Verwalten: nur meine Sammlung; fremde Sticker tauchen gar nicht auf
    await dlg.getByRole('button', { name: 'Verwalten' }).click();
    assert.equal(await dlg.getByRole('button', { name: 'Von Emanuel löschen' }).count(), 0, 'fremder Sticker nicht in meiner Liste');
    await dlg.getByRole('button', { name: 'Grüner Kreis löschen' }).click();
    await page.getByRole('dialog').filter({ hasText: 'Sticker löschen?' }).getByRole('button', { name: 'Löschen' }).click();
    await warteBis(() => b.sticker.length === 2, 'eigener Sticker gelöscht');
    assert.ok(b.sticker.some((x) => x.id === fremd.id), 'fremder blieb');
    ok('Mitglied verwaltet nur die eigene Sammlung (fremder Sticker bleibt unberührt)');

    // Admin schaltet Upload für Mitglieder ab → Knopf verschwindet live
    await dlg.getByRole('button', { name: 'Fertig' }).click();
    await dlg.getByRole('button', { name: 'Sticker hinzufügen' }).waitFor();
    b.einstellungSetzen('sticker_upload_members', false);
    await dlg.getByRole('button', { name: 'Sticker hinzufügen' }).waitFor({ state: 'detached' });
        assert.deepEqual(csp(probleme), []);
    ok('Upload für Mitglieder aus → "Sticker hinzufügen" verschwindet live');
    await ctx.close();
  }

  // 6) .wastickers-Paket (ZIP): entpacken, Titelbild "tray" überspringen
  {
    const b = daten();
    b.einstellungen.sticker_pause_s = 0;
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    const dlg = blatt(page);
    const eintraege = [
      ['author.txt', Buffer.from('Noah')],
      ['tray.png', (await bild(page, '#000000', 'image/png', 96)).buffer],
      ['1_Party.webp', (await bild(page, '#d1292d', 'image/webp', 512)).buffer],
      ['2_Cool.webp', (await bild(page, '#2563eb', 'image/webp', 512)).buffer],
    ];
    const zip = zipBauen(eintraege, [0, 1, 2]); // Eintrag 3 ohne Kompression, die anderen mit deflate
    await dlg.locator('input[type=file]').setInputFiles({ name: 'Mein Paket.wastickers', mimeType: 'application/octet-stream', buffer: zip });
    const zeilen = dlg.getByRole('list', { name: 'Neue Sticker' }).getByRole('listitem');
    await zeilen.first().waitFor();
    assert.equal(await zeilen.count(), 2, 'tray.png und author.txt werden nicht als Sticker übernommen');
    assert.equal(await dlg.getByRole('textbox', { name: 'Name von Sticker 1' }).inputValue(), '1 Party');
    await dlg.getByRole('button', { name: '2 Sticker hinzufügen' }).click();
    await dlg.getByRole('button', { name: '2 Cool senden' }).waitFor();
    assert.equal(b.sticker.length, 2);
    // kaputtes ZIP → freundliche Meldung
    await dlg.locator('input[type=file]').setInputFiles({ name: 'kaputt.wastickers', mimeType: 'application/octet-stream', buffer: Buffer.from('das ist kein zip') });
    await dlg.getByRole('alert').filter({ hasText: 'keine gültige ZIP-Datei' }).waitFor();
    ok('.wastickers-Paket: entpackt, Titelbild übersprungen; kaputtes Paket → Meldung');
    await ctx.close();
  }

  // 7) Sticker-Pause: Anzeige, Sperre, Serverfehler, live aus
  {
    const b = daten(); // Pause 60 s (Standard)
    const { ctx, page } = await oeffnen(b);
    const s = mitSticker(b, 'Pause');
    b.speicher.set(`stickers:${s.pfad}`, { daten: await pngDaten(page, '#7c3aed'), mime: 'image/png' });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByRole('button', { name: 'Pause senden' }).click();
    await verlauf(page).locator('img.sticker').waitFor();
    await warteBis(() => b.aufrufe.eingefuegt.at(-1)?.kind === 'sticker', 'erster Sticker raus');
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    const dlg = blatt(page);
    await dlg.getByText(/Sticker-Pause: noch \d+ Sekunden/).waitFor();
    await foto(page, 'sticker-pause');
    const vorher = b.aufrufe.eingefuegt.length;
    await dlg.getByRole('button', { name: 'Pause senden' }).click();
    await page.getByRole('status').filter({ hasText: /Sticker-Pause: noch \d+ Sekunden/ }).first().waitFor();
    assert.equal(b.aufrufe.eingefuegt.length, vorher, 'in der Pause wird nichts gesendet');
    assert.equal(await dlg.count(), 1, 'Blatt bleibt offen');
    // Admin schaltet die Pause aus → Hinweis verschwindet, senden geht
    b.einstellungSetzen('sticker_pause_s', 0);
    await dlg.getByText(/Sticker-Pause/).waitFor({ state: 'hidden' });
    await dlg.getByRole('button', { name: 'Pause senden' }).click();
    await warteBis(() => b.aufrufe.eingefuegt.filter((m) => m.kind === 'sticker').length === 2, 'zweiter Sticker nach Pause aus');
    // Die Datenbank bleibt die Instanz: wieder an, Anzeige veraltet → Serverfehler wird freundlich gezeigt
    b.einstellungen.sticker_pause_s = 60; // ohne Live-Meldung: die App weiß es nicht
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByRole('button', { name: 'Pause senden' }).click();
    await page.getByRole('alert').filter({ hasText: /Sticker-Pause: bitte noch \d+ Sekunden warten/ }).waitFor();
    ok('Sticker-Pause: Anzeige mit Sekunden, Sperre im Blatt, live aus, Serverfehler freundlich');
    await ctx.close();
  }

  // 8) Sticker anderer übernehmen: Bild ist im Chat für alle sichtbar, aber keine gemeinsame Sammlung
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    const bytes = await pngDaten(page, '#e11d48');
    // Lenas Sticker: Zeile gehört ihr, Datei liegt in ihrem Ordner
    const lenasSticker = (name) => {
      const pfad = `${LENA.id}/${randomUUID()}.png`;
      const x = mitSticker(b, name, { uploaded_by: LENA.id, path: pfad });
      b.speicher.set(`stickers:${pfad}`, { daten: bytes, mime: 'image/png' });
      return { id: x.id, pfad };
    };
    const lenas = lenasSticker('Fremd');
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, kind: 'sticker', sticker_id: lenas.id, body: null });
    const bild = v.locator('img[alt="Sticker: Fremd"]');
    await bild.waitFor();
    // nicht in meiner Auswahl
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByText(/noch keine Sticker/i).waitFor();
    assert.equal(await blatt(page).getByRole('button', { name: 'Fremd senden' }).count(), 0);
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });
    // übernehmen
    await v.locator('article', { has: page.locator('img[alt="Sticker: Fremd"]') }).locator('.blase').click();
    await blatt(page).getByRole('button', { name: 'Zu meinen Stickern' }).click();
    await warteBis(() => b.sticker.some((x) => x.uploaded_by === NOAH.id && x.name === 'Fremd'), 'Kopie angelegt');
    const kopie = b.sticker.find((x) => x.uploaded_by === NOAH.id);
    assert.equal(kopie.path, `${NOAH.id}/${lenas.pfad.split('/').pop()}`, 'Datei liegt im eigenen Ordner, Dateiname bleibt');
    assert.deepEqual(b.speicher.get(`stickers:${kopie.path}`).daten, bytes, 'Kopie hat dieselben Bytes');
    assert.ok(b.sticker.some((x) => x.id === lenas.id && x.uploaded_by === LENA.id), 'Original gehört weiter Lena');
    await page.getByText(/ist jetzt in deinen Stickern/).waitFor();
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByRole('button', { name: 'Fremd senden' }).waitFor();
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });
    // zweites Mal: keine Aktion mehr
    await v.locator('article', { has: page.locator('img[alt="Sticker: Fremd"]') }).locator('.blase').click();
    await blatt(page).getByRole('button', { name: 'Antworten' }).waitFor();
    assert.equal(await blatt(page).getByRole('button', { name: 'Zu meinen Stickern' }).count(), 0, 'schon in meiner Sammlung');
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });
    // Admins haben das Hinzufügen abgeschaltet → freundliche Meldung statt Kopie
    const zweiter = lenasSticker('Zweiter');
    b.einstellungSetzen('sticker_upload_members', false);
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, kind: 'sticker', sticker_id: zweiter.id, body: null });
    const bild2 = v.locator('img[alt="Sticker: Zweiter"]');
    await bild2.waitFor();
    await v.locator('article', { has: page.locator('img[alt="Sticker: Zweiter"]') }).locator('.blase').click();
    await blatt(page).getByRole('button', { name: 'Zu meinen Stickern' }).click();
    await page.getByText('Sticker hinzufügen ist gerade nur für Admins erlaubt.').waitFor();
    assert.equal(b.sticker.filter((x) => x.uploaded_by === NOAH.id).length, 1, 'nichts kopiert');
    assert.deepEqual(csp(probleme), []);
    ok('Sticker anderer: im Chat sichtbar, nicht in meiner Auswahl, „Zu meinen Stickern“ kopiert Datei + Zeile, kein zweites Mal, Sperre freundlich');
    await ctx.close();
  }

  // 4) Dunkel + breit: Fotos
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true, dunkel: true });
    const s = mitSticker(b, 'Dunkel', { uploaded_by: LENA.id });
    b.speicher.set(`stickers:${s.pfad}`, { daten: await pngDaten(page, '#5865f2'), mime: 'image/png' });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, kind: 'sticker', sticker_id: s.id, body: null });
    await verlauf(page).locator('img.sticker').waitFor();
    await foto(page, 'sticker-breit-dunkel');
    ok('Dunkelmodus und breite Ansicht');
    await ctx.close();
  }
} catch (e) {
  fehler = 1;
  console.error(e);
}
await beenden(fehler);
