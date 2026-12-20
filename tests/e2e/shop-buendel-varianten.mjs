// Ende-zu-Ende-Test: Bundles mit Varianten (Migration 0044). Liegen mehrere Farben desselben Artikels in einem Bundle, wählt der Käufer
// eine aus (der Bundle-Preis bleibt gleich); der Admin kann stattdessen einstellen, dass man alle bekommt.
// Start: node tests/e2e/shop-buendel-varianten.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const BLAU = 'a1000000-0000-4000-8000-000000000001', GRUEN = 'a1000000-0000-4000-8000-000000000002', UMHANG = 'a1000000-0000-4000-8000-000000000003', BU = 'a1000000-0000-4000-8000-0000000000b1';
const jetzt = () => new Date().toISOString();
const shopDaten = (b, alle = false) => {
  b.shop.push(
    { id: BLAU, name: 'Lichtschwert Blau', preis: 20, pfad: `shop/${BLAU}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, gruppe: 'Lichtschwert', variante: 'Blau', variante_farbe: '#1c7ed6', created_at: jetzt() },
    { id: GRUEN, name: 'Lichtschwert Grün', preis: 20, pfad: `shop/${GRUEN}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, gruppe: 'Lichtschwert', variante: 'Grün', variante_farbe: '#2f9e44', created_at: jetzt() },
    { id: UMHANG, name: 'Umhang', preis: 40, pfad: `shop/${UMHANG}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, created_at: jetzt() },
  );
  b.buendel.push({ id: BU, name: 'Jedi-Set', beschreibung: null, kategorie: 'Filme', preis: 40, aktiv: true, sichtbar_bis: null, position: 0, varianten_alle: alle, created_at: jetzt() });
  b.buendelArtikel.push({ buendel_id: BU, artikel_id: BLAU }, { buendel_id: BU, artikel_id: GRUEN }, { buendel_id: BU, artikel_id: UMHANG });
};
let fehler = 0;
try {
  // 1) Auswahl: Blau oder Grün, Preis bleibt 40 (Umhang + eine Farbe = 60 einzeln)
  {
    const b = daten();
    shopDaten(b);
    b.auraKorrektur[NOAH.id] = 100;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set, 2 Artikel, 40 Aura/ }).click();
    const blatt = page.locator('.blatt').last();
    const farben = blatt.getByRole('radiogroup', { name: 'Variante von Lichtschwert' });
    await blatt.getByText('Wähle: Lichtschwert').waitFor();
    assert.equal(await farben.getByRole('radio', { name: 'Blau' }).getAttribute('aria-checked'), 'true', 'erste Variante vorgewählt');
    assert.equal(await blatt.getByRole('list', { name: 'Enthaltene Artikel' }).getByRole('listitem').count(), 2, 'Liste: gewählte Farbe + Umhang');
    await blatt.getByText('Du sparst 20').waitFor();
    await foto(page, 'buendel-wahl');
    await farben.getByRole('radio', { name: 'Grün' }).click();
    assert.equal(await page.locator('.blatt').count(), 1, 'Auswahl öffnet kein neues Blatt');
    await blatt.getByRole('list', { name: 'Enthaltene Artikel' }).getByText('Lichtschwert (Grün)').waitFor();
    ok('Bundle mit zwei Farben: Auswahl „Blau/Grün“, Liste und Vorschau zeigen nur die gewählte');
    await blatt.getByRole('button', { name: 'Für 40 Aura kaufen' }).click();
    await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
    await page.getByText(/Gekauft! Du findest alles/).waitFor();
    assert.deepEqual(b.aufrufe.buendelWahl.at(-1), [GRUEN]);
    assert.equal(b.auraKorrektur[NOAH.id], 60, '100 − 40');
    assert.deepEqual(b.kaeufe.filter((k) => k.user_id === NOAH.id).map((k) => k.artikel_id).sort(), [GRUEN, UMHANG].sort(), 'Grün und Umhang, nicht Blau');
    ok('Grün gewählt: nur Grün und der Umhang gehören dir, Blau nicht, 40 Aura bezahlt');
    // Teilbesitz: jetzt noch Blau dazu → Umhang gehört schon, Blau fehlt (20 von 60 → 13)
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set/ }).click();
    const b2 = page.locator('.blatt').last();
    await b2.getByRole('radio', { name: /^Blau/ }).click();
    await b2.getByRole('button', { name: 'Für 13 Aura kaufen' }).waitFor();
    ok('Zweite Farbe nachträglich: nur 13 Aura, weil der Umhang schon da ist');
    await page.keyboard.press('Escape');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 2) „alle bekommen“: keine Auswahl, alle drei
  {
    const b = daten();
    shopDaten(b, true);
    b.auraKorrektur[NOAH.id] = 100;
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set, 3 Artikel, 40 Aura/ }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByText('Alle Varianten sind im Bundle enthalten.').waitFor();
    assert.equal(await blatt.getByRole('radiogroup').count(), 0, 'keine Auswahl');
    await blatt.getByRole('button', { name: 'Für 40 Aura kaufen' }).click();
    await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
    await page.getByText(/Gekauft! Du findest alles/).waitFor();
    assert.equal(b.kaeufe.filter((k) => k.user_id === NOAH.id).length, 3, 'beide Farben und der Umhang');
    ok('„Alle bekommen“: keine Auswahl, beide Farben und der Umhang für 40 Aura');
    await ctx.close();
  }
  // 3) Admin stellt „alle bekommen“ ein und zurück
  {
    const b = daten(EMANUEL);
    shopDaten(b);
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set/ }).click();
    await page.getByRole('button', { name: 'Bundle bearbeiten' }).click();
    const e = page.locator('.blatt').last();
    const haken = e.getByLabel('Bei Varianten (z. B. mehrere Farben): Käufer bekommt alle');
    assert.equal(await haken.isChecked(), false, 'Standard: Auswahl');
    await haken.check();
    await e.getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Gespeichert.').waitFor();
    assert.equal(b.buendel[0].varianten_alle, true);
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set, 3 Artikel/ }).waitFor();
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set/ }).click();
    await page.getByRole('button', { name: 'Bundle bearbeiten' }).click();
    const e2 = page.locator('.blatt').last();
    assert.equal(await e2.getByLabel('Bei Varianten (z. B. mehrere Farben): Käufer bekommt alle').isChecked(), true);
    await e2.getByLabel('Bei Varianten (z. B. mehrere Farben): Käufer bekommt alle').uncheck();
    await e2.getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Gespeichert.').waitFor();
    assert.equal(b.buendel[0].varianten_alle, false);
    await shop.getByRole('listitem', { name: /^Bundle Jedi-Set, 2 Artikel/ }).waitFor();
    ok('Admin: „Käufer bekommt alle“ ein- und ausschalten, die Karte zählt entsprechend 3 oder 2 Artikel');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE BUNDLE-VARIANTEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
