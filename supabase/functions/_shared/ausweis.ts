// Prüfung des Schulplaner-Ausweises („Mit Schulplaner anmelden“).
// Läuft in Supabase (Deno) und in Node – nur Web-Crypto, keine Abhängigkeiten.
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Format (siehe server/wermachtwas.js im Schulplaner):
//   base64url(JSON) + "." + base64url(HMAC-SHA256(Schlüssel, base64url(JSON)))
// Der Schlüssel ist hex-kodiert. Inhalt: { v:1, aud, sub, name, iat, exp, nonce }

export const AUDIENCE = 'klassentalk';
export const MAX_LEBENSDAUER_S = 120;
const ERLAUBTE_UHRABWEICHUNG_S = 60;

export class AusweisError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface Ausweis {
  sub: string;
  name: string;
  nonce: string;
  exp: number;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function base64urlZuBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new AusweisError('format', 'Ungültiger Ausweis.');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function hexZuBytes(hex: string): Uint8Array {
  if (!/^(?:[0-9a-fA-F]{2}){16,}$/.test(hex)) throw new AusweisError('schluessel', 'Server nicht richtig eingerichtet.');
  return Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
}

export function bytesZuHex(bytes: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Prüft Unterschrift, Zielseite, Laufzeit und Anfrage-Kennung.
 * @param state die Kennung, die der Browser vor der Weiterleitung selbst erzeugt hat
 * @param jetzt aktuelle Zeit in Sekunden (nur für Tests änderbar)
 */
export async function ausweisPruefen(
  ausweis: unknown,
  state: unknown,
  schluesselHex: string,
  jetzt: number = Math.floor(Date.now() / 1000),
): Promise<Ausweis> {
  if (typeof ausweis !== 'string' || ausweis.length > 2000 || typeof state !== 'string') {
    throw new AusweisError('format', 'Ungültiger Ausweis.');
  }
  const teile = ausweis.split('.');
  if (teile.length !== 2 || !teile[0] || !teile[1]) throw new AusweisError('format', 'Ungültiger Ausweis.');
  const [payloadB64, sigB64] = teile;

  const key = await crypto.subtle.importKey(
    'raw', hexZuBytes(schluesselHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  // crypto.subtle.verify vergleicht in konstanter Zeit
  const ok = await crypto.subtle.verify('HMAC', key, base64urlZuBytes(sigB64), enc.encode(payloadB64));
  if (!ok) throw new AusweisError('signatur', 'Der Ausweis ist nicht echt.');

  let p: Record<string, unknown>;
  try {
    p = JSON.parse(dec.decode(base64urlZuBytes(payloadB64)));
  } catch {
    throw new AusweisError('format', 'Ungültiger Ausweis.');
  }
  if (typeof p !== 'object' || p === null) throw new AusweisError('format', 'Ungültiger Ausweis.');

  if (p.v !== 1 || p.aud !== AUDIENCE) throw new AusweisError('ziel', 'Der Ausweis gehört zu einer anderen Seite.');
  // Ausweise mit „typ“ (z. B. die Erinnerung an den Schulplaner) sind nie zum Anmelden gedacht
  if ('typ' in p) throw new AusweisError('ziel', 'Der Ausweis ist nicht zum Anmelden gedacht.');
  const { sub, name, iat, exp, nonce } = p;
  if (typeof sub !== 'string' || sub.length < 1 || sub.length > 100
    || typeof iat !== 'number' || typeof exp !== 'number'
    || !Number.isFinite(iat) || !Number.isFinite(exp)
    || typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(nonce)) {
    throw new AusweisError('format', 'Ungültiger Ausweis.');
  }
  if (exp <= jetzt) throw new AusweisError('abgelaufen', 'Der Ausweis ist abgelaufen. Bitte neu anmelden.');
  if (iat > jetzt + ERLAUBTE_UHRABWEICHUNG_S || exp - iat > MAX_LEBENSDAUER_S) {
    throw new AusweisError('zeit', 'Der Ausweis hat eine ungültige Laufzeit.');
  }
  if (nonce !== state) throw new AusweisError('anfrage', 'Der Ausweis gehört zu einer anderen Anfrage.');

  const anzeige = (typeof name === 'string' ? name : '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Unbenannt';
  return { sub, name: anzeige, nonce, exp };
}

/** Platzhalter-Adresse für das Supabase-Konto. Es wird nie eine Mail dorthin geschickt. */
export async function platzhalterMail(sub: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(`klassentalk|${sub}`));
  return `${bytesZuHex(hash).slice(0, 32)}@klassentalk.invalid`;
}

const zuBase64url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Unterschriebene Anfrage „Erinnerung“ an den Schulplaner (POST /api/partner/klassentalk/erinnerung, siehe server/routes-partner.js dort).
 * Gleiches Format und gleicher Schlüssel wie der Anmelde-Ausweis, aber mit typ 'erinnerung', Einmal-Kennung und nur 60 s Laufzeit.
 */
export async function erinnerungsAusweis(sub: string, schluesselHex: string, jetzt: number = Math.floor(Date.now() / 1000)): Promise<string> {
  const payload = zuBase64url(enc.encode(JSON.stringify({
    v: 1, typ: 'erinnerung', aud: AUDIENCE, sub, iat: jetzt, exp: jetzt + 60, nonce: zuBase64url(crypto.getRandomValues(new Uint8Array(24))),
  })));
  const key = await crypto.subtle.importKey('raw', hexZuBytes(schluesselHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
  return `${payload}.${zuBase64url(sig)}`;
}
