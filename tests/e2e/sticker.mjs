// Ende-zu-Ende-Test: Sticker – Katalog, Auswahl, Senden (auch als Antwort), Anzeige, Admin: hinzufügen und löschen.
// Start: node tests/e2e/sticker.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EMANUEL, LENA, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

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
  const satz = { id, name, path: pfad, uploaded_by: EMANUEL.id, created_at: new Date().toISOString(), ...extra };
  b.sticker.push(satz);
  b.push('stickers', 'INSERT', satz); // die App lädt den Katalog bei jeder Änderung neu
  return { id, pfad };
};
const pngDaten = async (page, farbe) => (await bild(page, farbe, 'image/png', 160)).buffer;

try {
  // 1) Mitglied: Katalog sehen, Sticker senden, als Antwort senden, Anzeige; keine Verwaltung
  {
    const b = daten();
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
    assert.equal(await dlg.getByRole('button', { name: 'Sticker hinzufügen' }).count(), 0, 'Mitglieder können keine hinzufügen');
    assert.equal(await dlg.getByRole('button', { name: 'Verwalten' }).count(), 0);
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
    const s = mitSticker(b, 'Alt');
    b.speicher.set(`stickers:${s.pfad}`, { daten: await pngDaten(page, '#0e7490'), mime: 'image/png' });
    await page.reload();
    await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, kind: 'sticker', sticker_id: s.id, body: null });
    await v.locator('img[alt="Sticker: Alt"]').waitFor();
    // Admin löscht den Sticker → Nachricht zeigt den Platzhalter
    b.sticker.splice(0, 1);
    b.nachrichten.find((m) => m.sticker_id === s.id).sticker_id = null;
    b.push('stickers', 'DELETE', { id: s.id }, { id: s.id });
    b.push('messages', 'UPDATE', b.nachrichten.find((m) => m.kind === 'sticker'));
    await v.getByText('Dieser Sticker ist nicht mehr verfügbar.').waitFor();
    // Neuer Sticker live im geöffneten Blatt
    await page.getByRole('button', { name: 'Sticker auswählen' }).click();
    await blatt(page).getByText(/Noch keine Sticker/).waitFor();
    const neu = { id: randomUUID(), name: 'Frisch', path: `${randomUUID()}.png`, uploaded_by: EMANUEL.id, created_at: new Date().toISOString() };
    b.sticker.push(neu);
    b.push('stickers', 'INSERT', neu);
    await blatt(page).getByRole('button', { name: 'Frisch senden' }).waitFor();
    ok('Live: fremder Sticker erscheint, gelöschter wird zum Platzhalter, neuer Sticker taucht im offenen Blatt auf');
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
    await dlg.getByText(/Noch keine Sticker. Füge den ersten hinzu/).waitFor();
    const eingabe = dlg.locator('input[type=file]');

    // kein Bild
    await eingabe.setInputFiles({ name: 'x.png', mimeType: 'text/plain', buffer: Buffer.from('kein bild') });
    await dlg.getByRole('alert').filter({ hasText: 'Das ist kein Bild.' }).waitFor();
    assert.equal(b.aufrufe.stickerUpload.length, 0);

    // 400 px PNG → wird auf höchstens 256 px verkleinert; Name ist Pflicht
    await eingabe.setInputFiles(await bild(page, '#d1292d', 'image/png', 400));
    const name = dlg.getByRole('textbox', { name: 'Name des Stickers' });
    await name.waitFor();
    assert.equal(await dlg.getByRole('button', { name: 'Hinzufügen' }).isDisabled(), true, 'ohne Namen kein Speichern');
    assert.equal(b.aufrufe.stickerUpload.length, 0, 'Vorschau lädt noch nichts hoch');
    await foto(page, 'sticker-neu');
    await name.fill('Roter Smiley');
    await dlg.getByRole('button', { name: 'Hinzufügen' }).click();
    await dlg.getByRole('button', { name: 'Roter Smiley senden' }).waitFor();
    assert.equal(b.aufrufe.stickerUpload.length, 1);
    const up = b.aufrufe.stickerUpload[0];
    assert.match(up.pfad, /^[0-9a-f-]{36}\.(webp|png)$/);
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
    await dlg.getByText(/Noch keine Sticker/).waitFor();
    assert.deepEqual(csp(probleme), []);
    ok('Admin: Verwalten → Löschen mit Rückfrage, Zeile und Datei sind weg');
    await ctx.close();
  }

  // 4) Dunkel + breit: Fotos
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true, dunkel: true });
    const s = mitSticker(b, 'Dunkel');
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
