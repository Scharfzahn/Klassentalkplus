// Ende-zu-Ende-Test: Bilder, Videos und Dateien senden und anzeigen (Büroklammer, Einfügen, Ziehen, Großansicht,
// Herunterladen, Löschen, Prüfungen). Start: node tests/e2e/dateien.mjs   (Bildschirmfotos nach $KF_SHOTS)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { NOAH, daten, foto, ok, oeffnen, beenden, csp, verlauf } from './umgebung.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const kanal = async (page) => {
  await page.getByRole('link', { name: /allgemein/ }).click();
  await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
};
const wahl = (page) => page.locator('input[type=file]').first();
const toastText = (page) => page.locator('.toast').allTextContents();

/** Echtes JPEG (3000×2000) mit eingebautem Aufnahmeort in den EXIF-Daten. */
async function jpegMitGps(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
    const g = c.getContext('2d'); g.fillStyle = '#e04040'; g.fillRect(0, 0, 1500, 2000); g.fillStyle = '#4060e0'; g.fillRect(1500, 0, 1500, 2000);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  const roh = Buffer.from(b64, 'base64');
  const exif = Buffer.from('Exif\0\0MM GPSLatitude 52.5200 N GPSLongitude 13.4050 E');
  const kopf = Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255]);
  return { name: 'urlaub.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([roh.subarray(0, 2), kopf, exif, roh.subarray(2)]) };
}
/** Echtes WebM-Video (ca. 1 Sekunde), im Browser aufgenommen. */
async function webmVideo(page, hoch = false) {
  const b64 = await page.evaluate(async (hoch) => {
    const c = document.createElement('canvas'); c.width = hoch ? 90 : 160; c.height = hoch ? 160 : 90;
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' });
    const teile = [];
    rec.ondataavailable = (e) => teile.push(e.data);
    const fertig = new Promise((r) => { rec.onstop = r; });
    rec.start();
    for (let i = 0; i < 15; i++) { g.fillStyle = `hsl(${i * 20} 80% 50%)`; g.fillRect(0, 0, c.width, c.height); await new Promise((r) => setTimeout(r, 66)); }
    rec.stop();
    await fertig;
    const buf = new Uint8Array(await new Blob(teile, { type: 'video/webm' }).arrayBuffer());
    let s = ''; for (const x of buf) s += String.fromCharCode(x);
    return btoa(s);
  }, hoch);
  return { name: hoch ? 'hoch.webm' : 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(b64, 'base64') };
}
const pdf = { name: 'Hausaufgaben Mathe.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%test\n'.repeat(200)) };

