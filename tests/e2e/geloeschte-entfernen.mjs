// Ende-zu-Ende-Test: gelöschte Nachrichten für alle entfernen (Migration 0036). Autor/Autorin und Moderation sehen „Für alle entfernen“
// am Platzhalter; fremde Mitglieder nicht. Entfernen nimmt die Zeile aus dem Kanal (auch bei anderen live).
// Start: node tests/e2e/geloeschte-entfernen.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const weg = (id, von, text) => ({ id, channel_id: 'c-allgemein', author_id: von.id, kind: 'text', body: null, reply_to: null, created_at: new Date(Date.now() - 8000).toISOString(), edited_at: null, deleted_at: new Date().toISOString(), deleted_by: von.id, payload: null, _text: text });
let fehler = 0;
try {
  // ---- Mitglied: nur der eigene Platzhalter hat den Knopf
  {
    const b = daten();
    b.nachrichten.push(weg('m-eigen', NOAH), weg('m-fremd', LENA));
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await page.locator('.blase__text--geloescht').first().waitFor();
    assert.equal(await page.locator('.blase__text--geloescht').count(), 2, 'zwei Platzhalter');
    assert.equal(await page.getByRole('button', { name: 'Gelöschte Nachricht für alle entfernen' }).count(), 1, 'nur beim eigenen');
    await foto(page, 'geloeschte-entfernen');
    await page.getByRole('button', { name: 'Gelöschte Nachricht für alle entfernen' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.blase__text--geloescht').length === 1);
    assert.deepEqual(b.aufrufe.nachrichtEntfernt, ['m-eigen']);
    assert.equal(b.nachrichten.some((m) => m.id === 'm-eigen'), false, 'in der Datenbank weg');
    ok('Mitglied: entfernt den eigenen Platzhalter, fremde haben keinen Knopf');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // ---- Admin: darf jeden Platzhalter entfernen
  {
    const b = daten(EMANUEL);
    b.nachrichten.push(weg('m-a', LENA), weg('m-b', NOAH));
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await page.locator('.blase__text--geloescht').first().waitFor();
    const knoepfe = page.getByRole('button', { name: 'Gelöschte Nachricht für alle entfernen' });
    assert.equal(await knoepfe.count(), 2, 'Admin sieht bei beiden den Knopf');
    await knoepfe.first().click();
    await knoepfe.first().click();
    await page.waitForFunction(() => document.querySelectorAll('.blase__text--geloescht').length === 0);
    assert.equal(b.aufrufe.nachrichtEntfernt.length, 2);
    ok('Admin: entfernt fremde Platzhalter');
    await ctx.close();
  }
  console.log('\nALLE GELÖSCHTE-ENTFERNEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
