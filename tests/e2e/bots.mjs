// Ende-zu-Ende-Test: Bots – Klasse8TBot (Name, Bild), Vorschlagsliste beim „/“ (Befehle, Personen, Dauer), Umfrage mit Abstimmen,
// Antworten nur für mich (/hilfe, Fehler) mit Löschen-Knopf.
// Die Befehls-Logik selbst prüfen die Node-Tests (supabase/functions/_shared/bot.test.ts); hier geht es um die Oberfläche.
// Start: node tests/e2e/bots.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
try {
  const b = daten();
  const { ctx, page, probleme } = await oeffnen(b);
  await page.getByRole('link', { name: /allgemein/ }).click();
  const v = verlauf(page);
  await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  const feld = page.getByRole('textbox', { name: 'Nachricht schreiben' });
  const senden = async (text) => { await feld.fill(text); await page.getByRole('button', { name: 'Senden' }).click(); }; // mobil sendet Enter nicht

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
  assert.deepEqual(b.aufrufe.eingefuegt.filter((m) => m.kind === 'text' && m.body?.startsWith('/')), [], 'Befehl wird nicht als Text gesendet');
  assert.equal(await feld.inputValue(), '', 'Feld ist leer');
  await v.locator('article.nachricht--bot .blase__marke', { hasText: 'BOT' }).first().waitFor();
  assert.equal(await v.locator('article.nachricht--bot .blase__name').first().textContent(), 'Klasse8TBot', 'ein einziger Bot mit festem Namen');
  await v.locator('article.nachricht--bot img.avatar__bild[src$="klasse8t-bot.jpg"]').first().waitFor();
  ok('Bot-Nachricht: BOT-Marke, fester Name Klasse8TBot, Bild, nichts als Text gesendet');

  // /hilfe: Antwort von Klasse8TBot nur für mich – steht im Verlauf (kein Fenster), nichts wird gespeichert, „Löschen“ entfernt sie
  const vorher = b.nachrichten.length;
  await senden('/hilfe');
  const lokal = v.locator('article.nachricht--lokal');
  await lokal.getByText(/\/umfrage Frage/).waitFor();
  await lokal.getByText('Nur du siehst diese Nachricht.').waitFor();
  assert.equal(await lokal.locator('.blase__name').textContent(), 'Klasse8TBot');
  assert.equal(await page.getByRole('dialog').count(), 0, 'kein Fenster');
  assert.equal(b.nachrichten.length, vorher, '/hilfe schreibt nichts in den Kanal');
  await foto(page, 'bots-lokal');
  await lokal.getByRole('button', { name: /löschen/i }).click();
  await lokal.waitFor({ state: 'detached' });
  ok('/hilfe: Nachricht von Klasse8TBot nur für mich, mit „Löschen“, nichts gespeichert');
  await senden('/poll Kino? | Ja | Nein');
  await page.getByRole('log').getByText('Kino?').first().waitFor();
  ok('/poll startet eine Umfrage wie /umfrage');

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
  const optionen = page.getByRole('listbox', { name: 'Vorschläge' }).getByRole('option');
  await optionen.first().waitFor();
  assert.equal(await optionen.count(), 2, 'Mitglied sieht umfrage, hilfe – nicht event (Moderation), würfel (abgeschaltet), mute, sticker');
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
  assert.equal(await feld.inputValue(), '/umfrage ', 'einmal Pfeil runter wählt den zweiten Eintrag');
  // Englische Namen: /poll und /help (Migration 0025)
  await feld.fill('/po');
  assert.deepEqual(await optionen.locator('.vorschlag__befehl').allTextContents(), ['/poll']);
  await feld.press('Enter');
  assert.equal(await feld.inputValue(), '/poll ');
  await feld.fill('/he');
  assert.deepEqual(await optionen.locator('.vorschlag__befehl').allTextContents(), ['/help']);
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

  // Als Admin: /mute → Personen (nicht ich selbst), danach die Dauer; /sticker → Einstellungen
  const b2 = daten(EMANUEL);
  const z = await oeffnen(b2);
  await z.page.getByRole('link', { name: /allgemein/ }).click();
  await verlauf(z.page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  const f2 = z.page.getByRole('textbox', { name: 'Nachricht schreiben' });
  const o2 = z.page.getByRole('listbox', { name: 'Vorschläge' }).getByRole('option');
  await f2.fill('/mute ');
  await o2.first().waitFor();
  assert.deepEqual(await o2.locator('.vorschlag__befehl').allTextContents(), ['Lena', 'Noah'], 'alle außer mir, alphabetisch');
  await f2.fill('/mute le');
  assert.equal(await o2.count(), 1);
  await f2.press('Enter'); // Name übernehmen
  assert.equal(await f2.inputValue(), '/mute Lena ');
  assert.deepEqual(await o2.locator('.vorschlag__befehl').allTextContents(), ['10 Minuten', '1 Stunde', '1 Tag', '7 Tage', 'Stummschaltung aufheben']);
  await foto(z.page, 'bots-dauer');
  await o2.filter({ hasText: '1 Stunde' }).click(); // antippen
  assert.equal(await f2.inputValue(), '/mute Lena 1h');
  await f2.fill('/mute Lena 1');
  assert.deepEqual(await o2.locator('.vorschlag__befehl').allTextContents(), ['10 Minuten', '1 Stunde', '1 Tag'], 'Dauer wird beim Tippen gefiltert');
  await f2.fill('/stumm Noah a');
  assert.deepEqual(await o2.locator('.vorschlag__befehl').allTextContents(), ['Stummschaltung aufheben'], 'Alias /stumm geht auch');
  await f2.fill('/sticker ');
  assert.equal(await o2.count(), 6);
  await f2.fill('/sticker up');
  assert.deepEqual(await o2.locator('.vorschlag__text').allTextContents(), ['upload an', 'upload aus']);
  // /event: Titel → Datum und Aufgaben → weitere Aufgaben
  await f2.fill('/event ');
  assert.ok((await o2.locator('.vorschlag__befehl').allTextContents()).includes('Klassenfrühstück'), 'Titel-Vorschläge');
  await f2.fill('/event Ausflug | ');
  const feldTitel = await o2.locator('.vorschlag__befehl').allTextContents();
  assert.ok(feldTitel.includes('Morgen') && feldTitel.includes('Kuchen (3)'), 'Datum und Aufgaben im zweiten Feld');
  await o2.filter({ hasText: 'Kuchen (3)' }).click();
  assert.equal(await f2.inputValue(), '/event Ausflug | Kuchen (3)');
  await f2.fill('/event Ausflug | Kuchen (3) | ');
  const rest = await o2.locator('.vorschlag__befehl').allTextContents();
  assert.ok(!rest.includes('Kuchen (3)') && !rest.includes('Morgen') && rest.includes('Getränke (2)'), 'Benutztes und Datum fallen weg');
  await f2.fill('/umfrage ');
  assert.equal(await o2.count(), 0, 'bei /umfrage gibt es nichts vorzuschlagen');
  ok('Vorschläge nach dem Befehl: /mute → Personen → Dauer, /stumm, /sticker → Einstellungen');

  // @-Erwähnungen: Vorschlagsliste an der Schreibmarke, Einfügen, Hervorhebung, Markierung bei mir
  await f2.fill('Hallo @le');
  assert.deepEqual(await o2.locator('.vorschlag__befehl').allTextContents(), ['Lena']);
  await f2.press('Enter'); // übernimmt statt zu senden
  assert.equal(await f2.inputValue(), 'Hallo @Lena ');
  assert.equal(await o2.count(), 0, 'Liste zu nach dem Einfügen');
  await f2.fill('@');
  assert.deepEqual(await o2.locator('.vorschlag__befehl').allTextContents(), ['alle', 'Moderation', 'Admins', 'shop', 'Lena', 'Noah'], 'Gruppen (Admin sieht auch @alle und @shop) und alle Personen außer mir');
  await f2.fill('Mail an a@b.de');
  assert.equal(await o2.count(), 0, 'E-Mail-Adresse ist keine Erwähnung');
  await f2.fill('@Noah hi, siehe @Lena');
  await z.page.getByRole('button', { name: 'Senden' }).click();
  const ev = verlauf(z.page);
  await ev.locator('.erwaehnung', { hasText: '@Noah' }).waitFor();
  assert.deepEqual(await ev.locator('.erwaehnung').allTextContents(), ['@Noah', '@Lena']);
  assert.equal(await ev.locator('.erwaehnung--ich').count(), 0, 'andere sind normal hervorgehoben');
  const satz = { id: 'm-erw', channel_id: 'c-allgemein', author_id: '00000000-0000-0000-0000-000000000003', bot_slug: null, kind: 'text', body: 'Hey @Emanuel, hast du kurz Zeit?', reply_to: null, created_at: new Date().toISOString(), edited_at: null, deleted_at: null, deleted_by: null };
  b2.nachrichten.push(satz); b2.push('messages', 'INSERT', satz);
  const erw = ev.locator('article.nachricht--erwaehnt', { hasText: 'hast du kurz Zeit' });
  await erw.waitFor();
  await erw.locator('.erwaehnung--ich', { hasText: '@Emanuel' }).waitFor();
  assert.equal(await ev.locator('article.nachricht--erwaehnt').count(), 1, 'nur die Nachricht, in der ich erwähnt werde');
  await foto(z.page, 'bots-erwaehnung');
  ok('@-Erwähnungen: Liste an der Schreibmarke, Einfügen, Hervorhebung, Markierung der Nachricht an mich');

  // Termin-Karte (Liste in WerMachtWas): Stand kommt von der Funktion „event“, Eintragen ruft sie auf
  const stand = { geloescht: false, items: { 'it-1': [{ name: 'Lena', verified: true, ich: false }], 'it-2': [] } };
  const eaufrufe = [];
  await z.page.route('**/functions/v1/event', async (route) => {
    const body = route.request().postDataJSON();
    eaufrufe.push(body);
    if (body.aktion === 'set') stand.items['it-2'] = body.join ? [{ name: 'Emanuel', verified: true, ich: true }] : [];
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ stand: { 'm-ev': stand } }) });
  });
  const ev1 = { id: 'm-ev', channel_id: 'c-allgemein', author_id: null, bot_slug: 'event', kind: 'poll', body: 'Frühstück', reply_to: null, payload: { by: '00000000-0000-0000-0000-000000000003', question: 'Frühstück', datum: '12.3.', options: ['Kuchen', 'Getränke'], max: [1, null], event: true, wmw: { list_id: 'l-1', items: ['it-1', 'it-2'], url: 'https://scharfzahn.github.io/WerMachtWas/klasse8t' } }, tally: {}, created_at: new Date().toISOString(), edited_at: null, deleted_at: null, deleted_by: null };
  b2.nachrichten.push(ev1); b2.push('messages', 'INSERT', ev1);
  const karte = ev.locator('.event', { hasText: 'Frühstück' });
  await karte.waitFor();
  await karte.getByText('Lena').waitFor();
  await karte.locator('.event__haken').waitFor();
  assert.equal(await karte.getByRole('button', { name: /Kuchen: schon voll/ }).isDisabled(), true, 'Kuchen ist voll');
  await karte.getByRole('link', { name: /WerMachtWas/ }).waitFor();
  await karte.getByRole('button', { name: /Getränke: ich mach das/ }).click();
  await karte.getByRole('button', { name: /Getränke: abgeben/ }).waitFor();
  assert.deepEqual(eaufrufe.at(-1), { aktion: 'set', id: 'm-ev', option: 1, join: true });
  await karte.getByRole('button', { name: /Getränke: abgeben/ }).click();
  await karte.getByRole('button', { name: /Getränke: ich mach das/ }).waitFor();
  await foto(z.page, 'bots-event');
  ok('Termin-Karte: Namen mit ✓ aus WerMachtWas, volle Aufgabe gesperrt, eintragen und abgeben, Link zur Liste');

  // Eintragliste (/event ohne Aufgaben): Eintrag schreiben, mit Namen und ✓ sehen, eigenen wieder löschen
  const liste = { geloescht: false, liste: true, eintraege: [{ id: 'e-1', what: 'Brötchen', name: 'Lena', verified: true, ich: false }] };
  await z.page.unroute('**/functions/v1/event');
  await z.page.route('**/functions/v1/event', async (route) => {
    const body = route.request().postDataJSON();
    eaufrufe.push(body);
    if (body.aktion === 'add') liste.eintraege.push({ id: 'e-2', what: body.text, name: 'Emanuel', verified: true, ich: true });
    if (body.aktion === 'remove') liste.eintraege = liste.eintraege.filter((x) => x.id !== body.eintrag);
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ stand: { 'm-li': liste } }) });
  });
  const ev2 = { id: 'm-li', channel_id: 'c-allgemein', author_id: null, bot_slug: 'event', kind: 'poll', body: 'Grillen', reply_to: null, payload: { by: '00000000-0000-0000-0000-000000000003', question: 'Grillen', datum: '5.6.', options: [], max: [], event: true, liste: true, wmw: { list_id: 'l-2', url: 'https://scharfzahn.github.io/WerMachtWas/klasse8t' } }, tally: {}, created_at: new Date().toISOString(), edited_at: null, deleted_at: null, deleted_by: null };
  b2.nachrichten.push(ev2); b2.push('messages', 'INSERT', ev2);
  const lk = ev.locator('.event', { hasText: 'Grillen' });
  await lk.getByText('Brötchen').waitFor();
  await lk.locator('.event__haken').waitFor();
  assert.equal(await lk.getByRole('button', { name: /entfernen/ }).count(), 0, 'fremde Einträge kann ich nicht löschen');
  await lk.getByLabel('Was bringst du mit?').fill('Würstchen');
  await lk.getByLabel('Was bringst du mit?').press('Enter');
  await lk.getByText('Würstchen').waitFor();
  assert.deepEqual(eaufrufe.at(-1), { aktion: 'add', id: 'm-li', text: 'Würstchen' });
  assert.equal(await lk.getByLabel('Was bringst du mit?').inputValue(), '', 'Feld leer nach dem Eintragen');
  await lk.getByRole('button', { name: 'Würstchen entfernen' }).click();
  await lk.getByText('Würstchen').waitFor({ state: 'detached' });
  assert.deepEqual(eaufrufe.at(-1), { aktion: 'remove', id: 'm-li', eintrag: 'e-2' });
  await foto(z.page, 'bots-eintragliste');
  ok('Eintragliste: Einträge mit Namen und ✓, eintragen per Enter, nur eigene löschbar');
  await z.ctx.close();
} catch (e) {
  fehler = 1;
  console.error(e);
}
await beenden(fehler);