try {
  // 1) Bild: Vorschau, EXIF/GPS weg, verkleinert, Anzeige, Großansicht
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await kanal(page);
    const knopf = page.getByRole('button', { name: 'Bild, Video oder Datei anhängen' });
    await knopf.waitFor();
    await wahl(page).setInputFiles(await jpegMitGps(page));
    const leiste = page.locator('.anhang');
    await leiste.getByText(/Bild · /).waitFor();
    assert.equal(b.aufrufe.upload.length, 0, 'Vorschau lädt nichts hoch');
    assert.equal(await page.getByRole('button', { name: 'Senden' }).isVisible(), true, 'Senden statt Mikrofon');
    await page.locator('.eingabe__feld').fill('Schau mal, Sonnenuntergang');
    await foto(page, 'dateien-vorschau');
    await page.getByRole('button', { name: 'Senden' }).click();
    await warteBis(() => b.aufrufe.upload.length === 1, 'Upload');
    const up = b.aufrufe.upload[0];
    assert.ok(up.pfad.startsWith(`${NOAH.id}/c-allgemein/`) && /\.(webp|jpg)$/.test(up.pfad), up.pfad);
    assert.match(up.mime, /^image\/(webp|jpeg)$/);
    const bytes = b.speicher.get(up.pfad).daten;
    assert.ok(!bytes.includes('GPSLatitude') && !bytes.includes('Exif'), 'EXIF/GPS ist entfernt');
    await warteBis(() => b.aufrufe.eingefuegt.length === 1, 'Nachricht eingefügt');
    const msg = b.aufrufe.eingefuegt.at(-1);
    assert.equal(msg.kind, 'image');
    assert.equal(msg.body, 'Schau mal, Sonnenuntergang');
    assert.equal(msg.attachment_name, 'urlaub.webp'.replace('webp', up.mime === 'image/webp' ? 'webp' : 'jpg'));
    const bild = verlauf(page).locator('.medium--bild img').last();
    await warteBis(() => bild.evaluate((n) => n.complete && n.naturalWidth > 0), 'Bild geladen');
    const [w, h] = await bild.evaluate((n) => [n.naturalWidth, n.naturalHeight]);
    assert.ok(Math.max(w, h) <= 1600 && Math.max(w, h) >= 1500, `verkleinert auf ≤1600 px (${w}×${h})`);
    assert.ok(Math.abs(w / h - 1.5) < 0.02, 'Seitenverhältnis bleibt');
    await verlauf(page).getByText('Schau mal, Sonnenuntergang').waitFor();
    assert.equal(await page.locator('.anhang').isVisible(), false, 'Vorschau-Leiste ist weg');
    assert.equal(await page.locator('.eingabe__feld').inputValue(), '');
    await foto(page, 'dateien-bild');
    ok('Bild: Vorschau, EXIF/GPS entfernt, auf 1600 px verkleinert, Bildunterschrift, Anzeige');

    // Großansicht
    const oeffner = verlauf(page).locator('.medium--bild').last();
    await oeffner.focus();
    await oeffner.click();
    const dlg = page.getByRole('dialog', { name: /^Bild: / });
    await dlg.waitFor();
    await warteBis(() => dlg.locator('img').evaluate((n) => n.complete && n.naturalWidth > 0), 'Großansicht lädt');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Schließen', 'Fokus im Fenster');
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    assert.ok(await dlg.evaluate((n) => n.contains(document.activeElement)), 'Fokusfalle');
    await foto(page, 'dateien-gross');
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    ok('Großansicht: Esc schließt, Fokus bleibt im Fenster');
    assert.deepEqual(csp(probleme), [], 'keine CSP-Verstöße');
    await ctx.close();
  }

  // 2) Video und Datei, Prüfungen, Abbrechen, Löschen
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await kanal(page);
    // zu großes Video und falscher Typ: abgelehnt, nichts hochgeladen
    await wahl(page).setInputFiles({ name: 'riesig.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(26 * 1024 * 1024, 1) });
    await page.locator('.toast', { hasText: 'zu groß' }).waitFor();
    await wahl(page).setInputFiles({ name: 'virus.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') });
    await page.locator('.toast', { hasText: 'Dateityp' }).waitFor();
    assert.equal(b.aufrufe.upload.length, 0);
    assert.equal(await page.locator('.anhang').isVisible(), false);
    ok('Zu großes Video und falscher Dateityp werden vor dem Hochladen abgelehnt');

    // Abbrechen (X) vor dem Senden
    await wahl(page).setInputFiles(pdf);
    await page.locator('.anhang').getByText('Hausaufgaben Mathe.pdf').waitFor();
    await page.getByRole('button', { name: 'Anhang entfernen' }).click();
    await page.locator('.anhang').waitFor({ state: 'hidden' });
    assert.equal(b.aufrufe.upload.length, 0);
    ok('Anhang vor dem Senden entfernen: nichts hochgeladen');

    // Datei senden → Karte, Herunterladen
    await wahl(page).setInputFiles(pdf);
    await page.locator('.anhang').getByText(/Datei · /).waitFor();
    await page.getByRole('button', { name: 'Senden' }).click();
    const karte = verlauf(page).locator('.datei').last();
    await karte.waitFor();
    assert.match(await karte.textContent(), /Hausaufgaben Mathe\.pdf/);
    assert.match(await karte.textContent(), /PDF · \d+ (KB|B)/);
    const [download] = await Promise.all([page.waitForEvent('download'), karte.getByRole('button', { name: /herunterladen/ }).click()]);
    assert.equal(download.suggestedFilename(), 'Hausaufgaben Mathe.pdf');
    await foto(page, 'dateien-datei');
    ok('Datei: Karte mit Name, Typ und Größe, Herunterladen mit richtigem Namen');

    // Video senden → Player
    await wahl(page).setInputFiles(await webmVideo(page));
    await page.locator('.anhang').getByText(/Video · /).waitFor();
    await page.getByRole('button', { name: 'Senden' }).click();
    const video = verlauf(page).locator('video').last();
    await video.waitFor();
    await warteBis(() => b.aufrufe.eingefuegt.at(-1)?.attachment_mime === 'video/webm', 'Video eingefügt');
    await warteBis(() => video.evaluate((v) => v.readyState >= 1 && v.videoWidth > 0), 'Video-Metadaten');
    assert.equal(b.aufrufe.eingefuegt.at(-1).kind, 'file');
    assert.equal(b.aufrufe.eingefuegt.at(-1).attachment_mime, 'video/webm');
    assert.equal(await video.evaluate((v) => v.autoplay), false, 'spielt nicht von selbst');
    await foto(page, 'dateien-video');
    ok('Video: Player mit Steuerung, lädt Metadaten, startet nicht von selbst');

    // Hochkant-Video bleibt hochkant (nicht ins 16:9-Querformat gepresst), Querformat bleibt quer
    assert.equal(await video.locator('xpath=..').evaluate((k) => k.classList.contains('medium--hoch')), false, 'Querformat-Video nicht hoch');
    await wahl(page).setInputFiles(await webmVideo(page, true));
    await page.locator('.anhang').getByText(/Video · /).waitFor();
    await page.getByRole('button', { name: 'Senden' }).click();
    await warteBis(() => b.aufrufe.eingefuegt.at(-1)?.attachment_name === 'hoch.webm', 'Hochkant-Video eingefügt');
    const hoch = verlauf(page).locator('.medium--video').last();
    await warteBis(() => hoch.evaluate((k) => k.classList.contains('medium--hoch')), 'Hochkant erkannt');
    const mass = await hoch.boundingBox();
    assert.ok(mass.height > mass.width, `Hochkant-Rahmen: ${mass.width}x${mass.height}`);
    ok('Hochkant-Video wird hochkant angezeigt');

    // Löschen entfernt auch die Datei im Speicher
    const vorher = [...b.speicher.keys()].length;
    await verlauf(page).locator('.datei__text strong').last().click();
    await page.getByRole('dialog').getByRole('button', { name: /Löschen/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
    await warteBis(() => b.speicher.size === vorher - 1, 'Datei im Speicher gelöscht');
    await verlauf(page).getByText('Diese Nachricht wurde gelöscht.').first().waitFor();
    ok('Löschen entfernt Nachricht und Datei im Speicher');
    await ctx.close();
  }

  // 3) Einfügen und Ziehen; Upload verweigert (stumm)
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true });
    await kanal(page);
    await page.evaluate(() => {
      const f = new File([new Uint8Array([1, 2, 3])], 'notiz.txt', { type: 'text/plain' });
      const dt = new DataTransfer(); dt.items.add(f);
      document.querySelector('.eingabe__feld').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.locator('.anhang').getByText('notiz.txt').waitFor();
    ok('Einfügen aus der Zwischenablage legt einen Anhang an');
    await page.getByRole('button', { name: 'Anhang entfernen' }).click();
    await page.evaluate(() => {
      const f = new File([new Uint8Array([4, 5, 6])], 'gezogen.txt', { type: 'text/plain' });
      const dt = new DataTransfer(); dt.items.add(f);
      const ziel = document.querySelector('.chat');
      ziel.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      ziel.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.locator('.anhang').getByText('gezogen.txt').waitFor();
    ok('Ziehen auf den Chat legt einen Anhang an');

    b.uploadFehler = 403;
    await page.getByRole('button', { name: 'Senden' }).click();
    await page.locator('.toast', { hasText: 'darfst du hier nicht' }).waitFor();
    assert.equal(b.aufrufe.eingefuegt.filter((m) => m.kind === 'file').length, 0, 'keine Nachricht ohne Datei');
    await page.locator('.anhang').getByText('gezogen.txt').waitFor();
    ok('Upload verweigert: Meldung, keine Nachricht, Anhang bleibt zum erneuten Versuch');
    await ctx.close();
  }
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 6).join('\n') ?? e.message);
}
if (!fehler) console.log('\nALLE DATEIEN-TESTS BESTANDEN');
await beenden(fehler);
