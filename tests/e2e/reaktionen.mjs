// Ende-zu-Ende-Test: Reaktionen wie bei WhatsApp. Gedrückt halten (Handy) bzw. klicken (Maus) öffnet über der Nachricht
// eine Emoji-Leiste und darunter die Aktionen; Reaktionen stehen als Chips unter der Nachricht, eine je Person.
// Start: node tests/e2e/reaktionen.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};

try {
  // 1) Handy: gedrückt halten → Emoji-Leiste über der Nachricht, Aktionen darunter
  {
    const b = daten();
    b.reaktionen.push({ message_id: 'm-6', user_id: LENA.id, emoji: '❤️', created_at: new Date().toISOString() });
    const { ctx, page, probleme } = await oeffnen(b, { dunkel: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    const blase = verlauf(page).locator('.nachricht[data-id="m-6"] .blase');
    const chip = (emoji) => blase.locator('.reaktion', { hasText: emoji });
    await chip('❤️').waitFor();
    assert.match(await chip('❤️').getAttribute('aria-label'), /❤️ 1: Lena/);
    ok('Geladene Reaktion steht als Chip unter der Nachricht');

    const box = await blase.locator('.blase__text').boundingBox();
    const punkt = { pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: box.x + 20, clientY: box.y + 5, bubbles: true };
    // Gedrückthalten wie ein echter Finger: pointerdown, warten, pointerup und der Klick, den das Handy danach schickt (wird geschluckt)
    const halten = async () => {
      const t = blase.locator('.blase__text');
      await t.dispatchEvent('pointerdown', punkt);
      await page.waitForTimeout(650);
      await t.dispatchEvent('pointerup', punkt);
      await t.dispatchEvent('click', { bubbles: true });
    };
    await halten();
    const menue = page.getByRole('dialog', { name: 'Reagieren und Aktionen' });
    await menue.waitFor();
    const leiste = menue.getByRole('group', { name: 'Reagieren' });
    await leiste.getByRole('button', { name: 'Mit 👍 reagieren' }).waitFor();
    assert.equal(await page.locator('.blatt').count(), 0, 'kein Blatt von unten');
    const yLeiste = (await leiste.boundingBox()).y, yKopie = (await page.locator('.rmenue__kopie').boundingBox()).y, yKarte = (await menue.getByRole('group', { name: 'Aktionen' }).boundingBox()).y;
    assert.ok(yLeiste < yKopie && yKopie < yKarte, `Leiste über, Aktionen unter der Nachricht (${yLeiste} < ${yKopie} < ${yKarte})`);
    await menue.getByRole('button', { name: 'Antworten' }).waitFor();
    await page.waitForTimeout(400);
    await foto(page, 'reaktionen-menue');
    ok('Gedrückt halten: Emojis über der Nachricht, Aktionen darunter (kein Blatt)');

    await leiste.getByRole('button', { name: 'Mit 👍 reagieren' }).click();
    await menue.waitFor({ state: 'detached' });
    await chip('👍').waitFor();
    assert.equal(await chip('👍').getAttribute('aria-pressed'), 'true');
    await warteBis(() => b.reaktionen.some((r) => r.message_id === 'm-6' && r.user_id === NOAH.id && r.emoji === '👍'), 'gespeichert');
    ok('Emoji antippen: Reaktion gespeichert, Chip markiert');

    // anderes Emoji ersetzt meine Reaktion (eine je Person)
    await halten();
    await menue.getByRole('button', { name: '👍 – deine Reaktion, zurücknehmen' }).waitFor();
    await menue.getByRole('button', { name: 'Mit ❤️ reagieren' }).click();
    await chip('👍').waitFor({ state: 'detached' });
    await warteBis(async () => (await chip('❤️').textContent()) === '❤️2', '❤️ 2');
    assert.deepEqual(b.reaktionen.filter((r) => r.user_id === NOAH.id).map((r) => r.emoji), ['❤️'], 'nur eine Reaktion je Person');
    ok('Anderes Emoji ersetzt die eigene Reaktion');

    // Chip antippen nimmt zurück
    await chip('❤️').click();
    await warteBis(async () => (await chip('❤️').textContent()) === '❤️1', '❤️ 1');
    assert.equal(b.reaktionen.filter((r) => r.user_id === NOAH.id).length, 0);
    ok('Chip antippen nimmt die eigene Reaktion zurück');

    // live von anderen
    b.fremdReagiert('m-6', EMANUEL.id, '😂');
    await chip('😂').waitFor();
    b.fremdReagiert('m-6', EMANUEL.id, null);
    await chip('😂').waitFor({ state: 'detached' });
    ok('Reaktionen anderer kommen und gehen live');

    // alle Emojis über „+“: Blatt mit Suche und Kategorien
    await halten();
    await menue.getByRole('button', { name: 'Alle Emojis' }).click();
    await menue.waitFor({ state: 'detached' });
    const wahl = page.locator('.blatt--emoji');
    await wahl.getByRole('tablist', { name: 'Kategorien' }).waitFor();
    await wahl.locator('.emoji-wahl__emoji').nth(500).waitFor();
    assert.ok(await wahl.locator('.emoji-wahl__emoji').count() > 1500, 'alle Emojis da');
    await page.waitForTimeout(300);
    await foto(page, 'reaktionen-alle-emojis');
    await wahl.getByRole('searchbox', { name: 'Emoji suchen' }).fill('feuer');
    await wahl.getByRole('button', { name: /^🔥 / }).click();
    await wahl.waitFor({ state: 'detached' });
    await chip('🔥').waitFor();
    await warteBis(() => b.reaktionen.some((r) => r.user_id === NOAH.id && r.emoji === '🔥'), '🔥 gespeichert');
    ok('„+“ öffnet alle Emojis mit Suche; Wahl reagiert');
    await halten();
    await menue.getByRole('button', { name: 'Alle Emojis' }).click();
    await wahl.getByRole('region', { name: 'Zuletzt benutzt' }).getByRole('button', { name: /^🔥/ }).waitFor();
    ok('„Zuletzt benutzt“ merkt sich das Emoji');
    await page.keyboard.press('Escape');
    await wahl.waitFor({ state: 'detached' });
    await chip('🔥').click(); // zurücknehmen
    await chip('🔥').waitFor({ state: 'detached' });

    // einmal tippen (Finger, Safari meldet den Klick als „mouse“) öffnet nichts; doppelt tippen = Standardreaktion ❤️
    const t = blase.locator('.blase__text');
    const tipp = async () => {
      await t.dispatchEvent('pointerdown', punkt);
      await t.dispatchEvent('pointerup', punkt);
      await t.dispatchEvent('click', { bubbles: true, pointerType: 'mouse' });
    };
    await tipp();
    await page.waitForTimeout(500);
    assert.equal(await menue.count(), 0, 'einmal tippen öffnet kein Menü');
    ok('Einmal tippen öffnet auf dem Handy nichts');
    await tipp(); await page.waitForTimeout(120); await tipp();
    await warteBis(async () => (await chip('❤️').textContent()) === '❤️2', 'Doppeltippen ❤️');
    assert.equal(await chip('❤️').getAttribute('aria-pressed'), 'true');
    await page.waitForTimeout(500);
    assert.equal(await menue.count(), 0, 'Doppeltippen öffnet kein Menü');
    await tipp(); await page.waitForTimeout(120); await tipp();
    await warteBis(async () => (await chip('❤️').textContent()) === '❤️1', 'Doppeltippen nimmt zurück');
    ok('Doppeltippen reagiert mit der Standardreaktion, nochmal nimmt sie zurück');

    // Einstellungen → Bedienung: Standardreaktion 😂, Feedback aus
    await page.evaluate(() => { location.hash = '#/'; });
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const konto = page.getByRole('dialog', { name: 'Einstellungen' });
    await konto.getByRole('radiogroup', { name: 'Standardreaktion' }).getByRole('radio', { name: '😂' }).click();
    const schalter = konto.getByRole('switch', { name: /Spürbares Feedback/ });
    assert.equal(await schalter.isChecked(), true);
    await schalter.click();
    assert.equal(await page.evaluate(() => [localStorage.getItem('kf_standard_reaktion'), localStorage.getItem('kf_haptik')].join()), '😂,aus');
    await page.keyboard.press('Escape');
    await konto.waitFor({ state: 'detached' });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await tipp(); await page.waitForTimeout(120); await tipp();
    await chip('😂').waitFor();
    ok('Einstellungen: Standardreaktion wählbar, Feedback abschaltbar');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }

  // 2) Maus und Tastatur (breit): Klick bzw. Enter öffnet das Menü, Escape schließt, Fokus kommt zurück
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    const blase = verlauf(page).locator('.nachricht[data-id="m-6"] .blase');
    await blase.locator('.blase__text').click();
    const menue = page.getByRole('dialog', { name: 'Reagieren und Aktionen' });
    await menue.getByRole('button', { name: 'Mit 😂 reagieren' }).waitFor();
    await foto(page, 'reaktionen-breit');
    await page.keyboard.press('Escape');
    await menue.waitFor({ state: 'detached' });
    await blase.focus();
    await page.keyboard.press('Enter');
    await menue.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'rmenue__emoji', 'Fokus im Menü');
    await page.keyboard.press('Enter'); // erstes Emoji (👍)
    await blase.locator('.reaktion', { hasText: '👍' }).waitFor();
    ok('Maus/Tastatur: Klick oder Enter öffnet, Escape schließt, Enter reagiert');
    await blase.locator('.blase__text').dblclick();
    await blase.locator('.reaktion', { hasText: '❤️' }).waitFor();
    await page.waitForTimeout(450);
    assert.equal(await menue.count(), 0, 'Doppelklick öffnet kein Menü');
    ok('Maus: Doppelklick = Standardreaktion, ohne Menü');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // Wird die Nachricht während des Haltens neu gezeichnet (neue Nachricht, Lesebestätigung …), kommt trotzdem das neue Menü, nicht das alte Blatt
  {
    const { ctx, page } = await oeffnen(daten(), { dunkel: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    const blase = verlauf(page).locator('.nachricht[data-id="m-6"] .blase');
    await blase.waitFor();
    const box = await blase.locator('.blase__text').boundingBox();
    const punkt = { pointerType: 'touch', isPrimary: true, pointerId: 9, clientX: box.x + 20, clientY: box.y + 5, bubbles: true };
    await blase.locator('.blase__text').dispatchEvent('pointerdown', punkt);
    await page.evaluate(() => { const z = document.querySelector('.nachricht[data-id="m-6"]'); z.replaceWith(z.cloneNode(true)); }); // alte Blase weg, wie bei einem Neuzeichnen
    await page.waitForTimeout(650);
    await page.getByRole('dialog', { name: 'Reagieren und Aktionen' }).waitFor();
    assert.equal(await page.locator('.blatt').count(), 0, 'kein altes Blatt, wenn die Nachricht neu gezeichnet wurde');
    ok('Gedrückt halten + Nachricht wird währenddessen neu gezeichnet: neues Menü statt altem Blatt');
    await ctx.close();
  }
  console.log('\nALLE REAKTIONS-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
