// Echter Test der Desktop-App: startet Electron (unter xvfb), meldet sich im nachgebauten Supabase an, startet ein Fake-Spiel
// (ein Programm in …/steamapps/common/Hades/) und prüft: Brücke da, Status wird „Zocken“, Spiel weg → wieder „Online“.
// Start: npm run test:e2e   (Linux, braucht Playwright und xvfb)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { daten, server, ok, beenden } from '../../tests/e2e/umgebung.mjs';
import { installieren } from '../../tests/e2e/fake-supabase.mjs';

const { _electron: electron } = createRequire(import.meta.url)('playwright');
const electronPfad = createRequire(import.meta.url)('electron'); // Pfad der Programmdatei
const ordner = fileURLToPath(new URL('..', import.meta.url));
const SB_HOST = 'cxqdcbdijcksawqydyrh.supabase.co';
const warteBis = async (fn, text, ms = 15000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};

let fehler = 0; let app; let spiel;
const datenOrdner = mkdtempSync(join(tmpdir(), 'kt-desktop-'));
try {
  const b = daten();
  const url = `http://localhost:${server.address().port}/`;
  app = await electron.launch({
    cwd: ordner, executablePath: electronPfad,
    args: ['.', '--no-sandbox', `--user-data-dir=${datenOrdner}`],
    env: { ...process.env, KT_URL: url, KT_ABTASTEN_MS: '400' },
  });
  const ctx = app.context();
  await ctx.route('https://schulplaner.cyou/**', (route) => {
    const u = new URL(route.request().url());
    return route.fulfill({ status: 303, headers: { location: `${u.searchParams.get('zurueck')}#${new URLSearchParams({ sp: 'A.B', state: u.searchParams.get('state') })}` } });
  });
  await installieren(ctx, SB_HOST, b);
  const page = await app.firstWindow();
  await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).waitFor();
  await page.waitForTimeout(3000); // der Service Worker der App richtet sich beim ersten Start ein; davor nicht anmelden
  await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).click();
  await page.getByRole('navigation', { name: 'Kanäle' }).waitFor({ timeout: 45000 });

  const br = await page.evaluate(() => ({ ist: window.klassentalkDesktop?.ist, spielFn: typeof window.klassentalkDesktop?.beiSpielWechsel, node: typeof require, process: typeof process }));
  assert.deepEqual(br, { ist: true, spielFn: 'function', node: 'undefined', process: 'undefined' }, 'Brücke da, aber kein Node im Seitenfenster');
  ok('Fenster lädt die App, Anmeldung läuft im Fenster, Brücke vorhanden, Seite hat keinen Node-Zugriff');

  const punkt = page.locator('.nutzer .statuspunkt');
  assert.equal(await punkt.getAttribute('data-status'), 'online');
  // Fake-Spiel: ein Programm im Steam-Ordner „Hades“
  const spielOrdner = join(mkdtempSync(join(tmpdir(), 'kt-spiel-')), 'steamapps', 'common', 'Hades');
  mkdirSync(spielOrdner, { recursive: true });
  copyFileSync('/bin/sleep', join(spielOrdner, 'hades'));
  chmodSync(join(spielOrdner, 'hades'), 0o755);
  spiel = spawn(join(spielOrdner, 'hades'), ['600'], { stdio: 'ignore' });
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'gaming', 'Status wird Zocken');
  assert.match(await page.locator('.nutzer').innerText(), /Spielt Hades/);
  assert.deepEqual(b.aufrufe.profil, [], 'nichts in der Datenbank');
  ok('Fake-Spiel gestartet → „Spielt Hades“ und Status „Zocken“');

  spiel.kill();
  await warteBis(async () => (await punkt.getAttribute('data-status')) === 'online', 'wieder Online');
  assert.doesNotMatch(await page.locator('.nutzer').innerText(), /Spielt/);
  ok('Spiel beendet → wieder „Online“');

  // Angemeldet bleiben: App ganz beenden, neu starten (gleicher Benutzerordner) → direkt im Chat, ohne Anmeldung
  await app.close();
  app = await electron.launch({ cwd: ordner, executablePath: electronPfad, args: ['.', '--no-sandbox', `--user-data-dir=${datenOrdner}`], env: { ...process.env, KT_URL: url, KT_ABTASTEN_MS: '400' } });
  await installieren(app.context(), SB_HOST, b);
  const page2 = await app.firstWindow();
  await page2.getByRole('navigation', { name: 'Kanäle' }).waitFor({ timeout: 45000 });
  assert.equal(await page2.getByRole('button', { name: /Mit Schulplaner anmelden/ }).count(), 0);
  ok('Nach dem Neustart noch angemeldet');
  console.log('\nALLE DESKTOP-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 10).join('\n') ?? e.message);
} finally {
  spiel?.kill();
  await app?.close().catch(() => {});
  await beenden(fehler);
}
