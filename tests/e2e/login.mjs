// Ende-zu-Ende-Test des Logins im echten Browser (Chromium via Playwright).
// Schulplaner und Supabase werden nachgebaut (page.route); getestet wird die App selbst.
// Start: node tests/e2e/login.mjs   (Bildschirmfotos landen in $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = fileURLToPath(new URL('../../app/', import.meta.url));
const SHOTS = process.env.KF_SHOTS;
// Adresse des Supabase-Projekts aus der App-Konfiguration (wird im Test nachgebaut, nie wirklich angesprochen)
const SB_HOST = new URL(readFileSync(new URL('../../app/js/config.js', import.meta.url), 'utf8').match(/supabaseUrl: '([^']+)'/)[1]).host;
const TYPEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  const pfad = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const datei = join(APP, pfad.endsWith('/') ? `${pfad}index.html` : pfad);
    res.writeHead(200, { 'Content-Type': TYPEN[extname(datei)] ?? 'application/octet-stream' }).end(await readFile(datei));
  } catch { res.writeHead(404).end('nicht gefunden'); }
}).listen(0);
const ORIGIN = `http://localhost:${server.address().port}`;

import { installieren, neuesBackend } from './fake-supabase.mjs';
const ICH = { id: '11111111-2222-3333-4444-555555555555', display_name: 'Noah', role: 'admin', status_manual: null, muted_until: null, shop_ping: false, einfuehrung: 1 };
const KANAL = (name, extra = {}) => ({ id: `c-${name}`, name, topic: null, is_announcement: false, min_read_role: 'member', min_write_role: 'member', position: 1, ...extra });
const neuesBackendFuerLogin = (loginFehler = null) => neuesBackend({ ich: ICH, leute: [ICH], kanaele: [KANAL('allgemein')], loginFehler });

const browser = await chromium.launch();
let fehlerAnzahl = 0;
const ok = (t) => console.log('ok  ', t);

async function neueSeite({ dunkel = false, aufrufe = {} } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true,
    colorScheme: dunkel ? 'dark' : 'light', locale: 'de-DE',
  });
  const page = await ctx.newPage();
  const probleme = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') probleme.push(m.text()); });
  page.on('pageerror', (e) => probleme.push(`pageerror: ${e.message}`));

  // Nachgebauter Schulplaner: leitet wie nach "Erlauben" zurück, mit Ausweis im #-Teil
  await ctx.route('https://schulplaner.cyou/**', (route) => {
    const u = new URL(route.request().url());
    aufrufe.schulplaner = u;
    const ziel = u.searchParams.get('zurueck');
    return route.fulfill({ status: 303, headers: { location: `${ziel}#${new URLSearchParams({ sp: 'AUSWEIS.SIGNATUR', state: u.searchParams.get('state') })}` } });
  });
  const backend = neuesBackendFuerLogin(aufrufe.loginFehler);
  await installieren(ctx, SB_HOST, backend);
  aufrufe.backend = backend;
  return { ctx, page, probleme };
}
const csp = (p) => p.filter((t) => /content security policy|refused to/i.test(t));

