// Tests für die Ausweis-Prüfung. Der Ausweis wird wie im Schulplaner gebaut
// (server/wermachtwas.js, ausweisErstellen) – mit node:crypto statt Web-Crypto.
// Start: node --test supabase/functions/_shared/
import { createHmac, randomBytes } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AusweisError, ausweisPruefen, erinnerungsAusweis, platzhalterMail } from './ausweis.ts';

const SCHLUESSEL = randomBytes(32).toString('hex'); // wie partnerSetzen(): randomBytes(32).toString('hex')
const NONCE = randomBytes(24).toString('base64url');
const JETZT = 1_800_000_000;

function bauen(felder: Record<string, unknown> = {}, schluessel = SCHLUESSEL): string {
  const payload = Buffer.from(JSON.stringify({
    v: 1, aud: 'klassentalk', sub: '42', name: 'Noah', iat: JETZT, exp: JETZT + 120, nonce: NONCE, ...felder,
  }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', Buffer.from(schluessel, 'hex')).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

async function code(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { return e instanceof AusweisError ? e.code : `anderer Fehler: ${e}`; }
  return 'kein Fehler';
}

test('gültiger Ausweis wird akzeptiert', async () => {
  const a = await ausweisPruefen(bauen(), NONCE, SCHLUESSEL, JETZT + 5);
  assert.deepEqual(a, { sub: '42', name: 'Noah', nonce: NONCE, exp: JETZT + 120 });
});

test('Name wird bereinigt und gekürzt', async () => {
  const a = await ausweisPruefen(bauen({ name: `  Max   ${'x'.repeat(80)} ` }), NONCE, SCHLUESSEL, JETZT);
  assert.equal(a.name.length, 40);
  assert.ok(a.name.startsWith('Max x'));
  assert.equal((await ausweisPruefen(bauen({ name: '   ' }), NONCE, SCHLUESSEL, JETZT)).name, 'Unbenannt');
});

test('falscher Schlüssel → Signatur', async () => {
  assert.equal(await code(ausweisPruefen(bauen({}, randomBytes(32).toString('hex')), NONCE, SCHLUESSEL, JETZT)), 'signatur');
});

test('veränderter Inhalt → Signatur', async () => {
  const [p, s] = bauen().split('.');
  const boese = Buffer.from(JSON.stringify({ v: 1, aud: 'klassentalk', sub: '1', name: 'Chef', iat: JETZT, exp: JETZT + 120, nonce: NONCE })).toString('base64url');
  assert.equal(await code(ausweisPruefen(`${boese}.${s}`, NONCE, SCHLUESSEL, JETZT)), 'signatur');
  assert.equal(await code(ausweisPruefen(`${p}.${s.slice(0, -2)}AA`, NONCE, SCHLUESSEL, JETZT)), 'signatur');
});

test('Ausweis einer anderen Seite (Geoquest) wird abgelehnt', async () => {
  assert.equal(await code(ausweisPruefen(bauen({ aud: 'geoquest' }), NONCE, SCHLUESSEL, JETZT)), 'ziel');
});

test('abgelaufen', async () => {
  assert.equal(await code(ausweisPruefen(bauen(), NONCE, SCHLUESSEL, JETZT + 121)), 'abgelaufen');
  assert.equal(await code(ausweisPruefen(bauen(), NONCE, SCHLUESSEL, JETZT + 120)), 'abgelaufen');
});

test('Laufzeit über 120 s oder Ausstellung in der Zukunft', async () => {
  assert.equal(await code(ausweisPruefen(bauen({ exp: JETZT + 3600 }), NONCE, SCHLUESSEL, JETZT)), 'zeit');
  assert.equal(await code(ausweisPruefen(bauen({ iat: JETZT + 600, exp: JETZT + 700 }), NONCE, SCHLUESSEL, JETZT)), 'zeit');
});

test('falsche Anfrage-Kennung (state)', async () => {
  assert.equal(await code(ausweisPruefen(bauen(), randomBytes(24).toString('base64url'), SCHLUESSEL, JETZT)), 'anfrage');
  assert.equal(await code(ausweisPruefen(bauen(), 42, SCHLUESSEL, JETZT)), 'format');
});

test('kaputte Eingaben', async () => {
  for (const x of [undefined, null, 5, '', 'abc', 'a.b.c', '.', 'a.', '.b', '!!.??', 'x'.repeat(3000)]) {
    const c = await code(ausweisPruefen(x, NONCE, SCHLUESSEL, JETZT));
    assert.ok(['format', 'signatur'].includes(c), `${String(x).slice(0, 10)} → ${c}`);
  }
});

test('fehlende oder unsinnige Felder', async () => {
  for (const f of [{ sub: '' }, { sub: 5 }, { sub: 'x'.repeat(101) }, { exp: 'bald' }, { nonce: 'kurz' }, { v: 2 }]) {
    const c = await code(ausweisPruefen(bauen(f), NONCE, SCHLUESSEL, JETZT));
    assert.ok(['format', 'ziel'].includes(c), `${JSON.stringify(f)} → ${c}`);
  }
});

test('ungültiger Server-Schlüssel wird gemeldet', async () => {
  assert.equal(await code(ausweisPruefen(bauen(), NONCE, 'nicht-hex', JETZT)), 'schluessel');
  assert.equal(await code(ausweisPruefen(bauen(), NONCE, '', JETZT)), 'schluessel');
});

test('Platzhalter-Adresse ist stabil, verschieden und enthält die Kennung nicht', async () => {
  const a = await platzhalterMail('42');
  assert.equal(a, await platzhalterMail('42'));
  assert.notEqual(a, await platzhalterMail('43'));
  assert.match(a, /^[0-9a-f]{32}@klassentalk\.invalid$/);
});

test('Ausweis mit „typ“ (Erinnerung) taugt nicht zum Anmelden', async () => {
  assert.equal(await code(ausweisPruefen(bauen({ typ: 'erinnerung' }), NONCE, SCHLUESSEL, JETZT + 5)), 'ziel');
});

test('erinnerungsAusweis: Format wie im Schulplaner erwartet (typ, aud, sub, 60 s, Einmal-Kennung, Unterschrift)', async () => {
  const a = await erinnerungsAusweis('42', SCHLUESSEL, JETZT);
  const [payload, sig] = a.split('.');
  assert.equal(sig, createHmac('sha256', Buffer.from(SCHLUESSEL, 'hex')).update(payload).digest('base64url'));
  const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const { nonce: _n, ...ohneNonce } = d;
  assert.deepEqual(ohneNonce, { v: 1, typ: 'erinnerung', aud: 'klassentalk', sub: '42', iat: JETZT, exp: JETZT + 60 });
  assert.match(d.nonce, /^[A-Za-z0-9_-]{16,80}$/);
  assert.notEqual(JSON.parse(Buffer.from((await erinnerungsAusweis('42', SCHLUESSEL, JETZT)).split('.')[0], 'base64url').toString()).nonce, d.nonce);
  await assert.rejects(() => erinnerungsAusweis('42', 'kein-hex'));
});
