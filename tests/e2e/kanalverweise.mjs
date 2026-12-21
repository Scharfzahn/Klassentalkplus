// Ende-zu-Ende-Test: „#“ im Nachrichtenfeld zeigt die Kanäle (wie bei Discord), die Auswahl steht als #kanal im Text,
// und ein Klick darauf öffnet den Kanal. Unbekannte Namen und Überschriften (# Titel) bleiben Text.
// Start: node tests/e2e/kanalverweise.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { csp, daten, ok, oeffnen, beenden, verlauf, foto } from './umgebung.mjs';

let fehler = 0;
try {
  const b = daten();
  const { ctx, page, probleme } = await oeffnen(b, { breit: true });
  await page.getByRole('link', { name: /allgemein/ }).click();
  await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  const feld = page.getByRole('textbox', { name: 'Nachricht schreiben' });
  const liste = page.getByRole('listbox', { name: 'Vorschläge' });
  const titel = () => liste.locator('.vorschlag__befehl').allTextContents();

  // 1) „#“ allein: Kanäle, beim Tippen gefiltert (Anfang zuerst), Enter übernimmt
  await feld.click();
  await feld.pressSequentially('Schau in #');
  await liste.waitFor();
  const alle = await titel();
  assert.ok(alle.includes('#hausaufgaben') && alle.includes('#allgemein') && alle.every((t) => t.startsWith('#')), `alle Kanäle: ${alle}`);
  await feld.pressSequentially('haus');
  assert.deepEqual(await titel(), ['#hausaufgaben']);
  await foto(page, 'kanalverweis-vorschlag');
  await feld.press('Enter');
  assert.equal(await feld.inputValue(), 'Schau in #hausaufgaben ');
  ok('# zeigt die Kanäle, Tippen filtert, Enter fügt „#kanal “ ein');

  // 2) Absenden: erscheint als Link; Klick öffnet den Kanal (und nicht das Aktionsblatt)
  await feld.pressSequentially('und #gibtesnicht, Platz #1');
  await feld.press('Enter');
  const text = verlauf(page).locator('.blase__text', { hasText: 'Schau in' });
  await text.waitFor();
  const link = text.locator('a.kanalverweis');
  assert.deepEqual(await link.allTextContents(), ['#hausaufgaben'], 'nur der echte Kanal wird zum Link');
  assert.equal(await link.getAttribute('href'), '#/k/hausaufgaben');
  await foto(page, 'kanalverweis-nachricht');
  await link.click();
  assert.equal(await page.evaluate(() => location.hash), '#/k/hausaufgaben');
  assert.equal(await page.getByRole('dialog').count(), 0, 'kein Aktionsblatt');
  await page.getByRole('link', { name: /hausaufgaben/ }).and(page.locator('[aria-current="page"]')).waitFor();
  ok('Gesendet als Link, Klick springt in den Kanal, Unbekanntes bleibt Text');

  // 3) Überschrift „# Titel“ und mitten im Wort öffnen keine Liste
  await page.getByRole('link', { name: /allgemein/ }).click();
  const f2 = page.getByRole('textbox', { name: 'Nachricht schreiben' });
  await f2.click();
  await f2.pressSequentially('# Titel');
  assert.equal(await liste.isVisible(), false, 'Überschrift: keine Liste');
  await f2.fill('');
  await f2.pressSequentially('a#b');
  assert.equal(await liste.isVisible(), false, 'mitten im Wort: keine Liste');
  ok('Markdown-Überschrift und „a#b“ lösen keine Vorschläge aus');

  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  console.log('\nALLE KANALVERWEIS-TESTS BESTANDEN');
  await ctx.close();
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 10).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
