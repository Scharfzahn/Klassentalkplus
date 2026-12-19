// Test für push-ziele.ts: wer bekommt bei welcher Nachricht eine Mitteilung? Start: node --test supabase/functions/_shared/push-ziele.test.ts
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { erwaehnungenIn, pushZiele, type Abo, type Kanal, type Nachricht, type Person } from './push-ziele.ts';

const JETZT = Date.parse('2026-12-19T12:00:00Z');
const person = (id: string, name: string, role: Person['role'] = 'member', extra: Partial<Person> = {}): Person => ({
  id, display_name: name, role, muted_until: null, shop_ping: false, push_erwaehnungen: true, push_ankuendigungen: true, ...extra,
});
const abo = (user_id: string, n = 1): Abo[] => Array.from({ length: n }, (_, i) => ({ user_id, endpoint: `https://push.example/${user_id}/${i}`, p256dh: 'k', auth: 'a' }));
const kanal = (extra: Partial<Kanal> = {}): Kanal => ({ id: 'k1', name: 'allgemein', is_announcement: false, min_read_role: 'member', ...extra });
const nachricht = (body: string, autor: string | null, extra: Partial<Nachricht> = {}): Nachricht => ({
  id: 'm1', channel_id: 'k1', author_id: autor, kind: 'text', body, reply_to: null, deleted_at: null, ...extra,
});

const lena = person('lena', 'Lena');
const ben = person('ben', 'Ben');
const max = person('max', 'Max Muster');
const mod = person('mod', 'Frau Moderation', 'moderator');
const noah = person('noah', 'Noah', 'admin');
const alle = [lena, ben, max, mod, noah];
const alleAbos = alle.flatMap((p) => abo(p.id));
const ziele = (n: Nachricht, k: Kanal, extra: Partial<Parameters<typeof pushZiele>[0]> = {}) =>
  pushZiele({ nachricht: n, kanal: k, personen: alle, abos: alleAbos, kanalAbos: [], jetzt: JETZT, ...extra });
const ids = (z: ReturnType<typeof ziele>) => z.map((x) => x.user_id).sort();

test('ohne Erwähnung, Ankündigung und Kanal-Abo kommt nichts', () => {
  assert.deepEqual(ziele(nachricht('Hallo zusammen', 'lena'), kanal()), []);
});

test('@Name: nur diese Person, nicht der Autor; Text neutral', () => {
  const z = ziele(nachricht('Hey @Ben, kommst du?', 'lena'), kanal());
  assert.deepEqual(ids(z), ['ben']);
  assert.equal(z[0].grund, 'erwaehnung');
  assert.equal(z[0].nachricht.titel, 'Erwähnung in #allgemein');
  assert.equal(z[0].nachricht.text, 'Lena hat dich erwähnt');
  assert.equal(z[0].nachricht.url, './#/k/allgemein');
  assert.ok(!JSON.stringify(z[0].nachricht).includes('kommst du'), 'Nachrichtentext steht nie in der Mitteilung');
});

test('Namen mit Leerzeichen, Groß/Klein, längster Name zuerst; Name ist kein Teilwort', () => {
  assert.deepEqual(ids(ziele(nachricht('(@max muster) hallo', 'lena'), kanal())), ['max']);
  const benjamin = person('benjamin', 'Benjamin');
  const z = pushZiele({ nachricht: nachricht('@Benjamin', 'lena'), kanal: kanal(), personen: [...alle, benjamin], abos: [...alleAbos, ...abo('benjamin')], kanalAbos: [], jetzt: JETZT });
  assert.deepEqual(ids(z), ['benjamin']);
  assert.deepEqual(ids(ziele(nachricht('@Benny', 'lena'), kanal())), []);
  assert.deepEqual(ids(ziele(nachricht('mail@Ben.de', 'lena'), kanal())), [], 'vor dem @ muss ein Leerzeichen oder eine Klammer stehen');
});

test('@alle: nur wenn der Autor mindestens Moderation ist', () => {
  assert.deepEqual(ids(ziele(nachricht('@alle Achtung', 'lena'), kanal())), []);
  assert.deepEqual(ids(ziele(nachricht('@alle Achtung', 'mod'), kanal())), ['ben', 'lena', 'max', 'noah']);
});

test('@moderation und @admins meinen ihre Gruppe, auch von Mitgliedern', () => {
  assert.deepEqual(ids(ziele(nachricht('@Moderation bitte', 'lena'), kanal())), ['mod', 'noah']);
  assert.deepEqual(ids(ziele(nachricht('@Admins bitte', 'lena'), kanal())), ['noah']);
  assert.deepEqual(ids(ziele(nachricht('@Admins bitte', 'noah'), kanal())), [], 'der Autor bekommt nichts');
});

test('@shop: nur Admin als Autor, nur wer shop_ping eingeschaltet hat; Text „Shop-News“', () => {
  const mitPing = [lena, person('ben', 'Ben', 'member', { shop_ping: true }), max, mod, noah];
  const z = pushZiele({ nachricht: nachricht('@shop neue Schilder', 'noah'), kanal: kanal(), personen: mitPing, abos: alleAbos, kanalAbos: [], jetzt: JETZT });
  assert.deepEqual(ids(z), ['ben']);
  assert.equal(z[0].grund, 'shop');
  assert.equal(z[0].nachricht.titel, 'Shop-News');
  const von = pushZiele({ nachricht: nachricht('@shop neue Schilder', 'mod'), kanal: kanal(), personen: mitPing, abos: alleAbos, kanalAbos: [], jetzt: JETZT });
  assert.deepEqual(von, [], 'Moderation darf @shop nicht nutzen');
});

