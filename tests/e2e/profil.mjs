// Ende-zu-Ende-Test: Profilbild ändern, Spiel-Anzeige (Presence), Menüs zum Schließen ziehen,
// Antworten (Faden) unter Ankündigungen, feste Mitgliederspalte.
// Start: node tests/e2e/profil.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';
import { PRESENCE_TOPIC } from './fake-supabase.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const blatt = (page) => page.getByRole('dialog');
const kontoOeffnen = async (page) => { await page.getByRole('button', { name: 'Mein Konto' }).click(); await blatt(page).waitFor(); };
const einstOeffnen = async (page) => { await page.getByRole('button', { name: 'Einstellungen', exact: true }).click(); await blatt(page).waitFor(); };
const kontoSchliessen = async (page) => { await page.keyboard.press('Escape'); await blatt(page).waitFor({ state: 'detached' }); };
const mitglied = (page, name) => page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${name}`) });

/** Ein echtes, nicht-quadratisches PNG (60×30) – im Browser gezeichnet. */
async function testBild(page, breite = 60, hoehe = 30) {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#e04040'; g.fillRect(0, 0, w / 2, h); g.fillStyle = '#4060e0'; g.fillRect(w / 2, 0, w / 2, h);
    return c.toDataURL('image/png').split(',')[1];
  }, [breite, hoehe]);
  return { name: 'bild.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
const avatarDateien = (b) => [...b.speicher.keys()].filter((k) => k.startsWith('avatars:'));

try {
  // 1) Profilbild: Vorschau, Verwerfen, Speichern, Wechseln (alte Datei weg), Entfernen
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await kontoOeffnen(page);
    await foto(page, 'profil-konto');
    const dlg = blatt(page);
    assert.equal(await dlg.getByRole('button', { name: 'Entfernen' }).count(), 0, 'ohne Bild kein "Entfernen"');
    const eingabe = dlg.locator('input[type=file][accept="image/*"]'); // das Profilbild (das Namensschild hat eine zweite Eingabe)

    await eingabe.setInputFiles(await testBild(page));
    await dlg.getByRole('button', { name: 'Übernehmen' }).waitFor();
    const vorschau = dlg.locator('.profil__bild img.avatar__bild');
    assert.match(await vorschau.getAttribute('src'), /^blob:/, 'Vorschau ist lokal (noch nichts hochgeladen)');
    assert.equal(b.aufrufe.avatarUpload.length, 0);
    await foto(page, 'profil-vorschau');
    await dlg.getByRole('button', { name: 'Verwerfen' }).click();
    await dlg.getByRole('button', { name: 'Bild ändern', exact: true }).waitFor();
    assert.equal(b.aufrufe.avatarUpload.length, 0, 'Verwerfen lädt nichts hoch');
    ok('Bild wählen → Vorschau → Verwerfen (nichts hochgeladen)');

    await eingabe.setInputFiles(await testBild(page));
    await dlg.getByRole('button', { name: 'Übernehmen' }).click();
    await dlg.getByRole('button', { name: 'Entfernen' }).waitFor();
    assert.equal(b.aufrufe.avatarUpload.length, 1);
    const up = b.aufrufe.avatarUpload[0];
    assert.ok(up.pfad.startsWith(`${NOAH.id}/`) && /\.(webp|jpg)$/.test(up.pfad), `Pfad im eigenen Ordner: ${up.pfad}`);
    assert.match(up.mime, /^image\/(webp|jpeg)/);
    assert.ok(up.size > 0 && up.size < 262144, `klein genug: ${up.size}`);
    assert.equal(b.leute.find((p) => p.id === NOAH.id).avatar_path, up.pfad, 'Pfad im Profil gespeichert');
    // Das Bild ist 256×256 und im Konto-Feld sichtbar
    const nutzerBild = page.locator('.nutzer .avatar__bild');
    await nutzerBild.waitFor();
    await warteBis(() => nutzerBild.evaluate((i) => i.complete && i.naturalWidth === 256 && i.naturalHeight === 256), 'Profilbild geladen (256×256)');
    assert.match(await nutzerBild.getAttribute('src'), /\/storage\/v1\/object\/public\/avatars\//);
    await foto(page, 'profil-mit-bild');
    ok('Hochladen: zugeschnitten auf 256×256, eigener Ordner, Pfad gespeichert, überall sichtbar');

    // Wechseln: neues Bild, das alte wird gelöscht
    const alt = up.pfad;
    await eingabe.setInputFiles(await testBild(page, 30, 60));
    await dlg.getByRole('button', { name: 'Übernehmen' }).click();
    await warteBis(() => b.aufrufe.avatarUpload.length === 2 && b.leute.find((p) => p.id === NOAH.id).avatar_path !== alt, 'neues Bild gesetzt');
    await warteBis(() => avatarDateien(b).length === 1, 'altes Bild aufgeräumt');
    assert.ok(b.aufrufe.avatarEntfernt.includes(alt));
    ok('Wechseln: neue Datei, alte wird entfernt');

    // Entfernen
    await dlg.getByRole('button', { name: 'Entfernen' }).click();
    await dlg.getByRole('button', { name: 'Bild ändern', exact: true }).waitFor();
    await warteBis(async () => (await page.locator('.nutzer .avatar__bild').count()) === 0, 'Bild verschwindet');
    assert.equal(b.leute.find((p) => p.id === NOAH.id).avatar_path, null);
    await warteBis(() => avatarDateien(b).length === 0, 'Datei gelöscht');
    ok('Entfernen: Pfad leer, Datei gelöscht, Anfangsbuchstabe zurück');

    // Fehlerfälle
    await eingabe.setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('kein Bild') });
    await dlg.getByRole('alert').filter({ hasText: 'kein Bild' }).waitFor();
    b.uploadFehler = 500;
    await eingabe.setInputFiles(await testBild(page));
    await dlg.getByRole('button', { name: 'Übernehmen' }).click();
    await dlg.getByRole('alert').filter({ hasText: 'hochgeladen' }).waitFor();
    assert.equal(b.leute.find((p) => p.id === NOAH.id).avatar_path, null, 'Upload gescheitert → Profil unverändert');
    b.uploadFehler = null;
    b.profilFehler = true;
    await dlg.getByRole('button', { name: 'Übernehmen' }).click();
    await dlg.getByRole('alert').filter({ hasText: 'Speichern' }).waitFor();
    await warteBis(() => avatarDateien(b).length === 0, 'Datei nach gescheitertem Speichern wieder entfernt');
    b.profilFehler = false;
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Fehler: kein Bild, Upload scheitert, Speichern scheitert (Datei wird zurückgenommen)');
    await ctx.close();
  }

  // 2) Fremde Profilbilder erscheinen live in Verlauf und Mitgliederliste
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    const lena = v.locator(`.avatar[data-avatar-id="${LENA.id}"]`).first();
    assert.equal(await lena.locator('.avatar__bild').count(), 0, 'erst nur Anfangsbuchstabe');
    // 1×1-PNG als Datei von Lena
    const pfad = `${LENA.id}/${randomUUID()}.webp`;
    b.speicher.set(`avatars:${pfad}`, { daten: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), mime: 'image/png' });
    b.profilAendern(LENA.id, { avatar_path: pfad });
    await lena.locator('.avatar__bild').waitFor();
    assert.match(await lena.locator('.avatar__bild').getAttribute('src'), new RegExp(pfad.replace('.', '\\.')));
    b.profilAendern(LENA.id, { avatar_path: null });
    await warteBis(async () => (await lena.locator('.avatar__bild').count()) === 0, 'Bild verschwindet wieder');
    ok('Profilbild einer anderen Person erscheint und verschwindet live');
    await ctx.close();
  }

  // 3) Spiel-Anzeige: Desktop-Brücke und Ereignis, Presence-Nutzlast, Freigabe, Unsichtbar, fremde Daten werden bereinigt
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b, {
      vorStart: ({ page: p }) => p.addInitScript(() => {
        window.klassentalkDesktop = { beiSpielWechsel: (rueckruf) => { window.__spiel = rueckruf; return () => {}; } };
      }),
    });
    const spuren = () => b.aufrufe.track.filter((t) => t.art === 'track');
    await warteBis(() => spuren().length >= 1, 'erste Presence');
    assert.deepEqual(spuren().at(-1).payload, { da: true });
    const nutzer = page.locator('.nutzer');
    assert.match(await nutzer.innerText(), /Online/);

    // Weg 1: Brücke der Desktop-App
    await page.evaluate(() => window.__spiel({ name: 'Celeste' }));
    await warteBis(() => JSON.stringify(spuren().at(-1).payload.akt) === JSON.stringify({ art: 'spielt', name: 'Celeste' }), 'Presence trägt das Spiel');
    await warteBis(async () => /Spielt Celeste/.test(await nutzer.innerText()), 'Nutzer-Leiste zeigt das Spiel');
    assert.deepEqual(b.aufrufe.profil, [], 'das Spiel wird nirgends gespeichert');
    // Weg 2: Ereignis (zum Ausprobieren in der Konsole)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('klassentalk:spiel', { detail: { name: 'Minecraft' } })));
    await warteBis(async () => /Spielt Minecraft/.test(await nutzer.innerText()), 'Ereignis wird erkannt');
    await foto(page, 'profil-spiel-liste');
    ok('Spiel kommt über Brücke und Ereignis, reist nur in der Presence, nichts in der Datenbank');

    // Mitgliederliste: ich und andere
    await page.getByRole('link', { name: /allgemein/ }).click();
    await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
    await mitglied(page, 'Noah \\(du\\), Spielt Minecraft').waitFor();
    b.praesenzSetzen(PRESENCE_TOPIC, LENA.id, { da: true, akt: { art: 'spielt', name: 'Factorio' } });
    await mitglied(page, 'Lena, Spielt Factorio').waitFor();
    await foto(page, 'profil-spiel-mitglieder');
    // Fremde Daten: Steuerzeichen/zu lang/falsche Form werden bereinigt bzw. ignoriert
    b.praesenzSetzen(PRESENCE_TOPIC, EMANUEL.id, { da: true, akt: { art: 'spielt', name: `‮  Bö\nse ${'x'.repeat(200)}` } });
    await warteBis(async () => (await mitglied(page, 'Emanuel, Spielt').count()) === 1, 'Emanuel spielt etwas');
    const label = await mitglied(page, 'Emanuel').getAttribute('aria-label');
    assert.ok(!/[‮\n]/.test(label), 'keine Steuerzeichen');
    assert.ok(label.length < 110, `Name gekürzt (${label.length})`);
    b.praesenzSetzen(PRESENCE_TOPIC, EMANUEL.id, { da: true, akt: 'Hack' });
    await mitglied(page, 'Emanuel, Online').waitFor();
    b.praesenzSetzen(PRESENCE_TOPIC, EMANUEL.id, { da: true, akt: { art: 'anderes', name: 'X' } });
    await mitglied(page, 'Emanuel, Online').waitFor();
    b.praesenzSetzen(PRESENCE_TOPIC, EMANUEL.id, { da: true, akt: { art: 'spielt', name: 123 } });
    await mitglied(page, 'Emanuel, Online').waitFor();
    ok('Fremde Spiel-Daten werden bereinigt (Länge, Steuerzeichen) oder ignoriert');
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });

    // Freigabe aus: Nutzlast ohne Spiel, Anzeige weg
    await page.getByRole('link', { name: 'Zurück zu den Kanälen' }).click();
    await einstOeffnen(page);
    const schalter = blatt(page).getByRole('switch', { name: /Spiel anzeigen/ });
    await warteBis(async () => /Spielt Minecraft/.test(await blatt(page).locator('.profil__jetzt').innerText()), 'Konto zeigt "Gerade: Spielt …"');
    await schalter.click();
    await warteBis(() => b.leute.find((p) => p.id === NOAH.id).share_activity === false, 'share_activity gespeichert');
    await warteBis(() => spuren().at(-1).payload.akt === undefined, 'Presence ohne Spiel');
    await kontoSchliessen(page);
    await warteBis(async () => !/Spielt/.test(await nutzer.innerText()), 'Anzeige weg');
    await einstOeffnen(page);
    await schalter.click();
    await warteBis(() => spuren().at(-1).payload.akt?.name === 'Minecraft', 'wieder erlaubt → Spiel wieder in der Presence');
    await kontoSchliessen(page);
    await kontoOeffnen(page); // Status liegt im Konto-Blatt
    // Unsichtbar: gar keine Presence → kein Spiel
    await blatt(page).getByRole('radio', { name: 'Unsichtbar' }).click();
    await warteBis(() => !b.praesenzSchluessel().includes(NOAH.id), 'Unsichtbar meldet sich ab');
    await kontoSchliessen(page);
    assert.ok(!/Spielt/.test(await nutzer.innerText()), 'Unsichtbar zeigt kein Spiel');
    // Spiel beendet
    await page.evaluate(() => window.__spiel(null));
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Freigabe aus/an, Unsichtbar und Spiel beenden verhalten sich richtig');
    await ctx.close();
  }

  // 4) Menüs: am Griff nach unten ziehen schließt, kurzes Ziehen federt zurück
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await kontoOeffnen(page);
    const griff = blatt(page).locator('.blatt__griff');
    const r = await griff.boundingBox();
    const x = r.x + r.width / 2; const y = r.y + r.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 40, { steps: 4 });
    const versatz = await blatt(page).locator('.profil-huelle').first().evaluate((n) => (parseFloat(getComputedStyle(n).translate.split(' ')[1]) || 0));
    assert.ok(versatz > 20, `Menü folgt dem Finger (${versatz})`);
    await page.waitForTimeout(600); // langsam gezogen: kein Wisch
    await page.mouse.up();
    await warteBis(async () => (await blatt(page).locator('.profil-huelle').first().evaluate((n) => (parseFloat(getComputedStyle(n).translate.split(' ')[1]) || 0))) === 0, 'federt zurück');
    assert.equal(await blatt(page).count(), 1, 'zu kurz → bleibt offen');
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 220, { steps: 8 }); await page.mouse.up();
    await blatt(page).waitFor({ state: 'detached' });
    // Nachrichten öffnen kein Blatt mehr, sondern das Menü über der Nachricht (ui-reaktionen.js); Tippen daneben schließt es
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Ich auch, bin um 15 Uhr da.' }).click();
    await page.locator('.rmenue').waitFor();
    await page.mouse.click(5, 5);
    await page.locator('.rmenue').waitFor({ state: 'detached' });
    ok('Menü-Griff: nach unten ziehen schließt, kurz ziehen federt zurück; Nachrichten-Menü schließt mit Tippen daneben');
    await ctx.close();
  }

  // 5) Antworten (Faden) unter Ankündigungen
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await page.getByRole('link', { name: /ankündigungen/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Willkommen bei KlassenTalk+' }).waitFor();
    const gesperrt = page.locator('.eingabe__gesperrt');
    assert.match(await gesperrt.innerText(), /Unter jeder Ankündigung kannst du antworten/);
    const parent = b.nachrichten.find((m) => m.channel_id === 'c-ankündigungen');
    const faden = v.locator(`.faden[data-faden="${parent.id}"]`);
    const kopf = faden.locator('.faden__kopf');
    assert.equal(await kopf.getAttribute('aria-expanded'), 'false');
    await kopf.click();
    const feld = faden.getByRole('textbox', { name: /antworten/i });
    await feld.waitFor();
    await foto(page, 'faden-offen');
    await feld.fill('Danke, bin dabei!');
    await faden.getByRole('button', { name: 'Antwort senden' }).click();
    await faden.locator('.antwort', { hasText: 'Danke, bin dabei!' }).waitFor();
    assert.equal(await feld.inputValue(), '', 'Feld leer nach dem Senden');
    assert.equal(await kopf.innerText().then((t) => t.trim()), '1 Antwort');
    const gesendet = b.aufrufe.eingefuegt.at(-1);
    assert.equal(gesendet.reply_to, parent.id);
    assert.equal(gesendet.kind, 'text');
    assert.equal(await v.locator('.nachricht').count(), 1, 'Antwort steht im Faden, nicht im Verlauf');
    await foto(page, 'faden-antwort');
    ok('Mitglied antwortet unter einer Ankündigung (Faden), Verlauf bleibt unverändert');

    // Fremde Antwort live; ein halb geschriebener Text bleibt samt Fokus erhalten
    await feld.click();
    await feld.pressSequentially('halb gesch');
    b.fremdeNachricht({ channel_id: 'c-ankündigungen', author_id: LENA.id, body: 'Ich komme auch!', reply_to: parent.id });
    await faden.locator('.antwort', { hasText: 'Ich komme auch!' }).waitFor();
    assert.equal(await kopf.innerText().then((t) => t.trim()), '2 Antworten');
    assert.equal(await faden.getByRole('textbox', { name: /antworten/i }).inputValue(), 'halb gesch', 'Entwurf bleibt');
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('faden__feld')), true, 'Fokus bleibt im Feld');
    await faden.getByRole('textbox', { name: /antworten/i }).fill('');

    // Eigene Antwort löschen (Tippen → Aktionsblatt)
    await faden.locator('.antwort', { hasText: 'Danke, bin dabei!' }).click();
    await blatt(page).getByRole('button', { name: /Löschen/ }).click();
    await blatt(page).getByRole('button', { name: 'Löschen' }).click();
    await faden.locator('.antwort', { hasText: 'Diese Nachricht wurde gelöscht.' }).waitFor();
    // Zuklappen
    await kopf.click();
    assert.equal(await faden.locator('.faden__inhalt').isHidden(), true);
    ok('Fremde Antwort live, Entwurf und Fokus bleiben, löschen, zuklappen');

    // Wischen nach rechts öffnet den Faden mit Eingabe
    const blase = v.locator('.blase', { hasText: 'Willkommen bei KlassenTalk+' });
    const bb = await blase.locator('.blase__text').first().boundingBox();
    await page.mouse.move(bb.x + 60, bb.y + 8); await page.mouse.down(); await page.mouse.move(bb.x + 220, bb.y + 8, { steps: 8 }); await page.mouse.up();
    await warteBis(async () => (await kopf.getAttribute('aria-expanded')) === 'true', 'Wischen öffnet den Faden');
    await warteBis(() => page.evaluate(() => document.activeElement?.classList.contains('faden__feld')), 'Eingabe ist fokussiert');
    ok('Nach rechts wischen öffnet die Antwort-Eingabe');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }

  // 5b) Stummgeschaltet: Faden lesbar, aber keine Eingabe. Admin: schreibt weiter normal.
  {
    const b = daten();
    b.ich.muted_until = new Date(Date.now() + 3600_000).toISOString();
    const parent = b.nachrichten.find((m) => m.channel_id === 'c-ankündigungen');
    b.fremdeNachricht({ channel_id: 'c-ankündigungen', author_id: LENA.id, body: 'Schon dabei', reply_to: parent.id });
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /ankündigungen/ }).click();
    const faden = verlauf(page).locator(`.faden[data-faden="${parent.id}"]`);
    await faden.locator('.faden__kopf').click();
    await faden.locator('.antwort', { hasText: 'Schon dabei' }).waitFor();
    assert.equal(await faden.getByRole('textbox').count(), 0, 'stumm: keine Antwort-Eingabe');
    assert.doesNotMatch(await page.locator('.eingabe__gesperrt').innerText(), /kannst du antworten/);
    await ctx.close();

    const b2 = daten(EMANUEL);
    const o = await oeffnen(b2);
    await o.page.getByRole('link', { name: /ankündigungen/ }).click();
    await o.page.getByRole('textbox', { name: 'Nachricht schreiben' }).waitFor();
    const p2 = b2.nachrichten.find((m) => m.channel_id === 'c-ankündigungen');
    await verlauf(o.page).locator(`.faden[data-faden="${p2.id}"] .faden__kopf`).click();
    await verlauf(o.page).locator(`.faden[data-faden="${p2.id}"]`).getByRole('textbox').fill('Antwort vom Admin');
    await verlauf(o.page).locator(`.faden[data-faden="${p2.id}"]`).getByRole('button', { name: 'Antwort senden' }).click();
    await verlauf(o.page).locator('.antwort', { hasText: 'Antwort vom Admin' }).waitFor();
    ok('Stumm: Faden nur lesbar · Admin: Hauptfeld und Faden');
    await o.ctx.close();
  }

  // 6) Sehr breit: Mitgliederspalte fest sichtbar, zeigt Spiele; Profilkopf im Dunkeln
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true, dunkel: true });
    await page.setViewportSize({ width: 1320, height: 800 });
    await page.getByRole('link', { name: /allgemein/ }).waitFor();
    const spalte = page.getByRole('complementary', { name: 'Mitglieder' });
    await spalte.waitFor();
    b.praesenzSetzen(PRESENCE_TOPIC, LENA.id, { da: true, akt: { art: 'spielt', name: 'Factorio' } });
    await spalte.getByRole('button', { name: /^Lena, Spielt Factorio/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Mitglieder anzeigen' }).count(), 0, 'Knopf nur, wenn die Spalte fehlt');
    await foto(page, 'profil-sehr-breit');
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.getByRole('button', { name: 'Mitglieder anzeigen' }).waitFor();
    ok('Sehr breit: feste Mitgliederspalte mit Spiel-Anzeige, darunter wieder der Knopf');
    await ctx.close();
  }
  console.log('\nALLE PROFIL-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 10).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
