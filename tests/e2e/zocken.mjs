// Ende-zu-Ende-Test: Status wird automatisch „Zocken“, sobald die Desktop-App ein Spiel meldet.
// Regeln: nur bei „Online (automatisch)“ und nur, wenn die Person ihr Spiel zeigt; eine eigene Wahl gilt immer; nichts wird gespeichert.
// Start: node tests/e2e/zocken.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { LENA, NOAH, csp, daten, ok, oeffnen, beenden } from './umgebung.mjs';
import { PRESENCE_TOPIC } from './fake-supabase.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const blatt = (page) => page.getByRole('dialog');

try {
  const b = daten();
  const { ctx, page, probleme } = await oeffnen(b, {
    vorStart: ({ page: p }) => p.addInitScript(() => {
      // Nachbau der Brücke aus desktop/src/preload.cjs
      window.klassentalkDesktop = { ist: true, beiSpielWechsel: (fn) => { window.__spiel = fn; return () => {}; }, setzeUngelesen: (...a) => { (window.__ungelesen ??= []).push(a); } };
    }),
  });
  const punkt = page.locator('.nutzer .statuspunkt');
  await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'Presence da');
  assert.equal(await punkt.getAttribute('data-status'), 'online');

  // 0) Mein Spiel läuft auf einem ANDEREN Gerät (PC) → dieses Gerät (Handy) zeigt es bei mir auch, samt Zocken
  b.praesenzSetzen(PRESENCE_TOPIC, NOAH.id, { da: true, akt: { art: 'spielt', name: 'Factorio' } });
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'gaming', 'anderes Gerät: Zocken');
  await warteBis(async () => /Spielt Factorio/.test(await page.locator('.nutzer').innerText()), 'anderes Gerät: Spiel-Name');
  b.praesenzSetzen(PRESENCE_TOPIC, NOAH.id, { da: true });
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'online', 'anderes Gerät beendet');

  // 1) Spiel läuft → Zocken, Spiel beendet → wieder Online
  await page.evaluate(() => window.__spiel({ name: 'Celeste' }));
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'gaming', 'automatisch Zocken');
  assert.deepEqual(b.aufrufe.profil, [], 'nichts in der Datenbank gespeichert');
  await page.evaluate(() => window.__spiel(null));
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'online', 'wieder Online');

  // 2) Andere sehen es auch: Presence mit Spiel → Zocken, ohne Spiel → Online; manuelle Wahl gewinnt
  await page.evaluate(() => window.__spiel({ name: 'Celeste' }));
  await page.getByRole('link', { name: /allgemein/ }).click();
  await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
  const lena = (text) => blatt(page).getByRole('button', { name: new RegExp(`^Lena, ${text}`) });
  b.praesenzSetzen(PRESENCE_TOPIC, LENA.id, { da: true, akt: { art: 'spielt', name: 'Factorio' } });
  await lena('Spielt Factorio').waitFor();
  const lenasPunkt = blatt(page).locator('.mitglied', { hasText: 'Lena' }).locator('.statuspunkt');
  assert.equal(await lenasPunkt.getAttribute('data-status'), 'gaming', 'Lena zockt automatisch');
  b.profilAendern(LENA.id, { status_manual: 'dnd' });
  await warteBis(async () => (await lenasPunkt.getAttribute('data-status')) === 'dnd', 'Bitte nicht stören gewinnt');
  b.profilAendern(LENA.id, { status_manual: null });
  await warteBis(async () => (await lenasPunkt.getAttribute('data-status')) === 'gaming', 'wieder automatisch');
  b.praesenzSetzen(PRESENCE_TOPIC, LENA.id, { da: true });
  await warteBis(async () => (await lenasPunkt.getAttribute('data-status')) === 'online', 'ohne Spiel wieder Online');
  await page.keyboard.press('Escape');
  await blatt(page).waitFor({ state: 'detached' });

  // 3) Eigene Wahl gilt: „Lernen“ bleibt „Lernen“, auch wenn ein Spiel läuft
  await page.getByRole('link', { name: 'Zurück zu den Kanälen' }).click();
  await page.getByRole('button', { name: 'Mein Konto' }).click();
  await blatt(page).getByRole('radio', { name: 'Lernen' }).click();
  await blatt(page).getByRole('radio', { name: 'Lernen', checked: true }).waitFor();
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'studying', 'Lernen');
  await blatt(page).getByRole('radio', { name: 'Online (automatisch)' }).click();
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'gaming', 'wieder automatisch → Zocken (Spiel läuft noch)');
  await page.keyboard.press('Escape');
  await blatt(page).waitFor({ state: 'detached' });

  // 4) „Spiel anzeigen“ aus → auch kein automatisches Zocken
  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await blatt(page).getByRole('switch', { name: /Spiel anzeigen/ }).click();
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'online', 'ohne Freigabe kein Zocken');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  ok('Automatisch Zocken: Spiel an/aus, bei anderen sichtbar, eigene Wahl gewinnt, ohne Freigabe nicht, nichts gespeichert');
  await ctx.close();
  console.log('\nALLE ZOCKEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 10).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
