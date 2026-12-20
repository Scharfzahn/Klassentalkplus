// Ende-zu-Ende-Test: Tags kosten Aura (Migration 0038). Einmal freischalten (20 Aura), danach frei änderbar.
// Auch Admins zahlen; gratis ist nur der feste Admin-Tag ADMN (rot, Schild).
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

  // 2) Admin: ADMN gratis (fest rot mit Schild), eigener Tag nur nach Freischalten, Shop und Schilder kosten wie bei allen
  {
    const b = daten(EMANUEL);
    b.leute.find((p) => p.id === EMANUEL.id).tag_frei = false;
    b.auraKorrektur[EMANUEL.id] = 0;
    b.shop.push(artikel());
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByText(/Einmalig 20 Aura/).waitFor();
    assert.equal(await page.getByLabel('Tag (2 bis 4 Zeichen)').isVisible(), false, 'Auch Admins müssen für eigene Tags freischalten');
    await page.getByRole('button', { name: 'Admin-Tag nehmen' }).click();
    await page.getByText('Admin-Tag gesetzt.').waitFor();
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { tag: 'ADMN', tag_symbol: 'schild', tag_farbe: 'rot' });
    assert.equal(b.aufrufe.tagFrei ?? 0, 0, 'ADMN braucht kein Freischalten');
    assert.equal(b.auraKorrektur[EMANUEL.id], 0, 'ADMN kostet keine Aura');
    await page.getByRole('button', { name: 'Du trägst den Admin-Tag' }).waitFor();
    await foto(page, 'tag-kosten-admin');
    ok('Admin: Admin-Tag ADMN gratis (rot, Schild), eigener Tag bleibt gesperrt');
    await page.keyboard.press('Escape');
    await page.locator('.schleier').waitFor({ state: 'detached' });

    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('listitem', { name: /^Teuer/ }).first().click();
    await page.getByRole('button', { name: 'Für 500 Aura kaufen' }).click();
    await page.getByText('Dafür brauchst du 500 Aura').waitFor();
    ok('Admin: Shop-Schilder kosten den vollen Preis');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 3) Mitglied kann ADMN nicht nehmen (auch nicht mit Freischalten)
  {
    const b = daten();
    b.leute.find((p) => p.id === NOAH.id).tag_frei = true;
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    assert.equal(await page.getByRole('button', { name: 'Admin-Tag nehmen' }).count(), 0, 'Mitglieder sehen den Admin-Tag nicht');
    await ctx.close();
    ok('Mitglieder sehen keinen Admin-Tag-Knopf');
  }
  console.log('\nALLE TAG-KOSTEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
