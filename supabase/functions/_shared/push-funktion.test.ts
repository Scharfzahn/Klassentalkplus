// Test der Edge Function push (supabase/functions/push/index.ts) mit Attrappen für Datenbank, Deno und Push-Dienst.
// Start: node --test supabase/functions/_shared/*.test.ts
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createHmac } from 'node:crypto';
import { ausweisPruefen } from './ausweis.ts';
import { base64url, vapidErzeugen } from './webpush.ts';

// --- Attrappen -------------------------------------------------------------------------------------------------------------
type Zeile = Record<string, unknown>;
const tabellen: Record<string, Zeile[]> = {};
const benutzer = new Map<string, string>(); // Token → Nutzer-ID

class Abfrage {
  private filter: ((r: Zeile) => boolean)[] = [];
  private art: 'select' | 'update' | 'delete' = 'select';
  private werte: Zeile = {};
  private t: string;
  constructor(t: string) { this.t = t; }
  select() { return this; }
  update(w: Zeile) { this.art = 'update'; this.werte = w; return this; }
  delete() { this.art = 'delete'; return this; }
  eq(k: string, v: unknown) { this.filter.push((r) => r[k] === v); return this; }
  is(k: string, v: unknown) { this.filter.push((r) => (r[k] ?? null) === v); return this; }
  in(k: string, vs: unknown[]) { this.filter.push((r) => vs.includes(r[k])); return this; }
  private ausfuehren() {
    const tab = tabellen[this.t];
    if (!tab) return { data: null, error: { message: 'Tabelle fehlt' } };
    const treffer = tab.filter((r) => this.filter.every((f) => f(r)));
    if (this.art === 'update') for (const r of treffer) Object.assign(r, this.werte);
    if (this.art === 'delete') tabellen[this.t] = tab.filter((r) => !treffer.includes(r));
    return { data: treffer, error: null };
  }
  maybeSingle() { const e = this.ausfuehren(); return Promise.resolve({ data: e.data?.[0] ?? null, error: e.error }); }
  then(ok: (v: unknown) => unknown, nein?: (e: unknown) => unknown) { return Promise.resolve(this.ausfuehren()).then(ok, nein); }
}
(globalThis as any).__sbFactory = () => ({
  from: (t: string) => new Abfrage(t),
  auth: { getUser: async (token: string) => benutzer.has(token) ? { data: { user: { id: benutzer.get(token) } }, error: null } : { data: { user: null }, error: { message: 'x' } } },
});
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'npm:@supabase/supabase-js@2') return { url: 'data:text/javascript,export const createClient = (...a) => globalThis.__sbFactory(...a);', shortCircuit: true };
    return next(spec, ctx);
  },
});
let handler: (req: Request) => Promise<Response>;
let spSchluessel: string | null = null; // Secret SCHULPLANER_KEY (hex)
(globalThis as any).Deno = {
  env: { get: (k: string) => ({ SUPABASE_URL: 'https://x.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service', ...(spSchluessel ? { SCHULPLANER_KEY: spSchluessel } : {}) } as Record<string, string | undefined>)[k] },
  serve: (h: typeof handler) => { handler = h; },
};
await import('../push/index.ts');

const gesendet: { endpoint: string; kopf: Record<string, string> }[] = [];
const antworten = new Map<string, number>(); // Endpunkt → Status (Standard 201)
// Der Schulplaner (Partner-Endpunkt): was KlassenTalk+ ihm schickt und was er antwortet
const spAufrufe: { url: string; ausweis: string }[] = [];
let spAntwort: () => Response | Promise<Response> = () => Response.json({ geraete: 1, geschickt: 1 });
globalThis.fetch = (async (url: string, opt: RequestInit) => {
  if (String(url).startsWith('https://schulplaner.cyou/')) {
    spAufrufe.push({ url: String(url), ausweis: JSON.parse(String(opt.body)).ausweis });
    return spAntwort();
  }
  gesendet.push({ endpoint: String(url), kopf: opt.headers as Record<string, string> });
  return new Response(null, { status: antworten.get(String(url)) ?? 201 });
}) as typeof fetch;

