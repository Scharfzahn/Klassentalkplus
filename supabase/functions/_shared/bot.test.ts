// Tests für die Befehle und ihre Ausführung (mit Attrappen-Datenbank). Start: node --test supabase/functions/_shared/*.test.ts
// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { BefehlFehler, befehlLesen, dauerParsen, stickerParsen, umfrageParsen, wuerfelParsen, type BotZeile } from './befehle.ts';
import { BotFehler, ausfuehren, type BotDb, type BotNachricht, type PersonMitStumm } from './bot.ts';

const bot = (slug: string, command: string, min_role: BotZeile['min_role'] = 'member', extra: Partial<BotZeile> = {}): BotZeile =>
  ({ slug, display_name: slug, command, aliases: [], description: `Beschreibung ${slug}`, usage: `/${command}`, function_name: null, min_role, enabled: true, ...extra });
const BOTS = [bot('wuerfel', 'würfel', 'member', { aliases: ['wuerfel'] }), bot('umfrage', 'umfrage'), bot('hilfe', 'hilfe'), bot('mute', 'mute', 'moderator', { aliases: ['stumm'] }), bot('sticker', 'sticker', 'admin'), bot('event', 'event', 'moderator', { aliases: ['termin'] })];
const P = (id: string, display_name: string, role: PersonMitStumm['role'], muted_until: string | null = null): PersonMitStumm => ({ id, display_name, role, muted_until });
const ADMIN = P('a', 'Noah', 'admin'), MOD = P('m', 'Mia', 'moderator'), LENA = P('l', 'Lena', 'member'), BEN = P('b', 'Ben', 'member');

function db(extra: { leute?: PersonMitStumm[]; kanal?: Partial<{ min_write_role: 'member' | 'moderator' | 'admin' }>; zuletzt?: number } = {}) {
  const leute = extra.leute ?? [ADMIN, MOD, LENA, BEN];
  const log = { posts: [] as BotNachricht[], stumm: [] as unknown[], einst: [] as unknown[], listen: [] as unknown[] };
  const d: BotDb = {
    bots: async () => BOTS,
    person: async (id) => leute.find((p) => p.id === id) ?? null,
    alleLeute: async () => leute,
    kanal: async (id) => (id === 'k' ? { id: 'k', name: 'allgemein', min_read_role: 'member', min_write_role: 'member', ...extra.kanal } : null),
    botNachrichtenSeit: async () => extra.zuletzt ?? 0,
    nachrichtEinfuegen: async (m) => { log.posts.push(m); },
    stummSetzen: async (z, bis, von) => { log.stumm.push([z, bis, von]); },
    eintragliste: async (t) => { log.listen.push(t); return { list_id: 'l-1', url: 'https://x.test/klasse8t' }; },
    einstellung: async (k) => (k === 'sticker_pause_s' ? 60 : true),
    einstellungSetzen: async (k, v, von) => { log.einst.push([k, v, von]); },
  };
  return { d, log };
}
const lauf = (d: BotDb, userId: string, text: string, zufall = () => 6) => ausfuehren(d, { userId, kanalId: 'k', text }, { zufall, jetzt: () => new Date('2026-12-15T10:00:00Z') });
const scheitert = async (p: Promise<unknown>, status: number, teil?: RegExp) => {
  await assert.rejects(p, (e: Error) => (e instanceof BotFehler ? e.status === status : status === 400 && e instanceof BefehlFehler) && (!teil || teil.test(e.message)));
};

