// Ende-zu-Ende-Test: Shop-Schilder ausblenden (Migration 0034). Admins blenden von Hand oder nach Datum aus und wieder ein;
// Mitglieder sehen ausgeblendete Schilder nicht mehr, behalten und tragen aber ihre gekauften.
// Start: node tests/e2e/shop-ausblenden.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const A1 = '11111111-1111-4111-8111-111111111111', A2 = '22222222-2222-4222-8222-222222222222', A3 = '33333333-3333-4333-8333-333333333333';
const jetzt = new Date().toISOString();
const gestern = new Date(Date.now() - 86400000).toISOString();
const schilder = () => [
  { id: A1, name: 'Meer', beschreibung: null, preis: 5, kategorie: 'Filme', pfad: `shop/${A1}.png`, aktiv: true, sichtbar_bis: null, created_at: jetzt },
  { id: A2, name: 'Versteckt', beschreibung: null, preis: 5, kategorie: 'Filme', pfad: `shop/${A2}.png`, aktiv: false, sichtbar_bis: null, created_at: jetzt },
  { id: A3, name: 'Abgelaufen', beschreibung: null, preis: 5, kategorie: 'Filme', pfad: `shop/${A3}.png`, aktiv: true, sichtbar_bis: gestern, created_at: jetzt },
];
let fehler = 0;
try {
  // ---- Mitglied: sieht nur „Meer“, aber ein gekauftes ausgeblendetes Schild bleibt unter „Meine Artikel“
  {
    const b = daten();
    b.shop.push(...schilder());
    b.kaeufe.push({ user_id: NOAH.id, artikel_id: A2, preis: 5 });
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop' }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Meer, 5 Aura/ }).waitFor();
    assert.equal(await shop.getByRole('listitem', { name: /^Abgelaufen/ }).count(), 0, 'abgelaufenes Schild ist weg');
    assert.equal(await shop.getByRole('listitem', { name: /^Versteckt/ }).count(), 0, 'ausgeblendetes Schild ist weg (Filme)');
    await shop.getByRole('tab', { name: 'Meine Artikel' }).click();
    await shop.getByRole('listitem', { name: /^Versteckt, gekauft/ }).click();
    await page.getByRole('button', { name: 'Tragen' }).click();
    await page.getByText('Schild angelegt.').waitFor();
    assert.equal(await page.getByRole('button', { name: /Ausblenden|einblenden/ }).count(), 0, 'Mitglieder sehen keine Ausblenden-Knöpfe');
    ok('Mitglied: ausgeblendete Schilder weg, Besitz bleibt trag- und sichtbar');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // ---- Admin: sieht alles (mit Marke), blendet ein/aus und setzt ein Datum
  {
    const b = daten(EMANUEL);
    b.shop.push(...schilder());
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop' }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Versteckt, 5 Aura, ausgeblendet/ }).waitFor();
    await shop.getByRole('listitem', { name: /^Abgelaufen, 5 Aura, ausgeblendet/ }).waitFor();
    await shop.getByRole('listitem', { name: /^Meer, 5 Aura$/ }).waitFor();
    await foto(page, 'shop-ausblenden-admin');
    // manuell einblenden
    await shop.getByRole('listitem', { name: /^Versteckt/ }).click();
    await page.getByText('Ausgeblendet: nur Admins sehen dieses Schild.').waitFor();
    await page.getByRole('button', { name: 'Wieder einblenden' }).click();
    await shop.getByRole('listitem', { name: /^Versteckt, 5 Aura$/ }).waitFor();
    assert.equal(b.shop.find((x) => x.id === A2).aktiv, true);
    await page.locator('.schleier').waitFor({ state: 'detached' }); // das erste Blatt blendet noch aus
    // abgelaufenes wieder einblenden: Datum fällt weg
    await shop.getByRole('listitem', { name: /^Abgelaufen/ }).click();
    await page.getByRole('button', { name: 'Wieder einblenden' }).click();
    await shop.getByRole('listitem', { name: /^Abgelaufen, 5 Aura$/ }).waitFor();
    assert.equal(b.shop.find((x) => x.id === A3).sichtbar_bis, null);
    await page.locator('.schleier').waitFor({ state: 'detached' }); // das vorige Blatt blendet noch aus
    // manuell ausblenden
    await shop.getByRole('listitem', { name: /^Meer/ }).click();
    await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
    await shop.getByRole('listitem', { name: /^Meer, 5 Aura, ausgeblendet/ }).waitFor();
    assert.equal(b.shop.find((x) => x.id === A1).aktiv, false);
    await page.locator('.schleier').waitFor({ state: 'detached' }); // das vorige Blatt blendet noch aus
    // Datum setzen
    await shop.getByRole('listitem', { name: /^Versteckt/ }).click();
    await page.getByLabel('Sichtbar bis (Datum; leer = unbegrenzt)').fill('2099-12-31');
    await page.getByRole('button', { name: 'Datum speichern' }).click();
    await page.getByText('Datum gespeichert.').waitFor();
    assert.match(b.shop.find((x) => x.id === A2).sichtbar_bis, /^2099-12-31T|^2100-01-01T/);
    await shop.getByRole('listitem', { name: /^Versteckt, 5 Aura$/ }).waitFor(); // Zukunft: weiter sichtbar
    ok('Admin: sieht alles mit Marke, blendet von Hand ein/aus, Datum setzen und aufheben');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // ---- Admin bearbeitet ein Schild (Preis rauf/runter, Name, Kategorie)
  {
    const b = daten(EMANUEL);
    b.shop.push(...schilder());
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop' }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    await shop.getByRole('listitem', { name: /^Meer, 5 Aura$/ }).click();
    await page.getByRole('button', { name: /Bearbeiten/ }).click();
    await page.getByLabel('Preis in Aura').fill('12');
    await page.getByLabel('Name', { exact: true }).fill('Ozean');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await shop.getByRole('listitem', { name: /^Ozean, 12 Aura$/ }).waitFor();
    const z = b.shop.find((x) => x.id === A1);
    assert.equal(z.preis, 12);
    assert.equal(z.name, 'Ozean');
    await page.locator('.schleier').waitFor({ state: 'detached' }); // das vorige Blatt blendet noch aus
    // ungültiger Preis wird abgefangen, nichts gespeichert
    await shop.getByRole('listitem', { name: /^Ozean/ }).click();
    await page.getByRole('button', { name: /Bearbeiten/ }).click();
    await page.getByLabel('Preis in Aura').fill('-3');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.getByText('Der Preis muss zwischen 0 und 100000 Aura liegen.').waitFor();
    assert.equal(b.shop.find((x) => x.id === A1).preis, 12);
    ok('Admin: Preis und Name ändern, ungültiger Preis wird abgelehnt');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE SHOP-AUSBLENDEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
