// Test der Edge Function push (supabase/functions/push/index.ts) mit Attrappen für Datenbank, Deno und Push-Dienst.
// Start: node --test supabase/functions/_shared/*.test.ts
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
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
(globalThis as any).Deno = {
  env: { get: (k: string) => ({ SUPABASE_URL: 'https://x.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service' } as Record<string, string>)[k] },
  serve: (h: typeof handler) => { handler = h; },
};
await import('../push/index.ts');

const gesendet: { endpoint: string; kopf: Record<string, string> }[] = [];
const antworten = new Map<string, number>(); // Endpunkt → Status (Standard 201)
globalThis.fetch = (async (url: string, opt: RequestInit) => {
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
  tabellen.profiles = [profil('lena', 'Lena'), profil('ben', 'Ben'), profil('noah', 'Noah', 'admin')];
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

test('schulplaner: Erinnerung nur an die eigenen Geräte, feste Schulplaner-Adresse (nie vom Client), gleiche Absicherung wie test', async () => {
  await aufbau(true);
  const r = await alsNutzer({ aktion: 'schulplaner', url: 'https://boese.example' });
  assert.deepEqual(await r.json(), { geraete: 2, gesendet: 2, abgelaufen: 0 });
  assert.deepEqual(gesendet.map((g) => g.endpoint).sort(), ['https://push.example/ben1', 'https://push.example/ben2']);
  assert.equal((await aufruf({ aktion: 'schulplaner' }, { origin: 'https://boese.example', authorization: 'Bearer tok-ben' })).status, 403);
  benutzer.set('tok-fremd', 'unbekannt');
  assert.equal((await alsNutzer({ aktion: 'schulplaner' }, 'tok-fremd')).status, 403);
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