async function gerät(user_id: string, name: string): Promise<Zeile> {
  const paar = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { user_id, endpoint: `https://push.example/${name}`, p256dh: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey))), auth: base64url(crypto.getRandomValues(new Uint8Array(16))) };
}
const profil = (id: string, name: string, role = 'member', extra: Zeile = {}): Zeile => ({ id, display_name: name, role, muted_until: null, shop_ping: false, push_erwaehnungen: true, push_ankuendigungen: true, ...extra });
const ORIGIN = 'https://scharfzahn.github.io';
const MID = '11111111-1111-4111-8111-111111111111';
const aufruf = (body: unknown, kopf: Record<string, string> = {}) =>
  handler(new Request('https://x.supabase.test/functions/v1/push', { method: 'POST', headers: kopf, body: JSON.stringify(body) }));
const alsNutzer = (body: unknown, token = 'tok-ben') => aufruf(body, { origin: ORIGIN, authorization: `Bearer ${token}` });
const vomTrigger = (body: unknown, geheimnis = 'geheim') => aufruf(body, { 'x-push-geheimnis': geheimnis });

async function aufbau(mitSchluessel: boolean) {
  gesendet.length = 0; antworten.clear();
  benutzer.set('tok-ben', 'ben');
  const v = mitSchluessel ? await vapidErzeugen() : null;
  tabellen.push_konfig = [{ id: true, vapid_public: v?.publicKey ?? null, vapid_private: v ? JSON.stringify(v.privateJwk) : null, geheimnis: 'geheim' }];
  benutzer.set('tok-lena', 'lena'); benutzer.set('tok-noah', 'noah');
  tabellen.profiles = [profil('lena', 'Lena', 'member', { sp_id: 'sp-lena' }), profil('ben', 'Ben', 'member', { sp_id: 'sp-ben' }), profil('noah', 'Noah', 'admin', { sp_id: 'sp-noah' })];
  tabellen.channels = [{ id: 'k1', name: 'allgemein', is_announcement: false, min_read_role: 'member' }];
  tabellen.messages = [{ id: MID, channel_id: 'k1', author_id: 'lena', kind: 'text', body: 'Hallo @Ben, das ist geheim', reply_to: null, deleted_at: null, created_at: new Date().toISOString() }];
  tabellen.push_abos = [await gerät('ben', 'ben1'), await gerät('ben', 'ben2'), await gerät('noah', 'noah1'), await gerät('lena', 'lena1')];
  tabellen.push_kanaele = [];
}

test('Trigger-Aufruf ohne oder mit falschem Geheimnis wird abgewiesen, nichts wird gesendet', async () => {
  await aufbau(true);
  assert.equal((await vomTrigger({ aktion: 'nachricht', id: MID }, 'falsch')).status, 401);
  assert.equal((await vomTrigger({ aktion: 'nachricht', id: MID }, '')).status, 401);
  assert.equal((await aufruf({ aktion: 'nachricht', id: MID })).status, 403, 'ohne Geheimnis und ohne Herkunft: kein Zugang');
  assert.equal(gesendet.length, 0);
});

test('nachricht: sendet an die erwähnte Person (alle ihre Geräte), sonst niemand; Text neutral und verschlüsselt', async () => {
  await aufbau(true);
  const r = await vomTrigger({ aktion: 'nachricht', id: MID });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { empfaenger: 1, gesendet: 2, abgelaufen: 0, fehler: 0 });
  assert.deepEqual(gesendet.map((g) => g.endpoint).sort(), ['https://push.example/ben1', 'https://push.example/ben2']);
  assert.match(gesendet[0].kopf.Authorization, /^vapid t=.+, k=.+$/);
  assert.equal(gesendet[0].kopf['Content-Encoding'], 'aes128gcm');
});

test('nachricht: abgelaufene Geräte (410/404) werden gelöscht, andere Fehler gezählt', async () => {
  await aufbau(true);
  antworten.set('https://push.example/ben1', 410);
  antworten.set('https://push.example/ben2', 500);
  const r = await (await vomTrigger({ aktion: 'nachricht', id: MID })).json();
  assert.deepEqual(r, { empfaenger: 1, gesendet: 0, abgelaufen: 1, fehler: 1 });
  assert.deepEqual(tabellen.push_abos.map((a) => a.endpoint).sort(), ['https://push.example/ben2', 'https://push.example/lena1', 'https://push.example/noah1']);
});

