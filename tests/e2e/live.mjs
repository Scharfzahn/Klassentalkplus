// Ende-zu-Ende-Test: Änderungen kommen ohne Neuladen an (neues Mitglied, umbenannter Kanal, Rückkehr in die App,
// neue Verbindung nach Netzwechsel). Supabase wird nachgebaut, getestet wird die App selbst.
// Start: node tests/e2e/live.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { NOAH, beenden, csp, daten, oeffnen, ok, person, verlauf } from './umgebung.mjs';

let fehler = 0;
const sichtbarkeit = (page, wert) => page.evaluate((w) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w });
  document.dispatchEvent(new Event('visibilitychange'));
}, wert);

try {
  const b = daten(NOAH);
  const { ctx, page, probleme } = await oeffnen(b);
  await page.getByRole('link', { name: /allgemein/ }).click();
  await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();

  // 1) neues Mitglied kommt live dazu
  const mia = person(4, 'Mia');
  b.leute.push(mia);
  b.push('profiles', 'INSERT', mia);
  await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
  await page.getByRole('dialog').getByText('Mia').first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  ok('Neues Mitglied erscheint ohne Neuladen');

  // 2) offener Kanal wird umbenannt: man bleibt drin, Kopf, Liste und Adresse folgen
  const k = b.kanaele.find((x) => x.name === 'allgemein');
  k.name = 'Allgemein-Chat';
  b.push('channels', 'UPDATE', k);
  await page.locator('.chat-kopf__name', { hasText: 'Allgemein-Chat' }).waitFor();
  await page.getByRole('navigation', { name: 'Kanäle' }).locator('.kanal__name', { hasText: 'Allgemein-Chat' }).waitFor();
  assert.equal(await page.evaluate(() => decodeURIComponent(location.hash)), '#/k/Allgemein-Chat');
  assert.ok(await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).isVisible(), 'Verlauf bleibt offen');
  ok('Umbenannter Kanal: man bleibt im Kanal, Name und Adresse folgen');

  // 3) Rückkehr in die App: Verpasstes (ohne Live-Ereignis) wird nachgeladen
  await sichtbarkeit(page, 'hidden');
  const tom = person(5, 'Tom');
  b.leute.push(tom); // kein Ereignis: so, als wäre die Verbindung im Hintergrund weg gewesen
  k.topic = 'Neues Thema';
  await sichtbarkeit(page, 'visible');
  await page.locator('.chat-kopf__thema', { hasText: 'Neues Thema' }).waitFor();
  await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
  await page.getByRole('dialog').getByText('Tom').first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  ok('Zurück in der App: neue Mitglieder und Kanaländerungen werden nachgeladen');

  // 4) Netz wieder da: Verbindung wird neu aufgebaut, Live-Nachrichten kommen weiter an
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.waitForTimeout(800);
  const neu = { id: 'm-live', channel_id: k.id, author_id: tom.id, bot_slug: null, kind: 'text', body: 'Bin wieder da!', reply_to: null, created_at: new Date().toISOString(), edited_at: null, deleted_at: null, deleted_by: null };
  b.nachrichten.push(neu);
  b.push('messages', 'INSERT', neu);
  await verlauf(page).locator('.blase__text', { hasText: 'Bin wieder da!' }).waitFor();
  assert.equal(await page.locator('.verbindung-banner, [role="status"].offline').filter({ visible: true }).count(), 0);
  ok('Nach Netzwechsel: neue Verbindung, Nachrichten kommen weiter live an');

  // 5) @-Vorschlag antippen (Touch): Feld behält den Fokus, die Tastatur bleibt offen
  const feld = page.locator('.eingabe__feld');
  await feld.tap();
  await feld.pressSequentially('Hallo @Le');
  const vorschlag = page.locator('.vorschlaege .vorschlag', { hasText: 'Lena' });
  await vorschlag.waitFor();
  await vorschlag.tap();
  assert.equal(await feld.inputValue(), 'Hallo @Lena ');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('eingabe__feld')), true, 'Feld hat noch den Fokus');
  assert.equal(await page.locator('.blatt').count(), 0, 'kein Aktionsblatt durch den Tipp darunter');
  ok('@-Vorschlag antippen: Text eingesetzt, Tastatur bleibt offen');

  assert.deepEqual(csp(probleme), []);
  await ctx.close();
  console.log('\nALLE LIVE-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
