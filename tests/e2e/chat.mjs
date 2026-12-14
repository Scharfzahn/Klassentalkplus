// Ende-zu-Ende-Test des Chats im echten Browser: Kanäle, Verlauf, Senden, Antworten, Bearbeiten,
// Löschen, Echtzeit, Rechte. Supabase wird nachgebaut (fake-supabase.mjs), getestet wird die App selbst.
// Start: node tests/e2e/chat.mjs   (Bildschirmfotos landen in $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { installieren, neuesBackend } from './fake-supabase.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = fileURLToPath(new URL('../../app/', import.meta.url));
const SHOTS = process.env.KF_SHOTS;
const SB_HOST = new URL(readFileSync(new URL('../../app/js/config.js', import.meta.url), 'utf8').match(/supabaseUrl: '([^']+)'/)[1]).host;
const TYPEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const pfad = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const datei = join(APP, pfad.endsWith('/') ? `${pfad}index.html` : pfad);
    res.writeHead(200, { 'Content-Type': TYPEN[extname(datei)] ?? 'application/octet-stream' }).end(await readFile(datei));
  } catch { res.writeHead(404).end('nicht gefunden'); }
}).listen(0);
const ORIGIN = `http://localhost:${server.address().port}`;

const person = (n, name, role = 'member') => ({ id: `00000000-0000-0000-0000-00000000000${n}`, display_name: name, role, status_manual: null, muted_until: null });
const NOAH = person(1, 'Noah', 'member');
const EMANUEL = person(2, 'Emanuel', 'admin');
const LENA = person(3, 'Lena', 'member');
const KANAL = (name, position, extra = {}) => ({ id: `c-${name}`, name, topic: null, is_announcement: false, min_read_role: 'member', min_write_role: 'member', position, ...extra });
const vor = (min) => new Date(Date.now() - min * 60_000).toISOString();
let nr = 0;
const nachricht = (kanal, von, body, min, extra = {}) => ({
  id: `m-${++nr}`, channel_id: `c-${kanal}`, author_id: von?.id ?? null, bot_slug: null, kind: 'text', body, reply_to: null,
  created_at: vor(min), edited_at: null, deleted_at: null, deleted_by: null, ...extra,
});

function daten(ich = NOAH) {
  nr = 0;
  const kanaele = [
    KANAL('ankündigungen', 1, { is_announcement: true, min_write_role: 'admin', topic: 'Nur Admins schreiben' }),
    KANAL('allgemein', 2, { topic: 'Alles Mögliche' }),
    KANAL('hausaufgaben', 3),
  ];
  const nachrichten = [
    nachricht('ankündigungen', EMANUEL, 'Willkommen bei KlassenTalk+! 🎉', 60 * 30),
    nachricht('allgemein', LENA, 'Hat jemand die Mathe-Hausaufgabe?', 26 * 60),
    nachricht('allgemein', EMANUEL, 'Seite 42, Aufgabe 3 bis 5', 25 * 60),
    nachricht('allgemein', LENA, 'Danke!', 25 * 60 - 1),
    nachricht('allgemein', LENA, 'Hier die Anleitung: https://example.org/mathe, falls du sie brauchst.', 25 * 60 - 2),
    nachricht('allgemein', EMANUEL, 'Wer kommt heute zum Lernen?', 12),
    nachricht('allgemein', LENA, 'Ich! 🙋', 11, { reply_to: 'm-6' }),
    nachricht('allgemein', NOAH, 'Ich auch, bin um 15 Uhr da.', 9),
  ];
  const leute = [NOAH, EMANUEL, LENA].map((p) => ({ ...p })); // Kopien: Szenarien dürfen sich nicht beeinflussen
  const b = neuesBackend({ ich: leute.find((p) => p.id === ich.id), leute, kanaele, nachrichten });
  b.ungelesen = { 'c-allgemein': 2, 'c-ankündigungen': 1 };
  return b;
}

const browser = await chromium.launch();
let fehler = 0;
const ok = (t) => console.log('ok  ', t);
const csp = (p) => p.filter((t) => /content security policy|refused to/i.test(t));