test('nachricht: Kanal-Abo, gelöschte und alte Nachrichten', async () => {
  await aufbau(true);
  tabellen.messages[0].body = 'ohne Erwähnung';
  tabellen.push_kanaele = [{ user_id: 'noah', channel_id: 'k1' }];
  assert.equal((await (await vomTrigger({ aktion: 'nachricht', id: MID })).json()).gesendet, 1);
  assert.equal(gesendet[0].endpoint, 'https://push.example/noah1');
  gesendet.length = 0;
  tabellen.messages[0].deleted_at = new Date().toISOString();
  assert.equal((await (await vomTrigger({ aktion: 'nachricht', id: MID })).json()).gesendet, 0);
  tabellen.messages[0].deleted_at = null;
  tabellen.messages[0].created_at = new Date(Date.now() - 3600_000).toISOString();
  assert.equal((await (await vomTrigger({ aktion: 'nachricht', id: MID })).json()).gesendet, 0);
  assert.equal(gesendet.length, 0);
  assert.equal((await vomTrigger({ aktion: 'nachricht', id: 'keine-uuid' })).status, 400);
});

test('schluessel: erzeugt das Paar einmal, liefert nur den öffentlichen Schlüssel, danach immer denselben', async () => {
  await aufbau(false);
  assert.equal((await aufruf({ aktion: 'schluessel' })).status, 403, 'ohne Herkunft');
  assert.equal((await aufruf({ aktion: 'schluessel' }, { origin: ORIGIN, authorization: 'Bearer falsch' })).status, 401);
  const a = await alsNutzer({ aktion: 'schluessel' });
  assert.equal(a.status, 200);
  const k1 = await a.json();
  assert.deepEqual(Object.keys(k1), ['publicKey']);
  assert.equal(k1.publicKey.length, 87, '65 Bytes als base64url');
  assert.equal(tabellen.push_konfig[0].vapid_public, k1.publicKey);
  assert.ok(JSON.parse(String(tabellen.push_konfig[0].vapid_private)).d, 'privater Schlüssel liegt nur in der Datenbank');
  assert.ok(!JSON.stringify(k1).includes('"d"'));
  assert.deepEqual(await (await alsNutzer({ aktion: 'schluessel' })).json(), k1);
});

test('ohne Konfiguration (Migration fehlt) oder ohne Schlüssel meldet die Funktion „nicht eingerichtet“', async () => {
  await aufbau(true);
  delete tabellen.push_konfig;
  assert.equal((await alsNutzer({ aktion: 'schluessel' })).status, 503);
  assert.equal((await vomTrigger({ aktion: 'nachricht', id: MID })).status, 401);
});

test('schulplaner: signierte Anfrage an den Schulplaner (typ erinnerung, 60 s, Einmal-Kennung), kein eigener Push, Antwort wird übernommen', async () => {
  await aufbau(true);
  spSchluessel = 'ab'.repeat(32); spAufrufe.length = 0; spAntwort = () => Response.json({ geraete: 2, geschickt: 2 });
  const r = await alsNutzer({ aktion: 'schulplaner', url: 'https://boese.example' }, 'tok-lena');
  assert.deepEqual(await r.json(), { geraete: 2, gesendet: 2, abgelaufen: 0 });
  assert.equal(spAufrufe.length, 1);
  assert.equal(spAufrufe[0].url, 'https://schulplaner.cyou/api/partner/klassentalk/erinnerung', 'feste Adresse, nie vom Client');
  assert.equal(gesendet.length, 0, 'kein eigener Push von KlassenTalk+');
  const [payload, sig] = spAufrufe[0].ausweis.split('.');
  const daten = JSON.parse(Buffer.from(payload, 'base64url').toString());
  assert.deepEqual({ v: daten.v, typ: daten.typ, aud: daten.aud, sub: daten.sub, laufzeit: daten.exp - daten.iat }, { v: 1, typ: 'erinnerung', aud: 'klassentalk', sub: 'sp-lena', laufzeit: 60 });
  assert.match(daten.nonce, /^[A-Za-z0-9_-]{16,80}$/);
  const erwartet = createHmac('sha256', Buffer.from(spSchluessel, 'hex')).update(payload).digest('base64url');
  assert.equal(sig, erwartet, 'Unterschrift mit dem Partner-Schlüssel');
  await alsNutzer({ aktion: 'schulplaner' }, 'tok-lena');
  assert.notEqual(JSON.parse(Buffer.from(spAufrufe[1].ausweis.split('.')[0], 'base64url').toString()).nonce, daten.nonce, 'jede Anfrage hat eine neue Kennung');
  // Der Erinnerungs-Ausweis taugt nie zum Anmelden
  const nonce = daten.nonce;
  await assert.rejects(() => ausweisPruefen(spAufrufe[0].ausweis, nonce, spSchluessel!, daten.iat + 1));
  // ohne Gerät im Schulplaner: kein Fehler, aber gesendet = 0
  spAntwort = () => Response.json({ geraete: 0, geschickt: 0 });
  assert.deepEqual(await (await alsNutzer({ aktion: 'schulplaner' }, 'tok-lena')).json(), { geraete: 0, gesendet: 0, abgelaufen: 0 });
  assert.equal((await aufruf({ aktion: 'schulplaner' }, { origin: 'https://boese.example', authorization: 'Bearer tok-lena' })).status, 403);
});

