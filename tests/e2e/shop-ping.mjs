// Ende-zu-Ende-Test: Gruppe @shop (Migration 0035) und Einführung. Einführung nur beim ersten Start mit Auswahl;
// derselbe Schalter in den Einstellungen; @shop erwähnt nur, wer eingeschaltet hat, und nur wenn ein Admin schreibt.
// Start: node tests/e2e/shop-ping.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const nachricht = (id, von, body) => ({ id, channel_id: 'c-allgemein', author_id: von.id, kind: 'text', body, reply_to: null, created_at: new Date(Date.now() - 4000).toISOString(), edited_at: null, deleted_at: null, payload: null });
const warte = async (page, f) => { for (let i = 0; i < 50 && !f(); i++) await page.waitForTimeout(100); };
let fehler = 0;
try {
  // ---- Einführung: erster Start, @shop wählen, „Los geht’s“
  {
    const b = daten();
    b.ich.einfuehrung = 0;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    const dlg = page.getByRole('dialog').filter({ hasText: 'Willkommen bei KlassenTalk+' });
    await dlg.waitFor();
    await foto(page, 'einfuehrung');
    await dlg.getByRole('switch', { name: /Shop-News/ }).click();
    await page.getByRole('button', { name: 'Los geht’s' }).click();
    await dlg.waitFor({ state: 'detached' });
    await warte(page, () => b.ich.einfuehrung === 1);
    assert.equal(b.ich.shop_ping, true, '@shop gespeichert');
    assert.equal(b.ich.einfuehrung, 1, 'Einführung als gesehen gespeichert');
    ok('Einführung: erscheint einmal, @shop wählbar, wird gespeichert');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // ---- Schließen ohne Auswahl zählt als gesehen, @shop bleibt aus
  {
    const b = daten();
    b.ich.einfuehrung = 0;
    const { ctx, page } = await oeffnen(b, { breit: true });
    const dlg = page.getByRole('dialog').filter({ hasText: 'Willkommen bei KlassenTalk+' });
    await dlg.waitFor();
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    await warte(page, () => b.ich.einfuehrung === 1);
    assert.equal(b.ich.einfuehrung, 1);
    assert.equal(b.ich.shop_ping, false);
    ok('Einführung wegdrücken = gesehen, @shop bleibt aus');
    await ctx.close();
  }
  // ---- Einstellungen: Schalter; Einführung kommt nicht nochmal
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true });
    assert.equal(await page.getByText('Willkommen bei KlassenTalk+').count(), 0, 'schon gesehen: keine Einführung');
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const einst = page.getByRole('dialog', { name: 'Einstellungen' });
    const schalter = einst.getByRole('switch', { name: /Shop-News/ });
    assert.equal(await schalter.isChecked(), false);
    await schalter.click();
    await warte(page, () => b.ich.shop_ping === true);
    assert.equal(b.ich.shop_ping, true);
    await schalter.click();
    await warte(page, () => b.ich.shop_ping === false);
    assert.equal(b.ich.shop_ping, false);
    ok('Einstellungen: @shop an und aus');
    await ctx.close();
  }
  // ---- Erwähnung: nur mit eingeschaltetem @shop und nur von Admins
  for (const [an, von, soll] of [[true, EMANUEL, true], [false, EMANUEL, false], [true, LENA, false]]) {
    const b = daten();
    b.ich.shop_ping = an;
    b.nachrichten.push(nachricht('m-shop', von, 'Neue Schilder: @shop schaut vorbei!'));
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    const blase = page.locator('.blase__text', { hasText: 'Neue Schilder' });
    await blase.waitFor();
    const ping = await blase.locator('.erwaehnung--ich').count();
    assert.equal(ping > 0, soll, `@shop von ${von.display_name}, eingeschaltet=${an}: Hervorhebung "mich"`);
    assert.equal(await page.locator('.nachricht--erwaehnt').count() > 0, soll, 'Nachricht als „erwähnt“ markiert');
    assert.equal(await blase.locator('.erwaehnung').count(), 1, '@shop ist immer als Gruppe sichtbar');
    await ctx.close();
  }
  ok('@shop erwähnt nur Abonnenten und nur, wenn ein Admin schreibt');
  console.log('\nALLE SHOP-PING-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
