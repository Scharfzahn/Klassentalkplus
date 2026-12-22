// Ende-zu-Ende-Test: Komfort am PC – Alt+Pfeil wechselt Kanäle, Lostippen füllt das Nachrichtenfeld, Rechtsklick öffnet die Aktionen,
// Desktop-App bekommt Zahl und Symbol der ungelesenen Nachrichten.
// Start: node tests/e2e/pc.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { LENA, csp, daten, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};

try {
  const b = daten();
  const { ctx, page, probleme } = await oeffnen(b, {
    breit: true,
    vorStart: ({ page: p }) => p.addInitScript(() => {
      window.klassentalkDesktop = { ist: true, beiSpielWechsel: () => () => {}, setzeUngelesen: (...a) => { (window.__ungelesen ??= []).push(a); } };
    }),
  });
  const hash = () => page.evaluate(() => location.hash);
  await page.getByRole('link', { name: /allgemein/ }).click();
  await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  const start = await hash();

  // Alt+↓ / Alt+↑ wechseln den Kanal
  await page.keyboard.press('Alt+ArrowDown');
  await warteBis(async () => (await hash()) !== start, 'Alt+↓ wechselt den Kanal');
  const zweiter = await hash();
  await page.keyboard.press('Alt+ArrowUp');
  await warteBis(async () => (await hash()) === start, 'Alt+↑ geht zurück');
  assert.notEqual(zweiter, start);
  await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
  await page.waitForTimeout(400); // Kanal ist fertig aufgebaut
  ok('Alt+↓ / Alt+↑ wechseln den Kanal');

  // Lostippen landet im Nachrichtenfeld
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.type('Hallo');
  assert.equal(await page.locator('textarea.eingabe__feld').inputValue(), 'Hallo');
  await page.locator('textarea.eingabe__feld').fill('');
  ok('Einfach lostippen schreibt ins Nachrichtenfeld');

  // Rechtsklick auf eine Nachricht öffnet die Aktionen; mit markiertem Text bleibt das Browser-Menü
  const nachricht = verlauf(page).locator('.blase--aktiv').filter({ has: page.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }) }).first();
  await nachricht.click({ button: 'right' });
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  ok('Rechtsklick auf eine Nachricht öffnet die Aktionen');

  // Desktop-App: Zahl + Symbol
  b.fremdeNachricht({ channel_id: 'c-hausaufgaben', author_id: LENA.id, body: 'ping eins' });
  b.fremdeNachricht({ channel_id: 'c-hausaufgaben', author_id: LENA.id, body: '@Noah ping zwei' });
  await warteBis(() => page.evaluate(() => (window.__ungelesen ?? []).some((a) => a[0] >= 2)), 'Brücke bekommt die Zahl');
  const letzte = await page.evaluate(() => window.__ungelesen.at(-1));
  assert.ok(letzte[0] >= 2 && /^data:image\/png;base64,/.test(letzte[2]), 'Zahl und PNG-Symbol');
  ok('Desktop-Brücke bekommt Zahl und Symbol der ungelesenen Nachrichten');
  // Download-Hinweis: nur am Windows-PC (hier: Linux-Browser → keiner)
  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  assert.equal(await page.getByRole('link', { name: 'Für Windows herunterladen' }).count(), 0, 'kein Download-Knopf ausserhalb von Windows');
  await page.keyboard.press('Escape');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();
  {
    const b2 = daten();
    const w = await oeffnen(b2, { breit: true, vorStart: ({ page: p }) => p.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: { platform: 'Windows' } })) });
    await w.page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const l = w.page.getByRole('link', { name: 'Für Windows herunterladen' });
    await l.waitFor();
    assert.match(await l.getAttribute('href'), /releases\/latest\/download\/KlassenTalkPlus-Setup\.exe$/);
    ok('Windows-PC: Download-Knopf in den Einstellungen');
    await w.page.keyboard.press('Escape');
    const banner = w.page.locator('.desktop-banner');
    await banner.waitFor();
    assert.equal(await banner.getByRole('link', { name: 'Herunterladen' }).getAttribute('href'), await l.getAttribute('href'));
    assert.ok((await w.page.locator('.huelle-chat').boundingBox()).y >= 43, 'Chat rückt unter das Banner');
    await banner.getByRole('button', { name: 'Hinweis schließen' }).click();
    await banner.waitFor({ state: 'detached' });
    assert.ok((await w.page.locator('.huelle-chat').boundingBox()).y < 5, 'Chat füllt wieder alles');
    await w.page.reload();
    await w.page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
    assert.equal(await w.page.locator('.desktop-banner').count(), 0, 'weggeklickt bleibt weg');
    ok('Blaues Banner: oben am Windows-PC, Link, wegklickbar und bleibt weg');
    await w.ctx.close();
  }
  console.log('\nALLE PC-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 10).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
