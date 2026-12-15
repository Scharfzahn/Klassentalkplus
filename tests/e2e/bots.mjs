// Ende-zu-Ende-Test: Bots – Befehle schreiben, Würfel, Umfrage mit Abstimmen, /hilfe, unbekannter Befehl.
// Die Befehls-Logik selbst prüfen die Node-Tests (supabase/functions/_shared/bot.test.ts); hier geht es um die Oberfläche.
// Start: node tests/e2e/bots.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
try {
  const b = daten();
  const { ctx, page, probleme } = await oeffnen(b);
  await page.getByRole('link', { name: /allgemein/ }).click();
  const v = verlauf(page);
  await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  const feld = page.getByRole('textbox', { name: 'Nachricht schreiben' });
  const senden = async (text) => { await feld.fill(text); await page.getByRole('button', { name: 'Senden' }).click(); }; // mobil sendet Enter nicht

  // Würfel: ruft die Funktion auf (kein Text-Nachricht), die Bot-Nachricht erscheint mit BOT-Marke
  await senden('/würfel');
  await v.locator('.blase__text', { hasText: 'würfelt eine 4' }).waitFor();
  assert.deepEqual(b.aufrufe.eingefuegt.filter((m) => m.kind === 'text' && m.body?.startsWith('/')), [], 'Befehl wird nicht als Text gesendet');
  assert.equal(await feld.inputValue(), '', 'Feld ist leer');
  await v.locator('article.nachricht--bot .blase__marke', { hasText: 'BOT' }).first().waitFor();
  ok('Befehl /würfel: Funktion aufgerufen, Bot-Nachricht mit BOT-Marke, nichts als Text gesendet');

  // Umfrage: Antworten als Knöpfe, Abstimmen, Balken/Zähler, zurücknehmen
  await senden('/umfrage Pizza? | Ja | Nein');
  const umfrage = v.locator('.umfrage', { hasText: 'Pizza?' });
  await umfrage.waitFor();
  await umfrage.getByRole('button', { name: /^Ja: 0 Stimmen/ }).click();
  await umfrage.getByRole('button', { name: /^Ja: 1 Stimme, deine Wahl/ }).waitFor();
  assert.equal(await umfrage.getByRole('button', { name: /^Ja/ }).getAttribute('aria-pressed'), 'true');
  await foto(page, 'bots-umfrage');
  await umfrage.getByRole('button', { name: /^Nein: 0/ }).click(); // Stimme wechseln
  await umfrage.getByRole('button', { name: /^Nein: 1 Stimme, deine Wahl/ }).waitFor();
  await umfrage.getByRole('button', { name: /^Nein: 1/ }).click(); // zurücknehmen
  await umfrage.getByRole('button', { name: /^Nein: 0 Stimmen$/ }).waitFor();
  ok('Umfrage: abstimmen, Stimme wechseln, zurücknehmen (Zähler und Auswahl folgen live)');

  // /hilfe: private Antwort im Blatt, keine Nachricht im Kanal
  const vorher = b.nachrichten.length;
  await senden('/hilfe');
  await page.getByRole('dialog').getByText(/würfel \[Seiten\]/).waitFor();
  assert.equal(b.nachrichten.length, vorher, '/hilfe schreibt nichts in den Kanal');
  await page.getByRole('dialog').getByRole('button', { name: 'Schließen' }).click().catch(() => page.keyboard.press('Escape'));
  ok('/hilfe: private Antwort im Blatt');

  // Fehler: Meldung bleibt sichtbar, Text bleibt im Feld
  await senden('/gibtsnicht');
  await page.getByText(/Den Befehl \/gibtsnicht gibt es nicht/).waitFor();
  assert.equal(await feld.inputValue(), '/gibtsnicht', 'Text bleibt zum Korrigieren stehen');
  assert.deepEqual(csp(probleme), []);
  ok('Unbekannter Befehl: freundliche Meldung, Text bleibt stehen');
  await ctx.close();
} catch (e) {
  fehler = 1;
  console.error(e);
}
await beenden(fehler);
