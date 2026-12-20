// Ende-zu-Ende-Test: Tags kosten Aura (Migration 0038). Einmal freischalten (20 Aura), danach frei änderbar.
// Admins zahlen nie: Tag-Editor sofort da, Shop-Schilder gratis, eigenes Schild ohne 50 Aura.
// Start: node tests/e2e/tag-kosten.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const A1 = '11111111-1111-4111-8111-111111111111';
const artikel = () => ({ id: A1, name: 'Teuer', beschreibung: null, preis: 500, kategorie: 'Filme', pfad: `shop/${A1}.png`, aktiv: true, created_at: new Date().toISOString() });
let fehler = 0;
try {
  // 1) Mitglied mit zu wenig Aura: gesperrt, Hinweis; mit genug Aura: freischalten, dann Editor
  {
    const b = daten();
    b.leute.find((p) => p.id === NOAH.id).tag_frei = false;
    b.auraKorrektur[NOAH.id] = 5;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByText(/Einmalig 20 Aura/).waitFor();
    await page.getByText('dir fehlen noch 15').waitFor();
    assert.equal(await page.getByLabel('Tag (2 bis 4 Zeichen)').isVisible(), false, 'Editor ist gesperrt');
    await foto(page, 'tag-kosten-gesperrt');
    await page.getByRole('button', { name: 'Für 20 Aura freischalten' }).click({ force: true }); // aria-disabled: antippen geht, zeigt den Hinweis
    await page.getByText('Dafür brauchst du 20 Aura (du hast 5).').waitFor();
    assert.equal(b.aufrufe.tagFrei ?? 0, 0, 'zu wenig Aura: kein Aufruf');
    ok('Zu wenig Aura: Tag gesperrt, Hinweis mit fehlender Menge, kein Aufruf');
    await page.keyboard.press('Escape');

    b.auraKorrektur[NOAH.id] = 30; // Aura kommt dazu (Wert wird beim nächsten Laden gelesen)
    await page.reload();
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByRole('button', { name: 'Für 20 Aura freischalten' }).click();
    await page.getByRole('button', { name: 'Freischalten', exact: true }).click();
    await page.getByText('Tags freigeschaltet!').waitFor();
    await page.getByLabel('Tag (2 bis 4 Zeichen)').waitFor();
    assert.equal(b.aufrufe.tagFrei, 1);
    assert.equal(b.auraKorrektur[NOAH.id], 10, 'Aura −20');
    assert.equal(b.leute.find((p) => p.id === NOAH.id).tag_frei, true);
    await foto(page, 'tag-kosten-frei');
    await page.getByLabel('Tag (2 bis 4 Zeichen)').fill('8T');
    await page.getByRole('button', { name: 'Tag speichern' }).click();
    await page.getByText('Tag gespeichert.').waitFor();
    assert.equal(b.aufrufe.profil.at(-1).daten.tag, '8T');
    ok('Freischalten zieht 20 Aura ab, danach erscheint der Editor und der Tag lässt sich setzen');

    await page.getByLabel('Tag (2 bis 4 Zeichen)').fill('ADMN');
    await page.getByRole('button', { name: 'Tag speichern' }).click();
    await page.getByText('Der Tag ADMN ist für Admins reserviert.').waitFor();
    ok('„ADMN“ ist für Mitglieder reserviert (Meldung der Datenbank)');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }

  // 2) Admin: kein Freischalten nötig, darf ADMN, Shop-Schild gratis
  {
    const b = daten(EMANUEL);
    b.leute.find((p) => p.id === EMANUEL.id).tag_frei = false;
    b.auraKorrektur[EMANUEL.id] = 0;
    b.shop.push(artikel());
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    const feld = page.getByLabel('Tag (2 bis 4 Zeichen)');
    await feld.waitFor();
    assert.equal(await page.getByText(/Einmalig 20 Aura/).count(), 0, 'Admins sehen keine Sperre');
    await feld.fill('ADMN');
    await page.getByRole('button', { name: 'Tag speichern' }).click();
    await page.getByText('Tag gespeichert.').waitFor();
    assert.equal(b.aufrufe.profil.at(-1).daten.tag, 'ADMN');
    ok('Admin: Tag ohne Freischalten und ohne Aura, „ADMN“ erlaubt');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('listitem', { name: /^Teuer/ }).first().click();
    await page.getByText('500 Aura – für Admins gratis').waitFor();
    await page.getByRole('button', { name: 'Gratis holen (Admin)' }).click();
    await page.getByRole('button', { name: 'Holen', exact: true }).click();
    await page.getByText('Geholt und angelegt!').waitFor();
    assert.equal(b.kaeufe.find((k) => k.user_id === EMANUEL.id && k.artikel_id === A1).preis, 0);
    assert.equal(b.auraKorrektur[EMANUEL.id], 0, 'keine Aura abgezogen');
    ok('Admin holt ein 500-Aura-Schild gratis (Kauf mit Preis 0, Aura bleibt)');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE TAG-KOSTEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
