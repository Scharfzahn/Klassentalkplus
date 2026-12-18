// Ende-zu-Ende-Test: Shop für Namensschilder (Migration 0030). Kaufen mit Aura (wird abgezogen), Tragen,
// Anzeige in der Mitgliederliste und unten in der eigenen Leiste; zu teuer → Hinweis.
// Start: node tests/e2e/shop.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const A1 = '11111111-1111-4111-8111-111111111111', A2 = '22222222-2222-4222-8222-222222222222';
let fehler = 0;
try {
  const b = daten();
  b.auraKorrektur[NOAH.id] = 30;
  b.shop.push(
    { id: A1, name: 'Meer', beschreibung: 'Fische und Blasen', preis: 20, kategorie: 'Filme', pfad: `shop/${A1}.png`, aktiv: true, created_at: new Date().toISOString() },
    { id: A2, name: 'Teuer', beschreibung: null, preis: 50, pfad: `shop/${A2}.png`, aktiv: true, created_at: new Date().toISOString() },
  );
  b.kaeufe.push({ user_id: EMANUEL.id, artikel_id: A2, preis: 50 });
  b.leute.find((p) => p.id === EMANUEL.id).namensschild_artikel = A2;
  const { ctx, page, probleme } = await oeffnen(b, { breit: true });
  await page.locator('.mitglieder-spalte [data-schild="shop"] .nschild--shop img').waitFor({ state: 'attached' });
  ok('Mitgliederliste zeigt das Shop-Schild einer anderen Person');

  await page.getByRole('button', { name: 'Shop' }).click();
  const shop = page.getByRole('dialog', { name: 'Shop' });
  await shop.locator('.shop2__aura', { hasText: '30' }).waitFor();
  await shop.getByRole('button', { name: /^Filme, alle 1 anzeigen/ }).waitFor();
  await page.waitForTimeout(400);
  await foto(page, 'shop');
  await shop.getByRole('tab', { name: 'Filme' }).click();
  await shop.getByRole('listitem', { name: /^Meer, 20 Aura/ }).waitFor();
  assert.equal(await shop.getByRole('listitem', { name: /^Teuer/ }).count(), 0, 'Kategorie filtert');
  await shop.getByRole('tab', { name: 'Startseite' }).click();
  await shop.getByRole('listitem', { name: /^Teuer/ }).click();
  await page.getByRole('button', { name: 'Für 50 Aura kaufen' }).click();
  await page.getByText('Dafür brauchst du 50 Aura').waitFor();
  await page.keyboard.press('Escape');
  await shop.getByRole('listitem', { name: /^Meer/ }).click();
  await page.getByRole('button', { name: 'Für 20 Aura kaufen' }).click();
  await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
  await shop.locator('.shop2__aura', { hasText: '10' }).waitFor();
  await shop.getByRole('listitem', { name: /^Meer, trägst du/ }).waitFor();
  assert.deepEqual(b.kaeufe.filter((k) => k.user_id === NOAH.id).map((k) => k.artikel_id), [A1]);
  assert.deepEqual(b.aufrufe.profil.at(-1).daten, { namensschild_artikel: A1, namensschild: null });
  ok('Kaufen zieht Aura ab und legt das Schild an; zu teuer → Hinweis');
  await page.keyboard.press('Escape');
  await shop.waitFor({ state: 'detached' });
  await page.locator(`.nutzer.nutzer--schild img[src*="shop/${A1}.png"]`).waitFor();
  ok('Gekauftes Schild auch unten in der Nutzer-Leiste');
  assert.equal(await page.getByRole('button', { name: /aus dem Shop nehmen/ }).count(), 0, 'Mitglieder sehen kein Entfernen');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();
  console.log('\nALLE SHOP-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