test('Befehle erkennen und Eingaben prüfen', () => {
  assert.deepEqual(befehlLesen('  /Würfel  20 '), { befehl: 'würfel', rest: '20' });
  assert.equal(befehlLesen('hallo /würfel'), null);
  assert.equal(wuerfelParsen(''), 6);
  assert.throws(() => wuerfelParsen('1'), BefehlFehler);
  assert.throws(() => wuerfelParsen('abc'), BefehlFehler);
  assert.deepEqual(umfrageParsen('anonym Pizza? | Ja | Nein'), { question: 'Pizza?', options: ['Ja', 'Nein'], anonymous: true });
  assert.throws(() => umfrageParsen('Nur Frage? | Eine'), BefehlFehler);
  assert.throws(() => umfrageParsen('F? | a | A'), BefehlFehler); // gleiche Antworten
  assert.throws(() => umfrageParsen('F? | 1 | 2 | 3 | 4 | 5 | 6 | 7'), BefehlFehler);
  assert.equal(dauerParsen('10m'), 600_000);
  assert.equal(dauerParsen('aus'), null);
  assert.throws(() => dauerParsen('30d'), BefehlFehler);
  assert.deepEqual(stickerParsen('upload aus'), { art: 'upload', an: false });
  assert.deepEqual(stickerParsen('30'), { art: 'pause', sekunden: 30 });
  assert.throws(() => stickerParsen('99999'), BefehlFehler);
});

test('Würfel: Zufall im Bereich, Name im Text, Urheber im Payload', async () => {
  const { d, log } = db();
  await lauf(d, 'l', '/würfel 20', () => 6);
  assert.equal(log.posts[0].kind, 'bot');
  assert.match(log.posts[0].body!, /Lena würfelt eine 7 \(1–20\)/);
  assert.equal(log.posts[0].payload.by, 'l');
  await lauf(d, 'l', '/wuerfel'); // Alias, Standard 6 Seiten
  assert.match(log.posts[1].body!, /\(1–6\)/);
  await scheitert(lauf(d, 'l', '/würfel 1'), 400);
});

test('Umfrage wird als Umfrage-Nachricht angelegt', async () => {
  const { d, log } = db();
  await lauf(d, 'l', '/umfrage anonym Pizza? | Ja | Nein');
  const m = log.posts[0];
  assert.equal(m.kind, 'poll');
  assert.deepEqual([m.payload.question, m.payload.options, m.payload.anonymous], ['Pizza?', ['Ja', 'Nein'], true]);
});

test('Rechte: unbekannter Befehl, zu niedrige Rolle, stumm, Kanal, Tempo', async () => {
  await scheitert(lauf(db().d, 'l', '/gibtsnicht'), 404);
  await scheitert(lauf(db().d, 'l', '/mute Ben'), 403, /Moderation/);
  await scheitert(lauf(db().d, 'l', '/sticker aus'), 403, /Admins/);
  await scheitert(lauf(db().d, 'l', '/event Grillen | 20.12.'), 403, /Moderation/); // Termine anlegen: nicht für Mitglieder
  await scheitert(lauf(db().d, 'l', '/termin Grillen | 20.12.'), 403, /Moderation/); // auch über den Alias
  assert.equal((await lauf(db().d, 'm', '/event Grillen | 20.12.')).gepostet, true); // Moderation darf
  await scheitert(lauf(db().d, 'x', '/würfel'), 401);
  await scheitert(lauf(db({ leute: [ADMIN, P('l', 'Lena', 'member', '2026-12-15T11:00:00Z')] }).d, 'l', '/würfel'), 403, /stumm/);
  await scheitert(lauf(db({ kanal: { min_write_role: 'admin' } }).d, 'l', '/würfel'), 403);
  await scheitert(lauf(db({ zuletzt: 10 }).d, 'l', '/würfel'), 429);
  const { d } = db({ kanal: { min_write_role: 'admin' } });
  assert.match((await lauf(d, 'l', '/hilfe')).antwort!, /\/würfel/); // /hilfe schreibt nichts, geht überall
});

test('/hilfe zeigt nur Befehle, die ich nutzen darf, und schreibt nichts in den Kanal', async () => {
  const { d, log } = db();
  const mitglied = await lauf(d, 'l', '/hilfe');
  assert.equal(mitglied.gepostet, false);
  assert.doesNotMatch(mitglied.antwort!, /\/mute|\/sticker|\/event/);
  assert.match((await lauf(d, 'a', '/hilfe')).antwort!, /\/mute[\s\S]*\/sticker/);
  assert.match((await lauf(d, 'm', '/hilfe')).antwort!, /\/event/);
  assert.equal(log.posts.length, 0);
});

