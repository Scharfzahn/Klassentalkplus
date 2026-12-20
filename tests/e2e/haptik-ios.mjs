// Ende-zu-Ende-Test: Spürbares Feedback auf dem iPhone (unsichtbarer Schalter über Knöpfen, Klick läuft zum Knopf durch).
// Start: node tests/e2e/haptik-ios.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { csp, daten, ok, oeffnen, beenden } from './umgebung.mjs';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let fehler = 0;
try {
  const { ctx, page, probleme } = await oeffnen(daten(), {
    vorStart: ({ page: p }) => p.addInitScript((ua) => {
      Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua });
      Object.defineProperty(Navigator.prototype, 'vibrate', { value: undefined, configurable: true });
      window.__vib = 0;
    }, IPHONE),
  });
  // Kanalliste (Links) und Chat-Knöpfe: Überlagerung da, Tipp öffnet trotzdem den Kanal
  await page.waitForFunction(() => document.querySelector('a.kanal > .haptik-ueber'));
  const kanal = page.getByRole('link', { name: /hausaufgaben/ }).first();
  await page.waitForFunction(() => [...document.querySelectorAll('a.kanal')].every((a) => a.querySelector(':scope > .haptik-ueber')), null, { timeout: 3000 });
  await kanal.click();
  await page.waitForFunction(() => location.hash.startsWith('#/k/hausaufgaben'));
  await page.waitForFunction(() => document.querySelector('button.sende > .haptik-ueber'));
  assert.equal(await page.locator('button.sende > .haptik-ueber').count() >= 1, true, 'Senden-Knopf im Chat hat die Überlagerung');
  assert.equal(await page.locator('a.kanal > .haptik-ueber').count() >= 1, true);
  ok('Haptik iOS: Kanalliste (Links) und Chat-Knöpfe haben die Überlagerung, Tipp öffnet den Kanal');
  await page.goBack(); // am Handy liegt der Chat über der Kanalliste
  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  const einst = page.getByRole('dialog', { name: 'Einstellungen' });
  const testen = einst.getByRole('button', { name: 'Feedback testen' });
  await testen.waitFor();
  await page.waitForFunction(() => document.querySelector('.btn > .haptik-ueber'));
  await page.waitForFunction(() => ![...document.querySelectorAll('input.schalter')].some((x) => !x.hasAttribute('switch'))); // das Attribut kommt einen Augenblick nach dem Rendern

  const info = await page.evaluate(() => {
    const k = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Feedback testen'));
    const u = k.querySelector(':scope > .haptik-ueber');
    const r = u.getBoundingClientRect(); const kr = k.getBoundingClientRect();
    return {
      switchAttr: u.hasAttribute('switch'), typ: u.type, versteckt: u.getAttribute('aria-hidden'), tab: u.tabIndex,
      deckt: Math.abs(r.width - kr.width) < 1 && Math.abs(r.height - kr.height) < 1, anzahl: k.querySelectorAll('.haptik-ueber').length,
      submitMitUeber: document.querySelectorAll('button[type=submit] > .haptik-ueber').length,
      schalterOhneSwitch: [...document.querySelectorAll('input.schalter')].filter((x) => !x.hasAttribute('switch')).length,
    };
  });
  assert.equal(info.typ, 'checkbox'); assert.ok(info.switchAttr, 'Überlagerung ist ein switch'); assert.equal(info.versteckt, 'true'); assert.equal(info.tab, -1);
  assert.ok(info.deckt, 'deckt den Knopf ganz ab'); assert.equal(info.anzahl, 1, 'nur eine Überlagerung je Knopf');
  assert.equal(info.submitMitUeber, 0, 'Submit-Knöpfe bleiben frei'); assert.equal(info.schalterOhneSwitch, 0, 'Schalter bekommen das Attribut switch');
  ok('Haptik iOS: Überlagerung liegt unsichtbar über Knöpfen, Submit frei, Schalter mit switch');

  // Ein Tipp auf die Überlagerung löst den Knopf aus (Klick läuft per Bubbling durch)
  await testen.click();
  await einst.getByText(/Gesendet\./).waitFor();
  assert.match(await einst.getByText(/Gesendet\./).textContent(), /iPhone\/iPad: Es klickt, wenn du einen Knopf antippst/);
  ok('Haptik iOS: Tipp auf die Überlagerung löst den Knopf aus, Hilfetext für iOS');

  // Spätere Knöpfe (nach dem Rendern) bekommen die Überlagerung auch; ausgeschaltet verschwindet sie
  await einst.getByRole('switch', { name: /Spürbares Feedback/ }).click();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('haptik-aus')), true);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.haptik-ueber')).display), 'none', 'aus = keine Überlagerung sichtbar');
  await einst.getByRole('switch', { name: /Spürbares Feedback/ }).click();
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.btn > .haptik-ueber')).display), 'block');
  ok('Haptik iOS: Aus-Schalter blendet die Überlagerung aus, An bringt sie zurück');

  await page.keyboard.press('Escape');
  await page.locator('.schleier').waitFor({ state: 'detached' });

  // Shop: Karten, Banner und Reiter liegen in scrollenden Bereichen – der Finger darf dort nie am Schalter hängen bleiben
  const A1 = '11111111-1111-4111-8111-111111111111';

  // Lange Listen (Mitglieder, Verwaltung mit Aura/Rollen/Kanälen): Der Schalter lässt den Finger durch, sonst geht das Scrollen nicht
  await page.evaluate(() => {
    for (const k of ['mitglied__knopf', 'verw-zeile', 'verw-zeile__haupt', 'btn']) {
      const b = document.createElement('button'); b.type = 'button'; b.className = `${k} probe`; b.textContent = k; document.body.append(b);
    }
  });
  await page.waitForFunction(() => document.querySelectorAll('.probe > .haptik-ueber').length === 4);
  const durch = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.probe')].map((b) => [b.textContent, getComputedStyle(b.querySelector(':scope > .haptik-ueber')).pointerEvents])));
  assert.deepEqual(durch, { mitglied__knopf: 'none', 'verw-zeile': 'none', 'verw-zeile__haupt': 'none', btn: 'auto' }, 'Listenzeilen lassen den Finger durch, normale Knöpfe nicht');
  await page.evaluate(() => document.querySelectorAll('.probe').forEach((b) => b.remove()));
  ok('Haptik iOS: Zeilen in langen Listen (Mitglieder, Verwaltung) haben keinen fangenden Schalter, normale Knöpfe schon');

  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();

  {
    const d = daten();
    d.shop.push({ id: A1, name: 'Meer', beschreibung: null, preis: 20, kategorie: 'Filme', pfad: `shop/${A1}.png`, aktiv: true, created_at: new Date().toISOString() });
    const { ctx: c2, page: p2 } = await oeffnen(d, {
      vorStart: ({ page: pp }) => pp.addInitScript((ua) => {
        Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua });
        Object.defineProperty(Navigator.prototype, 'vibrate', { value: undefined, configurable: true });
      }, IPHONE),
    });
    await p2.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = p2.getByRole('dialog', { name: 'Shop' });
    const karte = shop.getByRole('listitem', { name: /^Meer/ }).first();
    await karte.waitFor();
    await p2.waitForTimeout(500);
    const treffer = await p2.evaluate(() => {
      const mitte = (e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); };
      const k = document.querySelector('.shop2-karte'), t = document.querySelector('.shop2__tab'), ban = document.querySelector('.shop2-banner');
      return { karte: mitte(k) === k, tab: mitte(t) === t, banner: mitte(ban) === ban, schalterDa: !!k.querySelector(':scope > .haptik-ueber') };
    });
    assert.deepEqual(treffer, { karte: true, tab: true, banner: true, schalterDa: true }, 'Finger trifft im Shop den Knopf, nicht den Haptik-Schalter');
    await karte.click();
    await p2.getByRole('button', { name: 'Für 20 Aura kaufen' }).waitFor();
    ok('Haptik iOS: im Shop trifft der Finger Karten, Banner und Reiter direkt (Scrollen geht überall), Antippen öffnet trotzdem');
    await c2.close();
  }
  console.log('\nALLE HAPTIK-IOS-TESTS BESTANDEN');
} catch (e) {
  fehler++; console.error('FEHLER:', e);
}
await beenden(fehler);
