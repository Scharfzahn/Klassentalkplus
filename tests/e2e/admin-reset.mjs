// Ende-zu-Ende-Test: Admin-Reset zum Testen (Migration 0040). Admins geben bei sich selbst Shop-Käufe und den Tag zurück
// (Aura kommt zurück). Mitglieder sehen den Abschnitt nicht.
// Start: node tests/e2e/admin-reset.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const SCHILD = 'e0000000-0000-4000-8000-000000000001', DEKO = 'e0000000-0000-4000-8000-000000000002';
const jetzt = () => new Date().toISOString();
let fehler = 0;
try {
  {
    const b = daten(EMANUEL);
    b.shop.push(
      { id: SCHILD, name: 'Meer', beschreibung: null, preis: 30, pfad: `shop/${SCHILD}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, created_at: jetzt() },
      { id: DEKO, name: 'Goldring', beschreibung: null, preis: 20, pfad: 'deko:gold', art: 'deko', kategorie: 'Avatar-Deko', aktiv: true, created_at: jetzt() },
    );
    b.kaeufe.push({ user_id: EMANUEL.id, artikel_id: SCHILD, preis: 30 }, { user_id: EMANUEL.id, artikel_id: DEKO, preis: 20 });
    Object.assign(b.leute.find((p) => p.id === EMANUEL.id), { namensschild_artikel: SCHILD, avatar_deko_artikel: DEKO, tag: 'TEST', tag_symbol: 'stern', tag_farbe: 'gelb', tag_frei: true });
    b.auraKorrektur[EMANUEL.id] = 50;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.locator(`.nutzer .avatar[data-avatar-id="${EMANUEL.id}"] .deko--gold`).waitFor({ state: 'attached' });
    await page.locator('.nutzer .tag-pille[aria-label="Tag TEST"]').waitFor();

    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByRole('heading', { name: 'Nur für Admins: Zurücksetzen' }).scrollIntoViewIfNeeded();
    await foto(page, 'admin-reset');
    await page.getByRole('button', { name: 'Alle Shop-Käufe zurückgeben' }).click();
    await page.getByText(/Du gibst 2 gekaufte Artikel zurück/).waitFor();
    await page.getByRole('button', { name: 'Zurückgeben', exact: true }).click();
    await page.getByText('Shop-Käufe zurückgegeben.').waitFor();
    assert.equal(b.kaeufe.filter((k) => k.user_id === EMANUEL.id).length, 0);
    assert.equal(b.auraKorrektur[EMANUEL.id], 100, '50 Aura zurück');
    await page.locator('.nutzer .deko').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.nutzer.nutzer--schild').count(), 0, 'Schild abgelegt');
    ok('Admin: Shop-Käufe zurückgeben – Aura kommt zurück, Schild und Deko sind abgelegt');
    await page.locator('.schleier').filter({ hasText: 'Zurückgeben?' }).waitFor({ state: 'detached' });

    await page.getByRole('button', { name: 'Tag zurückgeben' }).click();
    await page.getByRole('button', { name: 'Zurückgeben', exact: true }).click();
    await page.getByText('Tag zurückgegeben.').waitFor();
    assert.equal(b.auraKorrektur[EMANUEL.id], 120, '20 Aura zurück');
    assert.equal(b.leute.find((p) => p.id === EMANUEL.id).tag, null);
    assert.equal(b.leute.find((p) => p.id === EMANUEL.id).tag_frei, false);
    await page.getByText(/Einmalig 20 Aura/).waitFor();
    ok('Admin: Tag zurückgeben – Tag weg, Tags wieder gesperrt, 20 Aura zurück');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  {
    const { ctx, page } = await oeffnen(daten(NOAH), { breit: true });
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByRole('heading', { name: 'Meine Bio' }).or(page.getByText('Meine Bio')).first().waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Nur für Admins: Zurücksetzen' }).count(), 0, 'Mitglieder sehen den Abschnitt nicht');
    await ctx.close();
    ok('Mitglieder sehen den Reset nicht');
  }
  console.log('\nALLE ADMIN-RESET-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
