// Test für webpush.ts: die verschlüsselte Nutzlast lässt sich mit dem Schlüssel des Empfängers wieder lesen (RFC 8291),
// das VAPID-Token ist mit dem öffentlichen Schlüssel prüfbar. Start: node --test supabase/functions/_shared/webpush.test.ts
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base64url, senden, vapidErzeugen, vapidKopf, verschluesseln, vonBase64url } from './webpush.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();

async function empfaenger() {
  const paar = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { paar, p256dh: base64url(pub), auth: base64url(auth), authBytes: auth, pub };
}

/** Gegenstück im Browser: Nutzlast (aes128gcm) mit dem privaten Schlüssel des Empfängers entschlüsseln. */
async function entschluesseln(daten: Uint8Array, e: Awaited<ReturnType<typeof empfaenger>>): Promise<string> {
  const salz = daten.slice(0, 16);
  const idLen = daten[20];
  const absenderPub = daten.slice(21, 21 + idLen);
  const chiffre = daten.slice(21 + idLen);
  const absender = await crypto.subtle.importKey('raw', absenderPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: absender }, e.paar.privateKey, 256));
  const hk = async (s: Uint8Array, k: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: s, info }, await crypto.subtle.importKey('raw', k, 'HKDF', false, ['deriveBits']), n * 8));
  const cat = (...t: Uint8Array[]) => { const a = new Uint8Array(t.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of t) { a.set(x, i); i += x.length; } return a; };
  const prk = await hk(e.authBytes, ecdh, cat(enc.encode('WebPush: info\0'), e.pub, absenderPub), 32);
  const cek = await hk(salz, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hk(salz, prk, enc.encode('Content-Encoding: nonce\0'), 12);
  const klar = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), chiffre));
  assert.equal(klar.at(-1), 2, 'Trenner am Ende');
  return dec.decode(klar.slice(0, -1));
}

test('Verschlüsselte Nutzlast kommt beim Empfänger unverändert an (inkl. Umlaute und Emoji)', async () => {
  const e = await empfaenger();
  const text = JSON.stringify({ title: 'Erwähnung in #allgemein', body: 'Lena hat dich erwähnt 🎉' });
  const daten = await verschluesseln(enc.encode(text), e.p256dh, e.auth);
  assert.equal(daten.length, 16 + 4 + 1 + 65 + enc.encode(text).length + 1 + 16, 'Kopf + Text + Trenner + GCM-Tag');
  assert.equal(await entschluesseln(daten, e), text);
});

test('Jede Nachricht hat anderes Salz und anderen Schlüssel', async () => {
  const e = await empfaenger();
  const a = await verschluesseln(enc.encode('x'), e.p256dh, e.auth);
  const b = await verschluesseln(enc.encode('x'), e.p256dh, e.auth);
  assert.notDeepEqual(a.slice(0, 16), b.slice(0, 16));
  assert.notDeepEqual(a.slice(21, 86), b.slice(21, 86));
});

test('Zu große Nutzlast wird abgelehnt', async () => {
  const e = await empfaenger();
  await assert.rejects(() => verschluesseln(new Uint8Array(4000), e.p256dh, e.auth), /zu groß/);
});

test('VAPID: Token ist mit dem öffentlichen Schlüssel prüfbar und nennt Ziel und Absender', async () => {
  const schluessel = await vapidErzeugen();
  assert.equal(vonBase64url(schluessel.publicKey).length, 65, 'unkomprimierter Punkt');
  assert.equal(vonBase64url(schluessel.publicKey)[0], 4);
  const kopf = await vapidKopf('https://fcm.googleapis.com/fcm/send/abc', 'mailto:admin@example.org', schluessel, Date.UTC(2026, 11, 19));
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(kopf);
  assert.ok(m, kopf);
  assert.equal(m[4], schluessel.publicKey);
  const inhalt = JSON.parse(dec.decode(vonBase64url(m[2])));
  assert.deepEqual(inhalt, { aud: 'https://fcm.googleapis.com', exp: Math.floor(Date.UTC(2026, 11, 19) / 1000) + 43200, sub: 'mailto:admin@example.org' });
  const pub = await crypto.subtle.importKey('raw', vonBase64url(schluessel.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, vonBase64url(m[3]), enc.encode(`${m[1]}.${m[2]}`)), true, 'Signatur stimmt');
});

test('senden(): Kopfzeilen, Statuscodes und „abgelaufen“ bei 404/410', async () => {
  const e = await empfaenger();
  const schluessel = await vapidErzeugen();
  let gesehen: { url: string; init: RequestInit } | null = null;
  const antwort = (status: number) => (async (url: string, init: RequestInit) => { gesehen = { url, init }; return new Response(null, { status }); }) as unknown as typeof fetch;
  const abo = { endpoint: 'https://push.example.org/abc', p256dh: e.p256dh, auth: e.auth };
  const ok = await senden(abo, { title: 'T' }, 'mailto:a@b.de', schluessel, antwort(201));
  assert.deepEqual(ok, { ok: true, status: 201, abgelaufen: false });
  const h = gesehen!.init.headers as Record<string, string>;
  assert.equal(h['Content-Encoding'], 'aes128gcm');
  assert.match(h.Authorization, /^vapid t=/);
  assert.equal(gesehen!.url, abo.endpoint);
  assert.equal((await senden(abo, {}, 'mailto:a@b.de', schluessel, antwort(410))).abgelaufen, true);
  assert.equal((await senden(abo, {}, 'mailto:a@b.de', schluessel, antwort(404))).abgelaufen, true);
  assert.deepEqual(await senden(abo, {}, 'mailto:a@b.de', schluessel, antwort(500)), { ok: false, status: 500, abgelaufen: false });
});

test('Testvektor aus RFC 8291, Anhang A (feste Schlüssel und Salz)', async () => {
  const asPriv = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
  const asPub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const uaPub = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
  const pub = vonBase64url(asPub);
  const jwk = { kty: 'EC', crv: 'P-256', d: asPriv, x: base64url(pub.slice(1, 33)), y: base64url(pub.slice(33, 65)), ext: true };
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publicKey = await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const aus = await verschluesseln(enc.encode('When I grow up, I want to be a watermelon'), uaPub, 'BTBZMqHH6r4Tts7J_aSIgg', vonBase64url('DGv6ra1nlYgDCS1FRnbzlw'), { privateKey, publicKey } as CryptoKeyPair);
  assert.equal(
    base64url(aus),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});