async function oeffnen(b, { breit = false, dunkel = false } = {}) {
  const ctx = await browser.newContext({
    viewport: breit ? { width: 1100, height: 760 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !breit, hasTouch: !breit,
    colorScheme: dunkel ? 'dark' : 'light', locale: 'de-DE', timezoneId: 'Europe/Berlin',
  });
  const page = await ctx.newPage();
  const probleme = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) probleme.push(m.text()); });
  page.on('pageerror', (e) => probleme.push(`pageerror: ${e.message}`));
  await ctx.route('https://schulplaner.cyou/**', (route) => {
    const u = new URL(route.request().url());
    return route.fulfill({ status: 303, headers: { location: `${u.searchParams.get('zurueck')}#${new URLSearchParams({ sp: 'A.B', state: u.searchParams.get('state') })}` } });
  });
  await installieren(ctx, SB_HOST, b);
  await page.goto(`${ORIGIN}/`);
  await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).click();
  await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
  return { ctx, page, probleme };
}
const foto = async (page, name) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const verlauf = (page) => page.getByRole('log');
const warten = (page, ms = 700) => page.waitForTimeout(ms);

try {
  // 1) Kanalliste mit Ungelesen-Zählern
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    const liste = page.getByRole('navigation', { name: 'Kanäle' });
    await liste.getByText('allgemein').waitFor();
    assert.equal(await liste.getByRole('link').count(), 3);
    await liste.getByLabel('2 ungelesen').waitFor();
    await liste.getByLabel('1 ungelesen').waitFor();
    await foto(page, 'chat-kanaele');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    assert.equal(await page.title(), '(3) KlassenTalk+');
    ok('Kanalliste mit Ungelesen-Zählern und Titel-Zähler');
    await ctx.close();
  }

  // 2) Kanal öffnen: Verlauf, Datumstrenner, Zitat, Link, gelesen melden
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    assert.match(page.url(), /#\/k\/allgemein$/);
    assert.ok(await v.getByText('Gestern').count() >= 1 || await v.getByRole('separator').count() >= 2, 'Datumstrenner');
    assert.equal(await v.getByRole('separator').filter({ hasText: 'Heute' }).count(), 1);
    // Zitat in Lenas Antwort
    const zitat = v.locator('.zitat');
    assert.equal(await zitat.count(), 1);
    assert.match(await zitat.innerText(), /Emanuel[\s\S]*Wer kommt heute zum Lernen\?/);
    // Link
    const link = v.getByRole('link', { name: 'https://example.org/mathe' });
    assert.equal(await link.getAttribute('href'), 'https://example.org/mathe');
    assert.match(await link.getAttribute('rel'), /noopener/);
    // Gruppierung: "Danke!" und die Anleitung stammen von Lena in kurzer Folge → ohne zweiten Namen
    assert.equal(await v.locator('.nachricht--gleich').count() >= 1, true);
    // Zeilenumbruch in Text darf nichts einschleusen
    await page.waitForTimeout(700);
    assert.equal(b.aufrufe.markRead.length >= 1, true, 'mark_read wurde gemeldet');
    assert.equal(b.aufrufe.markRead.at(-1).cid, 'c-allgemein');
    assert.equal(await page.getByLabel('2 ungelesen').count(), 0, 'Zähler weg');
    await foto(page, 'chat-verlauf-hell');
    assert.deepEqual(csp(probleme), []);
    ok('Verlauf: Datumstrenner, Zitat, Link, Gruppierung, als gelesen gemeldet');
    // Zurück zur Liste
    await page.getByRole('link', { name: 'Zurück zu den Kanälen' }).click();
    await page.getByRole('navigation', { name: 'Kanäle' }).getByText('hausaufgaben').waitFor();
    assert.match(page.url(), /#\/$/);
    ok('Zurück-Pfeil führt zur Kanalliste');
    await ctx.close();
  }

  // 3) Senden, Antworten, Bearbeiten, Löschen (eigene Nachrichten)
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.getByText('Ich auch, bin um 15 Uhr da.').waitFor();
    const feld = page.getByLabel('Nachricht schreiben');
    await feld.fill('Bis gleich! 👋');
    await page.getByRole('button', { name: 'Senden' }).click();
    await v.getByText('Bis gleich! 👋').waitFor();
    assert.equal(b.aufrufe.eingefuegt.at(-1).body, 'Bis gleich! 👋');
    assert.equal(b.aufrufe.eingefuegt.at(-1).channel_id, 'c-allgemein');
    assert.equal(await v.getByText('Bis gleich! 👋').count(), 1, 'nicht doppelt (Antwort + Echtzeit-Ereignis)');
    assert.equal(await feld.inputValue(), '');
    ok('Senden: erscheint genau einmal, Feld leer, an richtigen Kanal');

    // Antworten auf Emanuel
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Antworten/ }).click();
    await page.getByText('Antwort an Emanuel').waitFor();
    await feld.fill('Ich komme später.');
    await page.getByRole('button', { name: 'Senden' }).click();
    await v.getByText('Ich komme später.').waitFor();
    assert.equal(b.aufrufe.eingefuegt.at(-1).reply_to, 'm-6');
    assert.equal(await page.getByText('Antwort an Emanuel').count(), 0, 'Banner nach dem Senden weg');
    ok('Antworten: reply_to gesetzt, Banner verschwindet');

    // Bearbeiten
    await v.getByText('Bis gleich! 👋').click();
    await page.getByRole('dialog').getByRole('button', { name: /Bearbeiten/ }).click();
    await page.getByText('Nachricht bearbeiten').waitFor();
    assert.equal(await feld.inputValue(), 'Bis gleich! 👋');
    await feld.fill('Bis gleich!');
    await page.getByRole('button', { name: 'Senden' }).click();
    await v.getByText('Bis gleich!', { exact: true }).waitFor();
    await v.getByText('bearbeitet').first().waitFor();
    ok('Bearbeiten: Text ersetzt, "bearbeitet" erscheint');

    // Löschen
    await v.getByText('Ich komme später.').click();
    await page.getByRole('dialog').getByRole('button', { name: /Löschen/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
    await v.getByText('Diese Nachricht wurde gelöscht.').waitFor();
    assert.equal(b.aufrufe.geloescht.length, 1);
    assert.equal(await v.getByText('Ich komme später.').count(), 0);
    await foto(page, 'chat-nach-aktionen');
    ok('Löschen: nach Rückfrage durch Platzhalter ersetzt');

    // Fremde Nachricht: Noah ist nur Mitglied → keine Lösch-/Bearbeiten-Aktion
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).click();
    const blatt = page.getByRole('dialog');
    await blatt.getByRole('button', { name: /Antworten/ }).waitFor();
    assert.equal(await blatt.getByRole('button', { name: /Löschen/ }).count(), 0);
    assert.equal(await blatt.getByRole('button', { name: /Bearbeiten/ }).count(), 0);
    await blatt.getByRole('button', { name: 'Abbrechen' }).click();
    ok('Mitglied kann fremde Nachrichten weder löschen noch bearbeiten');
    assert.deepEqual(csp(probleme), []);
    await ctx.close();
  }

  // 4) Echtzeit: fremde Nachricht erscheint live; beim Hochscrollen kommt die "neu"-Pille
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.getByText('Ich auch, bin um 15 Uhr da.').waitFor();
    await page.waitForTimeout(800);
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, body: 'Live-Nachricht von Lena' });
    await v.getByText('Live-Nachricht von Lena').waitFor({ timeout: 5000 });
    ok('Echtzeit: fremde Nachricht erscheint ohne Neuladen');

    // viele Nachrichten, damit man hochscrollen kann
    for (let i = 0; i < 25; i++) b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: EMANUEL.id, body: `Füller ${i}` });
    await v.getByText('Füller 24').waitFor();
    await v.evaluate((n) => { n.scrollTop = 0; });
    await page.waitForTimeout(300);
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, body: 'Neu, während du oben liest' });
    const pille = page.getByRole('button', { name: /neue Nachricht/ });
    await pille.waitFor();
    assert.match(await pille.innerText(), /1 neue Nachricht$/);
    await foto(page, 'chat-pille');
    await pille.click();
    await v.getByText('Neu, während du oben liest').waitFor();
    await page.waitForTimeout(500);
    assert.equal(await pille.isHidden(), true);
    ok('Hochgescrollt: "↓ neue Nachricht"-Pille, Klick springt nach unten');

    // Andere Kanäle: Nachricht dort zählt als ungelesen
    b.fremdeNachricht({ channel_id: 'c-hausaufgaben', author_id: LENA.id, body: 'Mathe fertig' });
    await page.getByRole('navigation', { name: 'Kanäle' }).getByLabel('1 ungelesen').first().waitFor();
    ok('Nachricht in anderem Kanal erhöht dessen Zähler');
    await ctx.close();
  }

  // 5) Ankündigungen: Mitglied darf nicht schreiben, Admin schon
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /ankündigungen/ }).click();
    await verlauf(page).getByText('Willkommen bei KlassenTalk+!').waitFor();
    await page.getByText('Hier schreiben nur Admins.').waitFor();
    assert.equal(await page.getByLabel('Nachricht schreiben').isVisible(), false, 'Eingabefeld unsichtbar');
    ok('Ankündigungen: Mitglied sieht Hinweis statt Eingabefeld');
    await ctx.close();

    const b2 = daten(EMANUEL);
    const s2 = await oeffnen(b2);
    await s2.page.getByRole('link', { name: /ankündigungen/ }).click();
    await s2.page.getByLabel('Nachricht schreiben').waitFor();
    await s2.page.getByLabel('Nachricht schreiben').fill('Morgen Wandertag!');
    await s2.page.getByRole('button', { name: 'Senden' }).click();
    await verlauf(s2.page).getByText('Morgen Wandertag!').waitFor();
    ok('Ankündigungen: Admin darf schreiben');
    // Admin darf fremde Nachrichten löschen
    await verlauf(s2.page).getByText('Willkommen bei KlassenTalk+!').click();
    await s2.page.getByRole('dialog').getByRole('button', { name: /Löschen/ }).waitFor();
    ok('Admin sieht "Löschen" an fremden Nachrichten');
    await s2.ctx.close();
  }

  // 6) Stummgeschaltet
  {
    const b = daten();
    b.leute[0].muted_until = new Date(Date.now() + 3600_000).toISOString();
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    await page.getByText(/Du bist stummgeschaltet bis/).waitFor();
    assert.equal(await page.getByLabel('Nachricht schreiben').isVisible(), false, 'Eingabefeld unsichtbar');
    ok('Stummgeschaltet: Eingabe gesperrt mit Uhrzeit');
    await ctx.close();
  }

  // 7) Breiter Bildschirm: Liste und Chat nebeneinander, erster Kanal automatisch offen
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    assert.match(page.url(), /#\/k\/allgemein$/);
    assert.equal(await page.getByRole('navigation', { name: 'Kanäle' }).isVisible(), true);
    assert.equal(await page.getByRole('link', { name: 'Zurück zu den Kanälen' }).isVisible(), false);
    await foto(page, 'chat-breit-hell');
    assert.deepEqual(csp(probleme), []);
    ok('Breit: zweispaltig, "allgemein" automatisch geöffnet');
    await ctx.close();
  }

  // 8) Dunkelmodus + Verbindungsabbruch-Hinweis
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { dunkel: true });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await foto(page, 'chat-verlauf-dunkel');
    await ctx.setOffline(true);
    await page.getByRole('status').filter({ hasText: 'Keine Verbindung' }).waitFor();
    await ctx.setOffline(false);
    await page.getByRole('status').filter({ hasText: 'Keine Verbindung' }).waitFor({ state: 'hidden' });
    ok('Dunkelmodus; Offline-Hinweis erscheint und verschwindet wieder');
    await ctx.close();
  }
  console.log('\nALLE CHAT-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 6).join('\n') ?? e.message);
} finally {
  await browser.close();
  server.close();
  process.exit(fehler ? 1 : 0);
}
