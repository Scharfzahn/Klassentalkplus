// Ende-zu-Ende-Test: Shop-Leistung. Der Shop baut sich bei Ereignissen ohne sichtbare Änderung nicht neu auf (sonst entstehen alle Karten
// und Videos jedes Mal neu), und Schild-Videos laufen nur, solange sie im Bild (oder knapp davor) sind.
// Start: node tests/e2e/shop-leistung.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { NOAH, csp, daten, ok, oeffnen, beenden } from './umgebung.mjs';

const id = (i) => `f0000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
let fehler = 0;
try {
  const b = daten();
  const jetzt = new Date().toISOString();
  for (let i = 0; i < 60; i++) b.shop.push({ id: id(i), name: `Schild ${i}`, preis: 10, pfad: `shop/${i}.${i % 2 ? 'webm' : 'png'}`, art: 'schild', kategorie: `K${Math.floor(i / 10)}`, aktiv: true, created_at: jetzt });
  const { ctx, page, probleme } = await oeffnen(b, {
    vorStart: ({ page: p }) => p.addInitScript(() => {
      // Jeden play()/pause()-Aufruf eines Videos festhalten, mit der Lage zum Bildschirm
      window.__v = { play: new Set(), pause: new Set(), ausserhalb: [] };
      const lage = (v) => { const r = v.getBoundingClientRect(); return r.bottom > -220 && r.top < innerHeight + 220 && r.right > -220 && r.left < innerWidth + 220 && v.isConnected; };
      const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.play = function () { if (this.classList.contains('nschild__bild')) { window.__v.play.add(this.src); if (!lage(this)) window.__v.ausserhalb.push(this.src); } return play.call(this).catch?.(() => {}) ?? Promise.resolve(); };
      HTMLMediaElement.prototype.pause = function () { window.__v.pause.add(this.src); return pause.call(this); };
    }),
  });
  await page.getByRole('button', { name: 'Shop', exact: true }).click();
  const shop = page.getByRole('dialog', { name: 'Shop' });
  await shop.getByRole('listitem').first().waitFor();
  await page.waitForTimeout(600);

  // 1) Ereignisse ohne Wirkung bauen nichts neu
  const r = await page.evaluate(async () => {
    const chat = await import('/js/chat.js');
    const inhalt = document.querySelector('.shop2__inhalt');
    const erste = inhalt.querySelector('.shop2-karte');
    let neu = 0;
    const mo = new MutationObserver((l) => { for (const m of l) neu += m.addedNodes.length; });
    mo.observe(inhalt, { childList: true, subtree: true });
    for (let i = 0; i < 10; i++) { chat.setzeAnsichtAls(null); await new Promise((r) => setTimeout(r, 30)); }
    await new Promise((r) => setTimeout(r, 200));
    mo.disconnect();
    return { neu, gleiche: inhalt.querySelector('.shop2-karte') === erste };
  });
  assert.equal(r.neu, 0, 'keine neuen Knoten bei Ereignissen ohne Änderung');
  assert.equal(r.gleiche, true, 'dieselben Karten bleiben stehen');
  ok('Shop: 10 Ereignisse ohne Änderung bauen nichts neu auf (dieselben Karten und Videos bleiben)');

  // 2) Echte Änderung (neuer Preis, vom Server geholt) zeichnet neu
  b.shop[0].preis = 99;
  const preis = await page.evaluate(async () => {
    const chat = await import('/js/chat.js');
    const vorher = document.querySelector('.shop2__inhalt .shop2-karte');
    await chat.ladeShop();
    await new Promise((r) => setTimeout(r, 300));
    return { neu: document.querySelector('.shop2__inhalt .shop2-karte') !== vorher, labels: [...document.querySelectorAll('.shop2-karte')].map((k) => k.getAttribute('aria-label')) };
  });
  assert.equal(preis.neu, true, 'neue Daten zeichnen den Shop neu');
  assert.ok(preis.labels.some((t) => /Schild 0, 99 Aura/.test(t)), 'neuer Preis steht auf der Karte');
  ok('Shop: eine echte Änderung (Preis) wird angezeigt');

  // 3) Videos: nur im Bild laufen sie
  const videos = await page.evaluate(() => document.querySelectorAll('.shop2 video.nschild__bild').length);
  assert.ok(videos >= 20, `genug Videos im Shop (${videos})`);
  const start = await page.evaluate(() => ({ spielt: window.__v.play.size, ausserhalb: window.__v.ausserhalb.length, autoplay: document.querySelectorAll('.shop2 video[autoplay]').length, preload: [...new Set([...document.querySelectorAll('.shop2 video')].map((v) => v.getAttribute('preload')))] }));
  assert.ok(start.spielt > 0, 'sichtbare Videos starten');
  assert.ok(start.spielt < videos, `nicht alle ${videos} Videos laufen gleichzeitig (gestartet: ${start.spielt})`);
  assert.equal(start.ausserhalb, 0, 'kein Video startet außerhalb des Bildes');
  assert.equal(start.autoplay, 0, 'kein Autoplay-Attribut: gestartet wird erst im Bild');
  assert.deepEqual(start.preload, ['metadata'], 'Videos laden erst die Kopfdaten');
  ok(`Shop: von ${videos} Videos starten nur ${start.spielt} (die im Bild), kein Autoplay, preload=metadata`);

  // 4) Wegscrollen hält an, Hinscrollen startet
  const vorherGespielt = start.spielt;
  await page.evaluate(() => { document.querySelector('.shop2__inhalt').scrollTop = 1e6; });
  await page.waitForTimeout(500);
  const spaeter = await page.evaluate(() => ({ spielt: window.__v.play.size, pause: window.__v.pause.size, ausserhalb: window.__v.ausserhalb.length }));
  assert.ok(spaeter.spielt > vorherGespielt, 'beim Hinscrollen starten weitere Videos');
  assert.ok(spaeter.pause > 0, 'beim Wegscrollen werden Videos angehalten');
  assert.equal(spaeter.ausserhalb, 0, 'auch dann startet nichts außerhalb des Bildes');
  ok('Shop: Wegscrollen hält Videos an, Hinscrollen startet neue');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();
  console.log('\nALLE SHOP-LEISTUNGS-TESTS BESTANDEN');
} catch (e) {
  fehler++; console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
