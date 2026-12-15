// Ende-zu-Ende-Test: Bots – Klasse8TBot (Name, Bild), Vorschlagsliste beim „/“, Würfel, Umfrage mit Abstimmen,
// Antworten nur für mich (/hilfe, Fehler) mit Löschen-Knopf.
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
  assert.equal(await v.locator('article.nachricht--bot .blase__name').first().textContent(), 'Klasse8TBot', 'ein einziger Bot mit festem Namen');
  await v.locator('article.nachricht--bot img.avatar__bild[src$="klasse8t-bot.jpg"]').first().waitFor();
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

  // /hilfe: Antwort von Klasse8TBot nur für mich – steht im Verlauf (kein Fenster), nichts wird gespeichert, „Löschen“ entfernt sie
  const vorher = b.nachrichten.length;
  await senden('/hilfe');
  const lokal = v.locator('article.nachricht--lokal');
  await lokal.getByText(/würfel \[Seiten\]/).waitFor();
  await lokal.getByText('Nur du siehst diese Nachricht.').waitFor();
  assert.equal(await lokal.locator('.blase__name').textContent(), 'Klasse8TBot');
  assert.equal(await page.getByRole('dialog').count(), 0, 'kein Fenster');
  assert.equal(b.nachrichten.length, vorher, '/hilfe schreibt nichts in den Kanal');
  await foto(page, 'bots-lokal');
  await lokal.getByRole('button', { name: /löschen/i }).click();
  await lokal.waitFor({ state: 'detached' });
  ok('/hilfe: Nachricht von Klasse8TBot nur für mich, mit „Löschen“, nichts gespeichert');

  // Fehler: ebenfalls vom Bot, nur für mich; der Text bleibt im Feld
  await senden('/gibtsnicht');
  await lokal.getByText(/Den Befehl \/gibtsnicht gibt es nicht/).waitFor();
  assert.equal(await feld.inputValue(), '/gibtsnicht', 'Text bleibt zum Korrigieren stehen');
  await lokal.getByRole('button', { name: /löschen/i }).click();
  await lokal.waitFor({ state: 'detached' });
  ok('Unbekannter Befehl: Antwort vom Bot nur für mich, Text bleibt stehen');

  // Vorschlagsliste: „/“ zeigt nur meine Befehle, Tippen filtert, Pfeile + Enter übernehmen, Antippen auch
  await feld.fill('');
  await feld.fill('/');
  const optionen = page.getByRole('listbox', { name: 'Befehle' }).getByRole('option');
  await optionen.first().waitFor();
  assert.equal(await optionen.count(), 3, 'Mitglied sieht würfel, umfrage, hilfe – nicht mute/sticker');
  assert.match(await feld.getAttribute('aria-activedescendant'), /^vorschlaege-\d+-0$/, 'markierter Eintrag ist per aria-activedescendant verknüpft');
  await foto(page, 'bots-vorschlaege');
  await feld.fill('/u');
  assert.equal(await optionen.count(), 1);
  await feld.press('Enter'); // übernimmt statt zu senden
  assert.equal(await feld.inputValue(), '/umfrage ');
  assert.equal(await optionen.count(), 0, 'Liste zu, sobald ein Leerzeichen folgt');
  await feld.fill('/');
  await feld.press('ArrowDown');
  await feld.press('Tab');
  assert.equal(await feld.inputValue(), '/umfrage ', 'Pfeil runter wählt den zweiten Eintrag');
  await feld.fill('/');
  await optionen.filter({ hasText: '/hilfe' }).click(); // antippen
  assert.equal(await feld.inputValue(), '/hilfe ');
  await feld.fill('/');
  await feld.press('Escape');
  assert.equal(await optionen.count(), 0, 'Esc schließt');
  await feld.fill('/xyz');
  assert.equal(await optionen.count(), 0, 'nichts Passendes → keine Liste');
  await feld.fill('');
  ok('Vorschlagsliste: nur erlaubte Befehle, filtern, Pfeile/Enter/Tab/Antippen übernehmen, Esc schließt');

  assert.deepEqual(csp(probleme), []);
  await ctx.close();
} catch (e) {
  fehler = 1;
  console.error(e);
}
await beenden(fehler);
