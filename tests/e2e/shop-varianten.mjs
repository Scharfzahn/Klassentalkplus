// Ende-zu-Ende-Test: Shop-Varianten (Migration 0041). Gleiche Gruppe = EINE Karte mit Farbpunkten; in den Details wechselt man die Farbe,
// jede Variante wird einzeln gekauft. Admins legen Varianten an (Gruppe, Name, Farbe) und bearbeiten sie.
// Start: node tests/e2e/shop-varianten.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const ROT = 'e0000000-0000-4000-8000-000000000001', BLAU = 'e0000000-0000-4000-8000-000000000002', EINZEL = 'e0000000-0000-4000-8000-000000000003';
const jetzt = () => new Date().toISOString();
const shopDaten = (b) => b.shop.push(
  { id: ROT, name: 'Welle Rot', preis: 10, pfad: `shop/${ROT}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, gruppe: 'Welle', variante: 'Rot', variante_farbe: '#e03131', created_at: jetzt() },
  { id: BLAU, name: 'Welle Blau', preis: 12, pfad: `shop/${BLAU}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, gruppe: 'Welle', variante: 'Blau', variante_farbe: '#1c7ed6', created_at: jetzt() },
  { id: EINZEL, name: 'Meer', preis: 5, pfad: `shop/${EINZEL}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, created_at: jetzt() },
);
let fehler = 0;
try {
  // 1) Mitglied: zwei Varianten = eine Karte; Farbe wechseln, die zweite kaufen
  {
    const b = daten();
    shopDaten(b);
    b.auraKorrektur[NOAH.id] = 30;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Welle, 2 Varianten, ab 10 Aura/ }).waitFor();
    assert.equal(await shop.getByRole('listitem').count(), 2, 'Welle (2 Farben) + Meer = 2 Karten');
    assert.equal(await shop.locator('.shop2-karte__punkte .shop2-variante__punkt').count(), 2, 'zwei Farbpunkte');
    await foto(page, 'varianten-karte');
    ok('Zwei Farben desselben Artikels: eine Karte mit zwei Farbpunkten, „ab 10 Aura“');

    await shop.getByRole('listitem', { name: /^Welle/ }).click();
    const blatt = page.locator('.blatt').last();
    const farben = blatt.getByRole('radiogroup', { name: 'Variante' });
    await farben.getByRole('radio', { name: 'Rot', exact: true }).waitFor();
    assert.equal(await farben.getByRole('radio', { name: 'Rot' }).getAttribute('aria-checked'), 'true');
    await blatt.getByRole('heading', { name: 'Welle' }).waitFor();
    await blatt.getByRole('button', { name: 'Für 10 Aura kaufen' }).waitFor();
    await foto(page, 'varianten-details');
    await farben.getByRole('radio', { name: 'Blau' }).click();
    await blatt.getByRole('button', { name: 'Für 12 Aura kaufen' }).waitFor();
    assert.equal(await farben.getByRole('radio', { name: 'Blau' }).getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('.blatt').count(), 1, 'Farbwechsel öffnet kein neues Blatt');
    ok('Details: Farbe wechseln zeigt Preis und Kauf-Knopf der anderen Variante');

    await blatt.getByRole('button', { name: 'Für 12 Aura kaufen' }).click();
    await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
    await page.getByText('Gekauft und angelegt!').waitFor();
    assert.equal(b.auraKorrektur[NOAH.id], 18, 'nur die Blaue kostet 12');
    assert.equal(b.kaeufe.filter((k) => k.user_id === NOAH.id).length, 1);
    await shop.getByRole('listitem', { name: /^Welle, 2 Varianten, trägst du/ }).waitFor();
    ok('Eine Variante kaufen: nur sie wird bezahlt und getragen, die Karte zeigt „trägst du“');
    await shop.getByRole('listitem', { name: /^Welle/ }).click();
    const blatt2 = page.locator('.blatt').last();
    await blatt2.getByRole('radio', { name: 'Rot' }).click();
    await blatt2.getByRole('button', { name: 'Für 10 Aura kaufen' }).waitFor();
    ok('Die andere Farbe ist weiter kaufbar');
    await page.keyboard.press('Escape');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 2) Admin: Variante anlegen und bearbeiten
  {
    const b = daten(EMANUEL);
    shopDaten(b);
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Meer/ }).click();
    await page.getByRole('button', { name: /^Bearbeiten/ }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByLabel('Gruppe').fill('Welle');
    await blatt.getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Bitte einen Namen für die Variante').waitFor();
    await blatt.getByLabel('Name der Variante').fill('Grün');
    await blatt.getByLabel('Ohne Farbpunkt').uncheck();
    await blatt.getByLabel('Farbpunkt der Variante').fill('#2f9e44');
    await blatt.getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Gespeichert.').waitFor();
    const m = b.shop.find((x) => x.id === EINZEL);
    assert.deepEqual([m.gruppe, m.variante, m.variante_farbe], ['Welle', 'Grün', '#2f9e44']);
    await shop.getByRole('listitem', { name: /^Welle, 3 Varianten/ }).waitFor();
    assert.equal(await shop.getByRole('listitem').count(), 1, 'jetzt eine Karte mit drei Farben');
    ok('Admin: Artikel einer Gruppe zuordnen → erscheint als dritte Farbe der Karte');

    await shop.getByRole('listitem', { name: /^Welle/ }).click();
    await page.locator('.blatt').last().getByRole('radio', { name: 'Grün' }).click();
    await page.getByRole('button', { name: /^Bearbeiten/ }).click();
    const b2 = page.locator('.blatt').last();
    await b2.getByLabel('Gruppe').fill('');
    await b2.getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Gespeichert.').waitFor();
    const m2 = b.shop.find((x) => x.id === EINZEL);
    assert.deepEqual([m2.gruppe, m2.variante, m2.variante_farbe], [null, null, null]);
    await shop.getByRole('listitem', { name: /^Welle, 2 Varianten/ }).waitFor();
    ok('Admin: Gruppe leeren → Artikel ist wieder einzeln');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE SHOP-VARIANTEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
