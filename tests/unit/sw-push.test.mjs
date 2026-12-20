// Test der Push-Handler im Service Worker (app/sw.js): Mitteilung anzeigen und beim Tippen das richtige Fenster öffnen.
// Start: node --test tests/unit/sw-push.test.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const QUELLE = readFileSync(new URL('../../app/sw.js', import.meta.url), 'utf8');

function sw({ fenster = [] } = {}) {
  const handler = {};
  const log = { zeigen: [], geoeffnet: [], fokus: 0, navigiert: [] };
  const self = {
    location: { origin: 'https://scharfzahn.github.io' },
    registration: {
      scope: 'https://scharfzahn.github.io/Klassentalkplus/',
      showNotification: async (titel, opt) => { log.zeigen.push({ titel, opt }); },
    },
    clients: {
      claim: async () => {},
      matchAll: async () => fenster.map((f) => ({
        url: f.url,
        focus: async () => { if (f.nichtFokussierbar) throw new Error('nein'); log.fokus++; },
        navigate: async (z) => { if (f.nichtFokussierbar) throw new Error('nein'); log.navigiert.push(z); },
      })),
      openWindow: async (z) => { log.geoeffnet.push(z); },
    },
    skipWaiting: async () => {},
    addEventListener: (art, fn) => { handler[art] = fn; },
  };
  vm.runInNewContext(QUELLE, { self, caches: {}, fetch: async () => {}, URL, location: self.location, Promise, console });
  const ereignis = (extra) => { const e = { warten: [], waitUntil(p) { this.warten.push(p); }, ...extra }; return e; };
  return { handler, log, ereignis };
}

test('push: zeigt Titel, Text, Symbol und die Adresse zum Kanal; gleicher Kanal ersetzt die Mitteilung', async () => {
  const s = sw();
  const e = s.ereignis({ data: { json: () => ({ titel: 'Erwähnung in #allgemein', text: 'Lena hat dich erwähnt', url: './#/k/allgemein', tag: 'kanal-k1' }) } });
  s.handler.push(e);
  await Promise.all(e.warten);
  assert.equal(s.log.zeigen.length, 1);
  const { titel, opt } = s.log.zeigen[0];
  assert.equal(titel, 'Erwähnung in #allgemein');
  assert.equal(opt.body, 'Lena hat dich erwähnt');
  assert.equal(opt.icon, 'img/icon-192.png');
  assert.equal(opt.tag, 'kanal-k1');
  assert.equal(opt.renotify, true);
  assert.deepEqual({ ...opt.data }, { url: './#/k/allgemein' });
});

test('push: ohne oder mit kaputter Nutzlast wird trotzdem eine Mitteilung gezeigt (iOS und Chrome verlangen das)', async () => {
  for (const data of [null, { json: () => { throw new Error('kaputt'); } }]) {
    const s = sw();
    const e = s.ereignis({ data });
    s.handler.push(e);
    await Promise.all(e.warten);
    assert.equal(s.log.zeigen.length, 1);
    assert.equal(s.log.zeigen[0].titel, 'KlassenTalk+');
    assert.equal(s.log.zeigen[0].opt.renotify, false);
  }
});

test('push: Texte werden begrenzt, Fremdtypen ignoriert', async () => {
  const s = sw();
  const e = s.ereignis({ data: { json: () => ({ titel: 'T'.repeat(500), text: 'x'.repeat(900), url: 42, tag: { a: 1 } }) } });
  s.handler.push(e);
  await Promise.all(e.warten);
  const { titel, opt } = s.log.zeigen[0];
  assert.equal(titel.length, 100);
  assert.equal(opt.body.length, 200);
  assert.equal(opt.tag, undefined);
  assert.equal(opt.data.url, './');
});

test('notificationclick: offenes Fenster nach vorn und zum Kanal', async () => {
  const s = sw({ fenster: [{ url: 'https://scharfzahn.github.io/Klassentalkplus/#/k/hausaufgaben' }] });
  let zu = 0;
  const e = s.ereignis({ notification: { data: { url: './#/k/allgemein' }, close: () => { zu++; } } });
  s.handler.notificationclick(e);
  await Promise.all(e.warten);
  assert.equal(zu, 1);
  assert.equal(s.log.fokus, 1);
  assert.deepEqual(s.log.navigiert, ['https://scharfzahn.github.io/Klassentalkplus/#/k/allgemein']);
  assert.deepEqual(s.log.geoeffnet, []);
});

test('notificationclick: kein Fenster (oder nicht steuerbar) → App neu öffnen; fremde Fenster zählen nicht', async () => {
  for (const fenster of [[], [{ url: 'https://anders.example/' }], [{ url: 'https://scharfzahn.github.io/Klassentalkplus/', nichtFokussierbar: true }]]) {
    const s = sw({ fenster });
    const e = s.ereignis({ notification: { data: { url: './#/k/allgemein%20neu' }, close() {} } });
    s.handler.notificationclick(e);
    await Promise.all(e.warten);
    assert.deepEqual(s.log.geoeffnet, ['https://scharfzahn.github.io/Klassentalkplus/#/k/allgemein%20neu']);
  }
});

test('notificationclick: fremde Adresse (Schulplaner) öffnet immer ein neues Fenster, das App-Fenster bleibt unberührt', async () => {
  const s = sw({ fenster: [{ url: 'https://scharfzahn.github.io/Klassentalkplus/#/k/allgemein' }] });
  const e = s.ereignis({ notification: { data: { url: 'https://schulplaner.cyou' }, close() {} } });
  s.handler.notificationclick(e);
  await Promise.all(e.warten);
  assert.deepEqual(s.log.geoeffnet, ['https://schulplaner.cyou/']);
  assert.equal(s.log.fokus, 0);
  assert.deepEqual(s.log.navigiert, []);
});

test('notificationclick: ohne Adresse öffnet die Startseite', async () => {
  const s = sw();
  const e = s.ereignis({ notification: { close() {} } });
  s.handler.notificationclick(e);
  await Promise.all(e.warten);
  assert.deepEqual(s.log.geoeffnet, ['https://scharfzahn.github.io/Klassentalkplus/']);
});

test('VERSION und Hülle: neue Dateien sind eingetragen und gibt es wirklich', () => {
  assert.match(QUELLE, /const VERSION = 'kf-v\d+'/); // Nummer wird bei jedem App-Stand erhöht
  for (const d of ['js/push.js', 'js/ui-push.js', 'js/haptik-flaechen.js', 'js/ui-schulplaner.js']) {
    assert.ok(QUELLE.includes(`'${d}'`), `${d} steht in HUELLE`);
    assert.doesNotThrow(() => readFileSync(new URL(`../../app/${d}`, import.meta.url)));
  }
});
