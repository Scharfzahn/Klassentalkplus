// Kreuztest: echter Schulplaner-Code (Kopie MIT angewendetem Patch docs/schulplaner-klassentalk.patch)
// gegen die Ausweis-Prüfung von KlassenTalk+. Nichts davon berührt echte Daten (DATA_DIR = Wegwerf-Ordner).
// Start:  SP_DIR=<Schulplaner-Kopie mit Patch und npm ci>  KT_DIR=$PWD  DATA_DIR=$(mktemp -d)  node tests/schulplaner-kreuztest.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
const SP = process.env.SP_DIR;
const KT = process.env.KT_DIR;
const db = await import(`${SP}/server/db.js`);
db.loadDb();
const w = await import(`${SP}/server/wermachtwas.js`);
const { ausweisPruefen, AusweisError } = await import(`${KT}/supabase/functions/_shared/ausweis.ts`);
const { zufallsKennung } = { zufallsKennung: (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('base64url') };

const p = w.partnerFinden('klassentalk');
assert.ok(p, 'Partner klassentalk bekannt');
assert.equal(w.partnerFinden('gibtsnicht'), null);
assert.equal(w.partnerStatus(p).aktiv, false);
const { schluessel } = w.partnerSetzen(p, { aktiv: true });
assert.match(schluessel, /^[0-9a-f]{64}$/);
assert.equal(w.partnerStatus(p).aktiv, true);

// Rücksprung nur an die Pages-Adresse
assert.equal(w.zurueckErlaubt(p, 'https://scharfzahn.github.io/Klassentalkplus/'), true);
assert.equal(w.zurueckErlaubt(p, 'https://scharfzahn.github.io/Klassentalkplus/index.html'), true);
assert.equal(w.zurueckErlaubt(p, 'https://scharfzahn.github.io/Geoquest/'), false);
assert.equal(w.zurueckErlaubt(p, 'https://boese.example/Klassentalkplus/'), false);

// Anfrage-Kennung, wie sie die App erzeugt (24 Zufallsbytes)
const state = zufallsKennung(24);
assert.equal(w.nonceOk(state), true, 'App-state passt zum Schulplaner-Muster');

// Ausweis vom echten Schulplaner-Code → Prüfung auf der Supabase-Seite
const ausweis = w.ausweisErstellen(p, { id: 7, displayName: '  Noah  ', username: 'noah' }, state);
const a = await ausweisPruefen(ausweis, state, schluessel);
assert.deepEqual({ sub: a.sub, name: a.name }, { sub: '7', name: 'Noah' });
console.log('ok   Ausweis vom echten Schulplaner wird akzeptiert:', JSON.stringify({ sub: a.sub, name: a.name }));

// Ausweis einer anderen Partnerseite (Geoquest) darf bei KlassenTalk+ nicht gehen
const g = w.partnerFinden('geoquest');
const gk = w.partnerSetzen(g, { aktiv: true }).schluessel;
const fremd = w.ausweisErstellen(g, { id: 7, displayName: 'Noah' }, state);
await assert.rejects(ausweisPruefen(fremd, state, gk), (e) => e instanceof AusweisError && e.code === 'ziel');
await assert.rejects(ausweisPruefen(fremd, state, schluessel), (e) => e instanceof AusweisError && e.code === 'signatur');
console.log('ok   Geoquest-Ausweis wird abgelehnt (anderes Ziel, anderer Schlüssel)');

// Die echte Route /verbinden/klassentalk
const { default: express } = await import(`${SP}/node_modules/express/index.js`);
const { verbindenRouter } = await import(`${SP}/server/routes-verbinden.js`);
const app = express(); app.use(express.urlencoded({ extended: false })); app.use(verbindenRouter);
const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const q = (z) => new URLSearchParams({ zurueck: z, state, server: 'KlassenTalk+' });
let r = await fetch(`${base}/verbinden/klassentalk?${q('https://scharfzahn.github.io/Klassentalkplus/')}`);
let t = await r.text();
assert.equal(r.status, 200); assert.match(t, /Mit Schulplaner anmelden/); assert.match(t, /KlassenTalk\+/); assert.match(t, /💬/);
assert.match(r.headers.get('content-security-policy'), /form-action 'self' https:\/\/scharfzahn\.github\.io/);
console.log('ok   /verbinden/klassentalk zeigt die Anmeldeseite (CSP erlaubt Rückleitung nur an Pages)');
r = await fetch(`${base}/verbinden/klassentalk?${q('https://boese.example/')}`);
assert.equal(r.status, 400); console.log('ok   Fremde Rücksprung-Adresse → 400');
r = await fetch(`${base}/verbinden/gibtsnicht?${q('https://scharfzahn.github.io/Klassentalkplus/')}`);
assert.equal(r.status, 404); console.log('ok   Unbekannte Partnerseite → 404');
srv.close();
console.log('\nKREUZTEST BESTANDEN');
process.exit(0);
