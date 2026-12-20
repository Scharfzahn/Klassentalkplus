// Ende-zu-Ende-Test: Tags (Migration 0027) – Kürzel mit Symbol und Farbe neben dem Namen.
// Setzen in „Mein Konto“, Anzeige im Chat, in der Mitgliederliste, unten in der eigenen Leiste; Moderation entfernt unpassende Tags.
// Start: node tests/e2e/tags.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
try {
  // 1) Mitglied setzt seinen Tag; fremde Tags erscheinen im Chat und in der Liste
  {
    const b = daten();
    Object.assign(b.leute.find((p) => p.id === LENA.id), { tag: 'SHRD', tag_symbol: 'herz', tag_farbe: 'pink' });
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__kopf .tag-pille[aria-label="Tag SHRD"]').first().waitFor();
    ok('Fremder Tag steht im Chat neben dem Namen');

    await page.getByRole('button', { name: 'Mein Konto' }).click();
    const feld = page.getByLabel('Tag (2 bis 4 Zeichen)');
    await feld.fill('prme5');
    assert.equal(await feld.inputValue(), 'PRME', 'groß, höchstens 4 Zeichen');
    await page.getByRole('radiogroup', { name: 'Symbol' }).getByRole('radio', { name: 'Funke' }).click();
    await page.getByRole('radiogroup', { name: 'Farbe' }).getByRole('radio', { name: 'Gelb' }).click();
    await page.locator('.tag-wahl__vorschau .tag-pille[data-farbe="gelb"]', { hasText: 'PRME' }).waitFor();
    await foto(page, 'tags-konto');
    await page.getByRole('button', { name: 'Tag speichern' }).click();
    await page.getByText('Tag gespeichert.').waitFor();
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { tag: 'PRME', tag_symbol: 'funke', tag_farbe: 'gelb' });
    ok('Konto: Tag eingeben (groß, max. 4), Symbol und Farbe wählen, Vorschau, speichern');

    await page.keyboard.press('Escape');
    await page.locator('.schleier').waitFor({ state: 'detached' }); // Blatt ist ganz weg, bevor es unten wieder geöffnet wird
    await page.locator('.nutzer .tag-pille[aria-label="Tag PRME"]').waitFor();
    assert.doesNotMatch(await page.locator('.nutzer').innerText(), /null/, 'kein „null“ in der eigenen Leiste (ohne Namensschild)');
    await page.locator(`.mitglieder-spalte [data-person="${NOAH.id}"] .tag-pille[aria-label="Tag PRME"]`).waitFor({ state: 'attached' });
    await verlauf(page).locator('.nachricht--eigen .tag-pille[aria-label="Tag PRME"]').first().waitFor();
    await foto(page, 'tags-chat');
    ok('Eigener Tag erscheint sofort im Chat, in der Mitgliederliste und unten in der Leiste');

    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByLabel('Tag (2 bis 4 Zeichen)').fill('X');
    await page.getByRole('button', { name: 'Tag speichern' }).click();
    await page.getByText('Ein Tag hat 2 bis 4 Buchstaben oder Ziffern.').waitFor();
    await page.getByRole('button', { name: 'Tag ablegen' }).click();
    await page.getByText('Tag abgelegt.').waitFor();
    assert.equal(b.aufrufe.profil.at(-1).daten.tag, null);
    ok('Zu kurzer Tag wird abgelehnt, ablegen geht');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }

  // 2) Admin entfernt einen unpassenden Tag in der Verwaltung
  {
    const b = daten(EMANUEL);
    Object.assign(b.leute.find((p) => p.id === LENA.id), { tag: 'DOOF', tag_symbol: 'stern', tag_farbe: 'rot' });
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: /Verwaltung/ }).first().click();
    await page.getByRole('button', { name: /Lena, Mitglied/ }).click();
    await page.getByRole('button', { name: 'Tag entfernen' }).click();
    await page.getByRole('button', { name: 'Entfernen', exact: true }).click();
    await page.getByText('Tag entfernt.').waitFor();
    assert.deepEqual(b.aufrufe.tagWeg, [LENA.id]);
    assert.equal(b.leute.find((p) => p.id === LENA.id).tag, null);
    ok('Moderation/Admin: Tag einer Person entfernen (mit Rückfrage)');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE TAG-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
