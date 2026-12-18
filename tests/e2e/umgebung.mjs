// Gemeinsamer Aufbau der Browser-Tests: kleiner Webserver für app/, Chromium, Beispieldaten
// (Personen, Kanäle, Nachrichten) und oeffnen() = App starten und per nachgebautem Schulplaner anmelden.
// Supabase wird nachgebaut (fake-supabase.mjs), getestet wird die App selbst.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installieren, neuesBackend } from './fake-supabase.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = fileURLToPath(new URL('../../app/', import.meta.url));
const SHOTS = process.env.KF_SHOTS;
const SB_HOST = new URL(readFileSync(new URL('../../app/js/config.js', import.meta.url), 'utf8').match(/supabaseUrl: '([^']+)'/)[1]).host;
const TYPEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export const server = createServer(async (req, res) => {
  const pfad = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const datei = join(APP, pfad.endsWith('/') ? `${pfad}index.html` : pfad);
    res.writeHead(200, { 'Content-Type': TYPEN[extname(datei)] ?? 'application/octet-stream' }).end(await readFile(datei));
  } catch { res.writeHead(404).end('nicht gefunden'); }
}).listen(0);
const ORIGIN = `http://localhost:${server.address().port}`;

export const person = (n, name, role = 'member') => ({ id: `00000000-0000-0000-0000-00000000000${n}`, display_name: name, role, status_manual: null, share_read_receipts: true, muted_until: null, shop_ping: false, einfuehrung: 1 });
export const NOAH = person(1, 'Noah', 'member');
export const EMANUEL = person(2, 'Emanuel', 'admin');
export const LENA = person(3, 'Lena', 'member');
export const KANAL = (name, position, extra = {}) => ({ id: `c-${name}`, name, topic: null, is_announcement: false, min_read_role: 'member', min_write_role: 'member', position, ...extra });
const vor = (min) => new Date(Date.now() - min * 60_000).toISOString();
let nr = 0;
const nachricht = (kanal, von, body, min, extra = {}) => ({
  id: `m-${++nr}`, channel_id: `c-${kanal}`, author_id: von?.id ?? null, bot_slug: null, kind: 'text', body, reply_to: null,
  created_at: vor(min), edited_at: null, deleted_at: null, deleted_by: null, ...extra,
});

export function daten(ich = NOAH) {
  nr = 0;
  const kanaele = [
    KANAL('ankündigungen', 1, { is_announcement: true, min_write_role: 'admin', topic: 'Nur Admins schreiben' }),
    KANAL('allgemein', 2, { topic: 'Alles Mögliche' }),
    KANAL('hausaufgaben', 3),
  ];
  const nachrichten = [
    nachricht('ankündigungen', EMANUEL, 'Willkommen bei KlassenTalk+! 🎉', 60 * 30),
    nachricht('allgemein', LENA, 'Hat jemand die Mathe-Hausaufgabe?', 26 * 60),
    nachricht('allgemein', EMANUEL, 'Seite 42, Aufgabe 3 bis 5', 25 * 60),
    nachricht('allgemein', LENA, 'Danke!', 25 * 60 - 1),
    nachricht('allgemein', LENA, 'Hier die Anleitung: https://example.org/mathe, falls du sie brauchst.', 25 * 60 - 2),
    nachricht('allgemein', EMANUEL, 'Wer kommt heute zum Lernen?', 12),
    nachricht('allgemein', LENA, 'Ich! 🙋', 11, { reply_to: 'm-6' }),
    nachricht('allgemein', NOAH, 'Ich auch, bin um 15 Uhr da.', 9),
  ];
  const leute = [NOAH, EMANUEL, LENA].map((p) => ({ ...p })); // Kopien: Szenarien dürfen sich nicht beeinflussen
  const b = neuesBackend({ ich: leute.find((p) => p.id === ich.id), leute, kanaele, nachrichten });
  b.ungelesen = { 'c-allgemein': 2, 'c-ankündigungen': 1 };
  return b;
}

// Sprach-Tests setzen KF_MIKROFON=1 (vor dem Import): Chromium bekommt dann ein künstliches Mikrofon, das ohne Rückfrage erlaubt ist.
export const MIKROFON = !!process.env.KF_MIKROFON;
export const browser = await chromium.launch({ args: MIKROFON ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : [] });
export const ok = (t) => console.log('ok  ', t);
export const csp = (p) => p.filter((t) => /content security policy|refused to/i.test(t));

export async function oeffnen(b, { breit = false, dunkel = false, vorStart = null } = {}) {
  const ctx = await browser.newContext({
    viewport: breit ? { width: 1100, height: 760 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !breit, hasTouch: !breit,
    colorScheme: dunkel ? 'dark' : 'light', locale: 'de-DE', timezoneId: 'Europe/Berlin',
  });
  if (MIKROFON) await ctx.grantPermissions(['microphone']);
  const page = await ctx.newPage();
  const probleme = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) probleme.push(m.text()); });
  page.on('pageerror', (e) => probleme.push(`pageerror: ${e.message}`));
  await ctx.route('https://schulplaner.cyou/**', (route) => {
    const u = new URL(route.request().url());
    return route.fulfill({ status: 303, headers: { location: `${u.searchParams.get('zurueck')}#${new URLSearchParams({ sp: 'A.B', state: u.searchParams.get('state') })}` } });
  });
  await installieren(ctx, SB_HOST, b);
  await vorStart?.({ ctx, page }); // z. B. page.addInitScript(...)
  await page.goto(`${ORIGIN}/`);
  await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).click();
  await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
  return { ctx, page, probleme };
}
export const foto = async (page, name) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
export const verlauf = (page) => page.getByRole('log');
export const warten = (page, ms = 700) => page.waitForTimeout(ms);

/** Test beenden: Browser und Server schließen, Rückgabecode setzen. */
export async function beenden(fehler) {
  await browser.close();
  server.close();
  process.exit(fehler ? 1 : 0);
}
