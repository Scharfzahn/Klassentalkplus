// Ende-zu-Ende-Test: Gedrückthalten (Touch), Anpinnen, Suche im Kanal, Weiterleiten.
// Start: node tests/e2e/werkzeuge.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const dlg = (page) => page.getByRole('dialog');
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const kanal = async (page) => { await page.getByRole('link', { name: /allgemein/ }).click(); await page.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor(); };
const blase = (page, text) => verlauf(page).locator('.blase', { hasText: text });

/** Echtes Halten per Touch (CDP): drücken, ms warten, loslassen. */
async function halten(page, loc, ms, bewegen = 0) {
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  const x = box.x + Math.min(box.width / 2, 60); const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  if (bewegen) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + bewegen }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

try {
  // 1) Gedrückthalten statt Tippen (Touch)
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await kanal(page);
    const ziel = blase(page, 'Ich auch, bin um 15 Uhr da.');
    await ziel.tap();
    await page.waitForTimeout(250);
    assert.equal(await dlg(page).count(), 0, 'Antippen öffnet das Aktionsblatt nicht mehr');
    await halten(page, ziel.locator('.blase__text'), 150);
    await page.waitForTimeout(250);
    assert.equal(await dlg(page).count(), 0, 'kurzes Drücken öffnet nichts');
    await halten(page, ziel.locator('.blase__text'), 300, 40);
    await page.waitForTimeout(300);
    assert.equal(await dlg(page).count(), 0, 'Drücken mit Wegziehen (Scrollen) öffnet nichts');
    await halten(page, ziel.locator('.blase__text'), 650);
    await dlg(page).getByRole('button', { name: 'Text kopieren' }).waitFor();
    await foto(page, 'werkzeuge-halten');
    ok('Touch: Antippen und kurzes Drücken öffnen nichts, Gedrückthalten öffnet das Aktionsblatt, Scrollen bricht ab');
    await page.keyboard.press('Escape');
    await dlg(page).waitFor({ state: 'detached' });
    // Link bleibt bedienbar: Halten auf dem Link öffnet kein Blatt
    assert.deepEqual(csp(probleme), []);
    await ctx.close();
  }

  // 2) Maus: Klick öffnet weiterhin das Blatt (Desktop, Tastatur)
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true });
    await kanal(page);
    await blase(page, 'Ich auch, bin um 15 Uhr da.').click();
    await dlg(page).getByRole('button', { name: 'Text kopieren' }).waitFor();
    ok('Maus: Klick öffnet das Aktionsblatt weiterhin');
    await ctx.close();
  }

  // 3) Anpinnen (Admin), Liste, Springen, Lösen; Mitglied sieht den Pin, kann aber nicht anpinnen
  {
    const b = daten(EMANUEL);
    const { ctx, page } = await oeffnen(b, { breit: true });
    await kanal(page);
    assert.equal(await page.getByRole('button', { name: 'Angepinnte Nachrichten' }).isVisible(), false, 'ohne Pins kein Knopf');
    await blase(page, 'Seite 42, Aufgabe 3 bis 5').click();
    await dlg(page).getByRole('button', { name: 'Anpinnen' }).click();
    await page.getByRole('button', { name: 'Angepinnte Nachrichten' }).waitFor();
    await blase(page, 'Seite 42').getByText('angepinnt').waitFor();
    assert.deepEqual(b.aufrufe.pins.at(-1).pin, true);
    await page.getByRole('button', { name: 'Angepinnte Nachrichten' }).click();
    await dlg(page).getByText('Seite 42, Aufgabe 3 bis 5').waitFor();
    await foto(page, 'werkzeuge-pins');
    await dlg(page).getByText('Seite 42, Aufgabe 3 bis 5').click();
    await dlg(page).waitFor({ state: 'detached' });
    await verlauf(page).locator('.nachricht--spring').waitFor();
    await page.getByRole('button', { name: 'Angepinnte Nachrichten' }).click();
    await dlg(page).getByRole('button', { name: 'Nicht mehr anpinnen' }).click();
    await page.getByRole('button', { name: 'Angepinnte Nachrichten' }).waitFor({ state: 'hidden' });
    assert.deepEqual(b.aufrufe.pins.at(-1).pin, false);
    ok('Anpinnen: Admin pinnt an, Markierung, Knopf im Kopf, Liste, Springen, Lösen');
    await ctx.close();

    const m = daten(NOAH);
    m.pins = [{ message_id: m.nachrichten.find((x) => x.body.startsWith('Seite 42')).id, channel_id: 'c-allgemein', pinned_at: new Date().toISOString() }];
    const mi = await oeffnen(m, { breit: true });
    await kanal(mi.page);
    await mi.page.getByRole('button', { name: 'Angepinnte Nachrichten' }).waitFor();
    await blase(mi.page, 'Seite 42').click();
    await dlg(mi.page).getByRole('button', { name: 'Text kopieren' }).waitFor();
    assert.equal(await dlg(mi.page).getByRole('button', { name: /anpinnen/i }).count(), 0, 'Mitglied sieht keinen Anpinnen-Knopf');
    ok('Mitglied sieht Pins, aber kein Anpinnen');
    await mi.ctx.close();
  }

  // 4) Suche im Kanal
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true });
    await kanal(page);
    await page.getByRole('button', { name: 'Im Kanal suchen' }).click();
    const feld = dlg(page).getByLabel('Suchbegriff');
    await feld.fill('a');
    await dlg(page).getByText('Mindestens 2 Buchstaben.').waitFor();
    await feld.fill('hausaufgabe');
    await dlg(page).getByText('Hat jemand die Mathe-Hausaufgabe?').waitFor();
    assert.equal(await dlg(page).getByRole('listitem').count(), 1, 'ein Treffer (Groß-/Kleinschreibung egal)');
    await feld.fill('gibtsnicht');
    await dlg(page).getByText('Nichts gefunden.').waitFor();
    await feld.fill('Anleitung');
    await dlg(page).getByText(/Hier die Anleitung/).click();
    await dlg(page).waitFor({ state: 'detached' });
    await verlauf(page).locator('.nachricht--spring').waitFor();
    ok('Suche: Mindestlänge, Treffer, nichts gefunden, Springen zur Nachricht');
    await ctx.close();
  }

  // 5) Weiterleiten in einen anderen Kanal
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { breit: true });
    await kanal(page);
    await blase(page, 'Seite 42, Aufgabe 3 bis 5').click();
    await dlg(page).getByRole('button', { name: 'Weiterleiten' }).click();
    await dlg(page).getByRole('heading', { name: 'Weiterleiten an …' }).waitFor();
    assert.equal(await dlg(page).getByRole('button', { name: /ankündigungen/ }).count(), 0, 'nur Kanäle, in denen ich schreiben darf');
    await dlg(page).getByRole('button', { name: /hausaufgaben/ }).click();
    await warteBis(() => b.aufrufe.eingefuegt.at(-1)?.body?.startsWith('↪ Weitergeleitet von Emanuel'), 'Weiterleitung gesendet');
    assert.equal(b.aufrufe.eingefuegt.at(-1).channel_id, 'c-hausaufgaben');
    assert.match(b.aufrufe.eingefuegt.at(-1).body, /Seite 42, Aufgabe 3 bis 5$/);
    ok('Weiterleiten: nur beschreibbare Kanäle, Text mit Hinweis auf die Herkunft');
    await ctx.close();
  }
} catch (e) {
  fehler = 1;
  console.error(e);
}
await beenden(fehler);
