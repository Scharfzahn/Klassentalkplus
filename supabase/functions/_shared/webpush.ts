// Web Push ohne Zusatzpakete (nur WebCrypto, läuft in Deno und Node): VAPID (RFC 8292, ES256) und verschlüsselte Nutzlast
// (RFC 8291 / RFC 8188, aes128gcm). Der Push-Dienst des Browsers (FCM, Mozilla, Apple) bekommt nur verschlüsselte Bytes.
// SPDX-License-Identifier: AGPL-3.0-or-later

const enc = new TextEncoder();

export const base64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const vonBase64url = (text: string): Uint8Array => {
  const b = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const verbinden = (...teile: Uint8Array[]): Uint8Array => {
  const aus = new Uint8Array(teile.reduce((n, t) => n + t.length, 0));
  let i = 0;
  for (const t of teile) { aus.set(t, i); i += t.length; }
  return aus;
};

export type VapidSchluessel = { publicKey: string; privateJwk: JsonWebKey };

/** Neues VAPID-Schlüsselpaar: publicKey = unkomprimierter P-256-Punkt (base64url, 65 Bytes), privateJwk = privater Schlüssel. */
export async function vapidErzeugen(): Promise<VapidSchluessel> {
  const paar = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const roh = new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey));
  return { publicKey: base64url(roh), privateJwk: await crypto.subtle.exportKey('jwk', paar.privateKey) };
}

/** Kopfzeile „Authorization: vapid …“ für einen Push-Dienst (Ziel = Herkunft des Endpunkts). */
export async function vapidKopf(endpoint: string, subject: string, schluessel: VapidSchluessel, jetzt = Date.now()): Promise<string> {
  const aud = new URL(endpoint).origin;
  const kopf = base64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const inhalt = base64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(jetzt / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', schluessel.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${kopf}.${inhalt}`)));
  return `vapid t=${kopf}.${inhalt}.${base64url(sig)}, k=${schluessel.publicKey}`;
}

async function hkdf(salz: Uint8Array, geheimnis: Uint8Array, info: Uint8Array, laenge: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', geheimnis, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salz, info }, key, laenge * 8));
}

/** Nutzlast für ein Abo verschlüsseln (aes128gcm). p256dh und auth kommen als base64url aus dem Browser-Abo. */
export async function verschluesseln(nutzlast: Uint8Array, p256dh: string, auth: string, salz = crypto.getRandomValues(new Uint8Array(16)), ephemeral?: CryptoKeyPair): Promise<Uint8Array> {
  const empfaengerPub = vonBase64url(p256dh);
  const authGeheimnis = vonBase64url(auth);
  const paar = ephemeral ?? await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const meinPub = new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey));
  const empfaenger = await crypto.subtle.importKey('raw', empfaengerPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: empfaenger }, paar.privateKey, 256));
  const prk = await hkdf(authGeheimnis, ecdh, verbinden(enc.encode('WebPush: info\0'), empfaengerPub, meinPub), 32);
  const cek = await hkdf(salz, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salz, prk, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  if (nutzlast.length > 3993) throw new Error('Nutzlast zu groß.'); // ein Datensatz (4096 Bytes) minus Kopf, Tag und Trenner
  const klar = verbinden(nutzlast, new Uint8Array([2])); // 0x02 = letzter Datensatz
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, klar));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // Datensatzgröße 4096, big-endian
  return verbinden(salz, rs, new Uint8Array([meinPub.length]), meinPub, chiffre);
}

export type Abo = { endpoint: string; p256dh: string; auth: string };
export type SendeErgebnis = { ok: boolean; status: number; abgelaufen: boolean };

/** Eine Mitteilung an ein Gerät schicken. abgelaufen = das Abo gibt es nicht mehr (404/410) und gehört gelöscht. */
export async function senden(abo: Abo, nachricht: unknown, subject: string, schluessel: VapidSchluessel, holen: typeof fetch = fetch): Promise<SendeErgebnis> {
  const body = await verschluesseln(enc.encode(JSON.stringify(nachricht)), abo.p256dh, abo.auth);
  const antwort = await holen(abo.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidKopf(abo.endpoint, subject, schluessel),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(12 * 3600),
      Urgency: 'normal',
    },
    body,
  });
  await antwort.arrayBuffer().catch(() => {}); // Verbindung freigeben
  return { ok: antwort.status >= 200 && antwort.status < 300, status: antwort.status, abgelaufen: antwort.status === 404 || antwort.status === 410 };
}
