// Ende-zu-Ende-Test: /clear (Migration 0046). Moderation und Admins löschen im Kanal die letzten N Nachrichten oder, ohne Zahl, alle.
// Mit Rückfrage; Moderation lässt Nachrichten von Admins stehen; Mitglieder dürfen es nicht. Die Rangregeln der Datenbank prüft supabase/tests.
// Start: node tests/e2e/clear.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

const oeffneKanal = async (page) => {
  await page.getByRole('link', { name: /allgemein/ }).click();
  const v = verlauf(page);
  await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  const feld = page.getByRole('textbox', { name: 'Nachricht schreiben' });
  const senden = async (text) => { await feld.fill(text); await page.getByRole('button', { name: 'Senden' }).click(); }; // mobil sendet Enter nicht
  return { v, feld, senden };
};
const platzhalter = (v) => v.getByText('Diese Nachricht wurde gelöscht.').count();

let fehler = 0;
try {
  // 1) Admin: mit Zahl (erst abbrechen, dann löschen), ohne Zahl, ungültige Eingabe
  {
    const b = daten(EMANUEL);
    const { ctx, page, probleme } = await oeffnen(b);
    const { v, feld, senden } = await oeffneKanal(page);

    const vor = await page.evaluate(async () => { const c = await import('/js/chat.js'); return { klein: c.botVorschlaege('/cl').map((e) => e.titel), args: c.botVorschlaege('/clear ').map((e) => e.einfuegen) }; });
    assert.deepEqual(vor.klein, ['/clear'], 'Admin sieht /clear in den Vorschlägen');
    assert.deepEqual(vor.args, ['/clear alle', '/clear 10', '/clear 20', '/clear 50', '/clear 100'], 'Vorschläge für die Anzahl');

    await senden('/clear 3');
    const frage = page.getByRole('dialog');
    await frage.getByRole('heading', { name: 'Die letzten 3 Nachrichten in #allgemein löschen?' }).waitFor();
    await frage.getByText(/nicht rückgängig/).waitFor();
    assert.equal(await frage.getByText(/bleiben stehen/).count(), 0, 'Admins löschen alles: kein Hinweis auf übersprungene');
    await foto(page, 'clear-frage');
    await frage.getByRole('button', { name: 'Abbrechen' }).click();
    assert.equal(b.aufrufe.leeren, undefined, 'Abbrechen löscht nichts');
    assert.equal(await platzhalter(v), 0);
    assert.equal(await feld.inputValue(), '', 'Befehl ist aus dem Feld');

    await senden('/clear 3');
    await page.getByRole('dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
    await v.locator('article.nachricht--lokal').getByText('3 Nachrichten gelöscht.').waitFor();
    assert.deepEqual(b.aufrufe.leeren, [{ kanal: 'c-allgemein', anzahl: 3 }]);
    assert.equal(await platzhalter(v), 3, 'die letzten drei sind gelöscht');
    assert.equal(b.nachrichten.filter((m) => m.channel_id === 'c-allgemein' && m.deleted_at).length, 3);
    assert.equal(b.aufrufe.eingefuegt.filter((m) => m.body?.startsWith('/')).length, 0, 'der Befehl wird nicht als Nachricht gesendet');
    ok('Admin: /clear 3 fragt nach, Abbrechen löscht nichts, danach sind genau die letzten 3 gelöscht');

    await senden('/clear');
    await page.getByRole('dialog').getByRole('heading', { name: 'Alle Nachrichten in #allgemein löschen?' }).waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
    await v.locator('article.nachricht--lokal').getByText('4 Nachrichten gelöscht.').waitFor();
    assert.equal(b.aufrufe.leeren.at(-1).anzahl, null, 'ohne Zahl = alle');
    assert.equal(await platzhalter(v), 7, 'alle 7 Nachrichten sind gelöscht');
    assert.equal(b.nachrichten.filter((m) => m.channel_id === 'c-allgemein' && !m.deleted_at).length, 0);
    assert.equal(b.nachrichten.filter((m) => m.channel_id === 'c-hausaufgaben' || m.channel_id === 'c-ankündigungen').every((m) => !m.deleted_at), true, 'andere Kanäle bleiben');
    await foto(page, 'clear-alle');
    ok('Admin: /clear ohne Zahl löscht den ganzen Kanal, andere Kanäle bleiben');

    await senden('/clear abc');
    await v.locator('article.nachricht--lokal').getByText(/entweder nichts \(alle Nachrichten\) oder eine Zahl/).waitFor();
    assert.equal(await feld.inputValue(), '/clear abc', 'der Text bleibt zum Korrigieren stehen');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await senden('/clear 0'); // Feld ist noch gefüllt, wird überschrieben
    assert.equal(b.aufrufe.leeren.length, 2, 'ungültige Eingaben rufen nichts auf');
    ok('Admin: ungültige Zahl → Hinweis vom Bot, nichts gelöscht, Text bleibt stehen');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 2) Moderation: Nachrichten von Admins bleiben stehen
  {
    const b = daten();
    b.ich.role = 'moderator'; // Noah als Moderation; Emanuel (Admin) hat zwei Nachrichten in #allgemein
    const { ctx, page } = await oeffnen(b);
    const { v, senden } = await oeffneKanal(page);
    await senden('/clear');
    const frage = page.getByRole('dialog');
    await frage.getByText(/Nachrichten von Admins und anderer Moderation bleiben stehen/).waitFor();
    await frage.getByRole('button', { name: 'Löschen', exact: true }).click();
    await v.locator('article.nachricht--lokal').getByText(/5 Nachrichten gelöscht\. 2 von Admins oder anderer Moderation bleiben stehen\./).waitFor();
    assert.equal(await platzhalter(v), 5);
    await v.locator('.blase__text', { hasText: 'Seite 42, Aufgabe 3 bis 5' }).waitFor();
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    ok('Moderation: /clear löscht 5, die 2 Admin-Nachrichten bleiben stehen (Hinweis dazu)');
    await ctx.close();
  }
  // 3) Mitglied: kein Befehl in den Vorschlägen, Eingabe wird abgewiesen
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    const { v, feld, senden } = await oeffneKanal(page);
    const vorschlaege = await page.evaluate(async () => (await import('/js/chat.js')).botVorschlaege('/cl').length);
    assert.equal(vorschlaege, 0, 'Mitglieder sehen /clear nicht');
    await senden('/clear 2');
    await v.locator('article.nachricht--lokal').getByText('/clear dürfen nur Moderation und Admins nutzen.').waitFor();
    assert.equal(b.aufrufe.leeren, undefined, 'es wird nichts aufgerufen');
    assert.equal(await platzhalter(v), 0);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await feld.inputValue(), '/clear 2');
    ok('Mitglied: /clear nicht vorgeschlagen, abgewiesen, nichts gelöscht');
    await ctx.close();
  }
  console.log('\nALLE CLEAR-TESTS BESTANDEN');
} catch (e) {
  fehler++; console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
