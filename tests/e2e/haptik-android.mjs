// Ende-zu-Ende-Test: Tipp-Feedback auf Android (navigator.vibrate): jeder Knopf vibriert kurz, Zeilen in langen Listen (Mitglieder, Verwaltung) nicht.
// Start: node tests/e2e/haptik-android.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { csp, daten, ok, oeffnen, beenden } from './umgebung.mjs';

let fehler = 0;
try {
  const { ctx, page, probleme } = await oeffnen(daten(), {
    vorStart: ({ page: p }) => p.addInitScript(() => {
      window.__vib = [];
      Object.defineProperty(Navigator.prototype, 'vibrate', { value: (m) => { window.__vib.push(m); return true; }, configurable: true });
    }),
  });
  const zaehler = () => page.evaluate(() => window.__vib.length);
  await page.getByRole('link', { name: /allgemein/ }).waitFor();
  const vorher = await zaehler();
  await page.getByRole('button', { name: 'Shop', exact: true }).click();
  await page.getByRole('dialog', { name: 'Shop' }).waitFor();
  assert.ok(await zaehler() > vorher, 'Knopf „Shop“ vibriert');
  ok('Android: ein Knopf löst das kurze Tipp-Feedback aus');

  // Zeilen in langen Listen: kein Feedback; normaler Knopf daneben: Feedback
  await page.keyboard.press('Escape');
  await page.locator('.schleier').waitFor({ state: 'detached' });
  await page.evaluate(() => {
    for (const k of ['mitglied__knopf', 'verw-zeile', 'verw-zeile__haupt', 'btn']) {
      const b = document.createElement('button'); b.type = 'button'; b.className = `${k} probe`; b.id = `p-${k}`; b.textContent = k; document.body.append(b);
    }
  });
  const klick = async (id) => { const n = await zaehler(); await page.locator(`#p-${id}`).dispatchEvent('click'); return (await zaehler()) - n; };
  assert.equal(await klick('mitglied__knopf'), 0, 'Mitgliederliste: kein Feedback');
  assert.equal(await klick('verw-zeile'), 0, 'Verwaltungsliste: kein Feedback');
  assert.equal(await klick('verw-zeile__haupt'), 0, 'Kanalzeile in der Verwaltung: kein Feedback');
  assert.equal(await klick('btn'), 1, 'normaler Knopf: genau ein Feedback');
  ok('Android: Zeilen in langen Listen (Mitglieder, Verwaltung) vibrieren nicht, normale Knöpfe genau einmal');

  // Ausgeschaltet in den Einstellungen („Spürbares Feedback“ aus, localStorage kf_haptik): nichts
  await page.evaluate(() => localStorage.setItem('kf_haptik', 'aus'));
  assert.equal(await klick('btn'), 0, 'aus = kein Feedback');
  ok('Android: ausgeschaltet in den Einstellungen vibriert nichts');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();
  console.log('\nALLE HAPTIK-ANDROID-TESTS BESTANDEN');
} catch (e) {
  fehler++; console.error('FEHLER:', e);
}
await beenden(fehler);