test('/mute: setzen, aufheben, Rangprüfung, Name nicht eindeutig', async () => {
  const { d, log } = db({ leute: [ADMIN, MOD, LENA, BEN, P('l2', 'Lena Z.', 'member')] });
  await lauf(d, 'm', '/mute Ben 10m');
  assert.deepEqual(log.stumm[0], ['b', new Date('2026-12-15T10:10:00Z'), 'm']);
  assert.match(log.posts[0].body!, /Ben ist bis .* stummgeschaltet \(von Mia\)/);
  await lauf(d, 'm', '/stumm Ben aus'); // Alias; Ben war laut Attrappe nicht stumm → nur private Antwort
  await scheitert(lauf(d, 'm', '/mute Noah'), 403, /nicht stummschalten/); // Admin ≥ Moderation
  await scheitert(lauf(d, 'm', '/mute Mia'), 403);
  await scheitert(lauf(d, 'm', '/mute Le'), 400, /Mehrere passen/);
  await scheitert(lauf(d, 'm', '/mute Niemand'), 400);
  const r = await lauf(db({ leute: [ADMIN, MOD, P('b', 'Ben', 'member', '2026-12-15T10:30:00Z')] }).d, 'm', '/mute Ben aus');
  assert.equal(r.gepostet, true);
});

test('/sticker: Status privat, Pause und Upload setzen eine Einstellung und melden es', async () => {
  const { d, log } = db();
  assert.match((await lauf(d, 'a', '/sticker')).antwort!, /Sticker-Pause: 1 Minute/);
  await lauf(d, 'a', '/sticker 30');
  await lauf(d, 'a', '/sticker upload aus');
  assert.deepEqual(log.einst, [['sticker_pause_s', 30, 'a'], ['sticker_upload_members', false, 'a']]);
  assert.equal(log.posts.length, 2);
  await scheitert(lauf(d, 'a', '/sticker upload'), 400);
});

test('Event: Titel, Datum, Aufgaben mit Höchstzahl, Fehler', async () => {
  const { eventParsen } = await import('./befehle.ts');
  assert.deepEqual(eventParsen('Frühstück | 12.3. | Kuchen (3) | Getränke'), { title: 'Frühstück', datum: '12.3.', options: ['Kuchen', 'Getränke'], max: [3, null] });
  assert.deepEqual(eventParsen('Ausflug | Bus (1)').datum, null);
  assert.deepEqual(eventParsen('Grillen | 12.3.'), { title: 'Grillen', datum: '12.3.', options: [], max: [] }); // ohne Aufgaben: Eintragliste
  assert.deepEqual(eventParsen('Nur Titel'), { title: 'Nur Titel', datum: null, options: [], max: [] });
  assert.throws(() => eventParsen(''), BefehlFehler);
  assert.throws(() => eventParsen('Titel | 12.3. | | x'), BefehlFehler);
  assert.throws(() => eventParsen('A | x | x'), BefehlFehler);
});

test('Event: Datum für WerMachtWas', async () => {
  const { datumIso } = await import('./befehle.ts');
  const jetzt = new Date('2026-12-15T10:00:00Z');
  assert.equal(datumIso('12.3.', jetzt), '2027-03-12'); // schon vorbei → nächstes Jahr
  assert.equal(datumIso('20.12.', jetzt), '2026-12-20');
  assert.equal(datumIso('1.3.2028 10:30 Uhr', jetzt), '2028-03-01');
  assert.equal(datumIso('31.2.', jetzt), '');
  assert.equal(datumIso(null, jetzt), '');
});

test('/event ohne Aufgaben legt eine Eintragliste an', async () => {
  const { d, log } = db();
  const r = await lauf(d, 'a', '/event Grillen | 20.12.');
  assert.equal(r.gepostet, true);
  assert.deepEqual(log.listen, [{ titel: 'Grillen', datumIso: '2026-12-20' }]);
  const m = log.posts.at(-1)!;
  assert.equal(m.kind, 'poll');
  assert.equal(m.payload?.liste, true);
  assert.equal(m.payload?.event, true);
  assert.deepEqual(m.payload?.options, []);
  assert.deepEqual(m.payload?.wmw, { list_id: 'l-1', url: 'https://x.test/klasse8t' });
});