test('schulplaner: Fehler des Schulplaners werden verständlich weitergegeben; ohne Schlüssel oder ohne Konto-Kennung nichts gesendet', async () => {
  await aufbau(true);
  spSchluessel = 'ab'.repeat(32);
  const fehler = async (antwort: () => Response | Promise<Response>) => {
    spAntwort = antwort; spAufrufe.length = 0;
    const r = await alsNutzer({ aktion: 'schulplaner' }, 'tok-noah');
    return [r.status, (await r.json()).fehler];
  };
  assert.deepEqual(await fehler(() => Response.json({ error: 'Konto nicht gefunden.' }, { status: 404 })), [502, 'Dein Schulplaner-Konto wurde nicht gefunden.']);
  assert.deepEqual(await fehler(() => Response.json({ error: 'Nicht erlaubt.' }, { status: 401 })), [502, 'Der Schulplaner hat die Anfrage nicht angenommen.']);
  assert.deepEqual(await fehler(() => Response.json({}, { status: 500 })), [502, 'Der Schulplaner hat die Anfrage nicht angenommen.']);
  assert.deepEqual(await fehler(() => Response.json({}, { status: 429 })), [429, 'Zu viele Anfragen. Warte kurz.']);
  assert.deepEqual(await fehler(() => { throw new Error('offline'); }), [502, 'Der Schulplaner ist gerade nicht erreichbar.']);
  // ohne Schlüssel (Secret fehlt)
  spSchluessel = null; spAufrufe.length = 0;
  const ohne = await alsNutzer({ aktion: 'schulplaner' }, 'tok-lena');
  assert.equal(ohne.status, 503);
  assert.equal(spAufrufe.length, 0);
  // Konto ohne Schulplaner-Kennung
  spSchluessel = 'ab'.repeat(32);
  benutzer.set('tok-otto', 'otto');
  (tabellen.profiles as Zeile[]).push({ ...profil('otto', 'Otto'), sp_id: null });
  assert.equal((await alsNutzer({ aktion: 'schulplaner' }, 'tok-otto')).status, 403);
  assert.equal(spAufrufe.length, 0);
});

test('test: Test-Mitteilung nur an die eigenen Geräte; Nutzer ohne Profil und fremde Herkunft abgewiesen; Tempo begrenzt', async () => {
  await aufbau(true);
  const r = await alsNutzer({ aktion: 'test' });
  assert.deepEqual(await r.json(), { geraete: 2, gesendet: 2, abgelaufen: 0 });
  assert.deepEqual(gesendet.map((g) => g.endpoint).sort(), ['https://push.example/ben1', 'https://push.example/ben2']);
  assert.equal((await aufruf({ aktion: 'test' }, { origin: 'https://boese.example', authorization: 'Bearer tok-ben' })).status, 403);
  benutzer.set('tok-fremd', 'unbekannt');
  assert.equal((await alsNutzer({ aktion: 'test' }, 'tok-fremd')).status, 403);
  assert.equal((await alsNutzer({ aktion: 'unsinn' })).status, 400);
  for (let i = 0; i < 4; i++) await alsNutzer({ aktion: 'test' });
  assert.equal((await alsNutzer({ aktion: 'test' })).status, 429);
});