test('Ankündigungskanal: alle mit Schalter, aber nicht bei Antworten im Faden', () => {
  const k = kanal({ is_announcement: true, name: 'news', min_write_role: 'admin' } as Partial<Kanal>);
  const z = ziele(nachricht('Elternabend am Montag', 'noah'), k);
  assert.deepEqual(ids(z), ['ben', 'lena', 'max', 'mod']);
  assert.equal(z[0].grund, 'ankuendigung');
  assert.equal(z[0].nachricht.titel, 'Neue Ankündigung');
  assert.deepEqual(ids(ziele(nachricht('Danke!', 'lena', { reply_to: 'm0' }), k)), []);
  const aus = [person('lena', 'Lena', 'member', { push_ankuendigungen: false }), ben, max, mod, noah];
  assert.deepEqual(ids(pushZiele({ nachricht: nachricht('Neu', 'noah'), kanal: k, personen: aus, abos: alleAbos, kanalAbos: [], jetzt: JETZT })), ['ben', 'max', 'mod']);
});

test('Kanal-Abo: „Neue Nachricht“ nur für Abonnierte', () => {
  const z = ziele(nachricht('Moin', 'lena'), kanal(), { kanalAbos: new Set(['ben', 'lena']) });
  assert.deepEqual(ids(z), ['ben']);
  assert.equal(z[0].grund, 'kanal');
  assert.equal(z[0].nachricht.titel, '#allgemein');
  assert.equal(z[0].nachricht.text, 'Neue Nachricht');
});

test('stärkster Grund gewinnt, eine Mitteilung je Person', () => {
  const z = ziele(nachricht('@Ben hallo', 'lena'), kanal(), { kanalAbos: ['ben'] });
  assert.equal(z.length, 1);
  assert.equal(z[0].grund, 'erwaehnung');
  // Erwähnungen abgeschaltet → es bleibt das Kanal-Abo
  const aus = [lena, person('ben', 'Ben', 'member', { push_erwaehnungen: false }), max, mod, noah];
  const z2 = pushZiele({ nachricht: nachricht('@Ben hallo', 'lena'), kanal: kanal(), personen: aus, abos: alleAbos, kanalAbos: ['ben'], jetzt: JETZT });
  assert.equal(z2[0].grund, 'kanal');
  assert.deepEqual(pushZiele({ nachricht: nachricht('@Ben hallo', 'lena'), kanal: kanal(), personen: aus, abos: alleAbos, kanalAbos: [], jetzt: JETZT }), []);
});

test('stumm, zu geringer Rang, ohne Abo, gelöscht: nichts', () => {
  const stumm = [lena, person('ben', 'Ben', 'member', { muted_until: '2026-12-19T13:00:00Z' }), max, mod, noah];
  assert.deepEqual(pushZiele({ nachricht: nachricht('@Ben', 'lena'), kanal: kanal(), personen: stumm, abos: alleAbos, kanalAbos: [], jetzt: JETZT }), []);
  const vorbei = [lena, person('ben', 'Ben', 'member', { muted_until: '2026-12-19T11:00:00Z' }), max, mod, noah];
  assert.equal(pushZiele({ nachricht: nachricht('@Ben', 'lena'), kanal: kanal(), personen: vorbei, abos: alleAbos, kanalAbos: [], jetzt: JETZT }).length, 1);
  assert.deepEqual(ids(ziele(nachricht('@alle x', 'noah'), kanal({ min_read_role: 'moderator' }))), ['mod'], 'Mitglieder dürfen den Kanal nicht lesen');
  assert.deepEqual(pushZiele({ nachricht: nachricht('@Ben', 'lena'), kanal: kanal(), personen: alle, abos: alleAbos.filter((a) => a.user_id !== 'ben'), kanalAbos: [], jetzt: JETZT }), []);
  assert.deepEqual(ziele(nachricht('@Ben', 'lena', { deleted_at: '2026-12-19T11:59:00Z' }), kanal()), []);
});

test('mehrere Geräte: alle Abos der Person hängen am Ziel; Bild/Datei erwähnt niemanden', () => {
  const z = pushZiele({ nachricht: nachricht('@Ben', 'lena'), kanal: kanal(), personen: alle, abos: [...alleAbos, ...abo('ben', 2)], kanalAbos: [], jetzt: JETZT });
  assert.equal(z[0].abos.length, 3);
  assert.deepEqual(ziele(nachricht('@Ben', 'lena', { kind: 'image' }), kanal()), []);
});

test('erwaehnungenIn: unbekannte Namen und Bots ohne Autor', () => {
  assert.deepEqual(erwaehnungenIn('@Niemand', alle), []);
  assert.deepEqual(erwaehnungenIn('@alle', alle).map((x) => x.gruppe), ['alle']);
  assert.deepEqual(ids(ziele(nachricht('@Moderation', null, { kind: 'text' }), kanal())), ['mod', 'noah']);
});
