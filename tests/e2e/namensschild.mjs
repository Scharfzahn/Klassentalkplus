// Ende-zu-Ende-Test: Namensschilder (Migration 0026). Auswahl in „Mein Konto“, gesperrt unter der Aura-Schwelle,
// Anzeige in der Mitgliederliste (breit: feste Spalte).
// Start: node tests/e2e/namensschild.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

let fehler = 0;
try {
  const b = daten();
  b.auraKorrektur[NOAH.id] = 30;               // Noah: 30 Aura → USA und Stadt frei, Schild gesperrt
  b.leute.find((p) => p.id === EMANUEL.id).namensschild = 'schild';
  const { ctx, page, probleme } = await oeffnen(b, { breit: true });
  await page.locator('.mitglieder-spalte [data-schild="schild"] .nschild--schild').waitFor({ state: 'attached' });
  ok('Mitgliederliste zeigt das Namensschild einer anderen Person');

  await page.getByRole('button', { name: 'Mein Konto' }).click();
  const gruppe = page.getByRole('radiogroup', { name: 'Namensschild' });
  await gruppe.waitFor();
  assert.equal(await gruppe.getByRole('radio').count(), 4);
  assert.equal(await gruppe.getByRole('radio', { name: /Dunkler Lord, gesperrt, ab 50 Aura/ }).count(), 1);
  await foto(page, 'namensschild-wahl');
  await gruppe.getByRole('radio', { name: /Dunkler Lord/ }).click({ force: true });
  await page.getByText('Dafür brauchst du 50 Aura').waitFor();
  assert.equal(b.aufrufe.profil.length, 0, 'gesperrt: nichts gesendet');
  await gruppe.getByRole('radio', { name: 'Unter dem Meer' }).click();
  await gruppe.getByRole('radio', { name: 'Unter dem Meer', checked: true }).waitFor();
  assert.deepEqual(b.aufrufe.profil.at(-1).daten, { namensschild: 'stadt' });
  ok('Konto: gesperrte Schilder melden die Schwelle, freie werden gespeichert');
  await page.keyboard.press('Escape');
  await page.locator('.mitglieder-spalte [data-schild="stadt"] video[src="img/schilder/stadt.webm"]').waitFor({ state: 'attached' });
  await page.locator('.nutzer.nutzer--schild video[src="img/schilder/stadt.webm"]').waitFor();
  ok('Eigenes Schild auch unten in der Nutzer-Leiste');
  await foto(page, 'namensschild-liste');
  ok('Eigenes Schild erscheint sofort in der Mitgliederliste');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();
  console.log('\nALLE NAMENSSCHILD-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