try {
  // 1) Login-Ansicht, Hell
  {
    const { ctx, page, probleme } = await neueSeite();
    await page.goto(`${ORIGIN}/`);
    await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).waitFor();
    assert.equal(await page.title(), 'KlassenTalk+');
    assert.equal(await page.locator('a[href*="github.com/Scharfzahn/Klassentalkplus"]').count(), 1, 'Quellcode-Link (AGPL §13)');
    await page.waitForTimeout(800); // Einblend-Animation abwarten
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/login-hell.png` });
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Login-Ansicht erscheint, Quellcode-Link da, keine CSP-Verstöße');
    await ctx.close();
  }
  // 2) Login-Ansicht, Dunkel
  {
    const { ctx, page } = await neueSeite({ dunkel: true });
    await page.goto(`${ORIGIN}/`);
    await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).waitFor();
    await page.waitForTimeout(700);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(bg, 'rgb(49, 51, 56)');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/login-dunkel.png` });
    ok('Dunkelmodus folgt dem System');
    await ctx.close();
  }
  // 3) Kompletter Ablauf
  {
    const aufrufe = {};
    const { ctx, page, probleme } = await neueSeite({ aufrufe });
    await page.goto(`${ORIGIN}/`);
    await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).click();
    await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
    const u = aufrufe.schulplaner;
    assert.equal(u.pathname, '/verbinden/klassentalk');
    assert.equal(u.searchParams.get('zurueck'), `${ORIGIN}/`);
    assert.match(u.searchParams.get('state'), /^[A-Za-z0-9_-]{16,80}$/, 'state passt zum Schulplaner-Muster');
    assert.deepEqual(aufrufe.backend.aufrufe.login, { ausweis: 'AUSWEIS.SIGNATUR', state: u.searchParams.get('state') });
    assert.deepEqual(aufrufe.backend.aufrufe.verify.token_hash, 'HASH');
    assert.equal(new URL(page.url()).hash, '', '#-Teil ist aus der Adresszeile entfernt');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('kf_state')), null, 'state ist verbraucht');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/haupt-hell.png` });
    // Konto-Fenster
    await page.getByRole('button', { name: /Mein Konto/ }).click();
    await page.getByRole('dialog').getByText('Admin · über den Schulplaner').waitFor();
    await page.waitForTimeout(500);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/konto-hell.png` });
    await page.keyboard.press('Escape'); // Konto-Blatt zu, Einstellungen auf (dort liegt „Konto löschen“)
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await page.getByRole('button', { name: /Konto löschen/ }).click();
    const weg = page.getByRole('button', { name: 'Konto endgültig löschen' });
    assert.equal(await weg.isDisabled(), true);
    await page.getByLabel(/LÖSCHEN eintippen/).fill('LÖSCHEN');
    assert.equal(await weg.isDisabled(), false);
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Kompletter Login-Ablauf, Konto-Fenster, Löschen erst nach Bestätigung');
    await ctx.close();
  }
  // 4) Fremder/alter Rücksprung wird abgelehnt
  {
    const aufrufe = {};
    const { ctx, page } = await neueSeite({ aufrufe });
    await page.goto(`${ORIGIN}/#sp=BOESE.SIGNATUR&state=falsch`);
    await page.getByText(/gehört nicht zu diesem Fenster/).waitFor();
    assert.equal(aufrufe.backend.aufrufe.login, null, 'es wird nichts an den Server geschickt');
    assert.equal(new URL(page.url()).hash, '');
    ok('Rücksprung ohne passenden state wird abgewiesen, #-Teil entfernt');
    await ctx.close();
  }
  // 5) Abbrechen im Schulplaner
  {
    const { ctx, page } = await neueSeite();
    await page.goto(`${ORIGIN}/#sp_abbruch=1&state=abc`);
    await page.getByText('Anmeldung abgebrochen.').waitFor();
    ok('Abbrechen zeigt eine freundliche Meldung');
    await ctx.close();
  }
  // 6) Server lehnt den Ausweis ab (z. B. abgelaufen)
  {
    const aufrufe = { loginFehler: 'Der Ausweis ist abgelaufen. Bitte neu anmelden.' };
    const { ctx, page } = await neueSeite({ aufrufe });
    await page.goto(`${ORIGIN}/`);
    await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).click();
    await page.getByRole('alert').getByText('Der Ausweis ist abgelaufen. Bitte neu anmelden.').waitFor();
    await page.waitForTimeout(800);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/login-fehler.png` });
    ok('Fehlermeldung des Servers wird angezeigt');
    await ctx.close();
  }
  console.log('\nALLE E2E-TESTS BESTANDEN');
} catch (e) {
  fehlerAnzahl++;
  console.error('\nFEHLER:', e.message);
} finally {
  await browser.close();
  server.close();
  process.exit(fehlerAnzahl ? 1 : 0);
}
