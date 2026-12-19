// Ende-zu-Ende-Test: Push-Mitteilungen (9d) in den Einstellungen. PushManager und Notification sind gestubbt (Chromium erreicht in der
// Sandbox keinen Push-Dienst), die Edge Function `push` und die Migration 0037 stammen aus fake-supabase.mjs.
// Start: node tests/e2e/push.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

/** Stub: Notification (Berechtigung) und ServiceWorkerRegistration.pushManager (ein Abo im Speicher). */
const stub = (berechtigung, { ohnePush = false, ios = false } = {}) => ({ page }) => page.addInitScript(({ berechtigung, ohnePush, ios }) => {
  window.__push = { subscribe: 0, unsubscribe: 0, frage: 0 };
  if (ios) Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  if (ohnePush) { delete window.PushManager; return; }
  class N { static permission = berechtigung; static async requestPermission() { window.__push.frage++; N.permission = berechtigung === 'denied' ? 'denied' : 'granted'; return N.permission; } }
  Object.defineProperty(window, 'Notification', { value: N, configurable: true, writable: true });
  let abo = null;
  const bytes = (n, w) => btoa(String.fromCharCode(...Array.from({ length: n }, (_, i) => (i * 7 + w) % 256))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { configurable: true, get: () => ({
    getSubscription: async () => abo,
    subscribe: async (opt) => {
      window.__push.subscribe++;
      window.__push.opt = { userVisibleOnly: opt.userVisibleOnly, laenge: opt.applicationServerKey.length };
      abo = {
        endpoint: 'https://push.example/endpunkt-1',
        options: { applicationServerKey: opt.applicationServerKey.buffer },
        toJSON: () => ({ endpoint: 'https://push.example/endpunkt-1', keys: { p256dh: bytes(65, 1), auth: bytes(16, 2) } }),
        unsubscribe: async () => { window.__push.unsubscribe++; abo = null; return true; },
      };
      return abo;
    },
  }) });
}, { berechtigung, ohnePush, ios });

const oeffneEinst = async (page) => {
  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  const einst = page.getByRole('dialog', { name: 'Einstellungen' });
  await einst.getByRole('heading', { name: 'Mitteilungen' }).waitFor();
  return einst;
};

let fehler = 0;
try {
  // ---- 1) Gerät einschalten, Schalter, Test, Abmelden
  for (const [name, opt] of [['mobil', {}], ['breit', { breit: true }], ['dunkel', { breit: true, dunkel: true }]]) {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b, { ...opt, vorStart: stub('default') });
    const einst = await oeffneEinst(page);
    await einst.getByText('Dieses Gerät bekommt keine Mitteilungen.').waitFor();
    // Schalter sind da (Migration 0037 vorhanden), Standard: Erwähnungen und Ankündigungen an, Kanäle aus
    await einst.getByRole('switch', { name: /^Erwähnungen/ }).waitFor();
    assert.equal(await einst.getByRole('switch', { name: /^Erwähnungen/ }).isChecked(), true);
    assert.equal(await einst.getByRole('switch', { name: /^Ankündigungen/ }).isChecked(), true);
    await einst.getByRole('switch', { name: /Shop-News/ }).waitFor();
    assert.equal(await einst.getByRole('switch', { name: '#allgemein' }).isChecked(), false);
    assert.equal(await einst.getByRole('switch', { name: '#hausaufgaben' }).count(), 1);
    assert.equal(await einst.getByRole('switch', { name: '#ankündigungen' }).count(), 0, 'Ankündigungskanal hat den eigenen Schalter');
    assert.equal(await einst.getByRole('button', { name: 'Test senden' }).count(), 0, 'Test erst, wenn das Gerät eingeschaltet ist');

    await einst.getByRole('button', { name: 'Mitteilungen einschalten' }).click();
    await einst.getByRole('button', { name: 'Auf diesem Gerät ausschalten' }).waitFor();
    await einst.getByText('Dieses Gerät bekommt Mitteilungen.').waitFor();
    assert.doesNotMatch(await einst.locator('.push').innerText(), /\b(false|null|undefined)\b/, 'kein „false/null“ als Text');
    const s = await page.evaluate(() => window.__push);
    assert.equal(s.frage, 1, 'Berechtigung wurde einmal erfragt');
    assert.deepEqual(s.opt, { userVisibleOnly: true, laenge: 65 }, 'Abo mit dem öffentlichen VAPID-Schlüssel (65 Bytes), nur sichtbare Mitteilungen');
    assert.deepEqual(b.aufrufe.pushFunktion, ['schluessel']);
    assert.equal(b.aufrufe.pushAbonnieren.length, 1);
    const a = b.aufrufe.pushAbonnieren[0];
    assert.equal(a.p_endpoint, 'https://push.example/endpunkt-1');
    assert.ok(a.p_p256dh && a.p_auth, 'Schlüssel des Abos gehen an den Server');
    assert.match(a.p_geraet, /^\S+ · \S+$/, 'grobe Gerätebezeichnung, keine Kennung');
    assert.equal(b.pushAbos.length, 1);
    await einst.getByRole('button', { name: 'Test senden' }).waitFor();

    // Einstellungen speichern: Erwähnungen aus, Kanal an
    await einst.getByRole('switch', { name: /^Erwähnungen/ }).click();
    await page.waitForFunction(() => document.querySelector('.push .schalter:not([disabled])'));
    assert.equal(b.leute.find((p) => p.id === b.ich.id).push_erwaehnungen, false);
    await einst.getByRole('switch', { name: '#allgemein' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('.push .schalter')].every((x) => !x.disabled));
    assert.deepEqual(b.pushKanaele, [{ user_id: b.ich.id, channel_id: 'c-allgemein' }]);
    await foto(page, `push-${name}`);

    // Test senden
    await einst.getByRole('button', { name: 'Test senden' }).click();
    await page.getByText('Test gesendet an 1 Gerät.').waitFor();
    assert.deepEqual(b.aufrufe.pushFunktion, ['schluessel', 'test']);
    b.pushTestFehlt = true;
    await einst.getByRole('button', { name: 'Test senden' }).click();
    await page.getByText(/nicht angekommen/).waitFor();

    // Zustand bleibt beim erneuten Öffnen erhalten
    await page.keyboard.press('Escape');
    await einst.waitFor({ state: 'detached' });
    const wieder = await oeffneEinst(page);
    await wieder.getByRole('button', { name: 'Auf diesem Gerät ausschalten' }).waitFor();
    await wieder.getByRole('switch', { name: '#allgemein' }).waitFor();
    assert.equal(await wieder.getByRole('switch', { name: '#allgemein' }).isChecked(), true);
    assert.equal(await wieder.getByRole('switch', { name: /^Erwähnungen/ }).isChecked(), false);
    await wieder.getByRole('switch', { name: '#allgemein' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('.push .schalter')].every((x) => !x.disabled));
    assert.deepEqual(b.pushKanaele, []);

    // Gerät ausschalten: Abo beim Server gelöscht und im Browser abbestellt
    await wieder.getByRole('button', { name: 'Auf diesem Gerät ausschalten' }).click();
    await wieder.getByRole('button', { name: 'Mitteilungen einschalten' }).waitFor();
    assert.equal(b.pushAbos.length, 0);
    assert.equal((await page.evaluate(() => window.__push)).unsubscribe, 1);

    // Wieder einschalten und abmelden: Gerät wird zuerst abgemeldet (solange die Sitzung noch gilt)
    await wieder.getByRole('button', { name: 'Mitteilungen einschalten' }).click();
    await wieder.getByRole('button', { name: 'Auf diesem Gerät ausschalten' }).waitFor();
    assert.equal(b.pushAbos.length, 1);
    await wieder.getByRole('button', { name: 'Abmelden' }).click();
    await page.getByRole('button', { name: /Mit Schulplaner anmelden/ }).waitFor();
    assert.equal(b.pushAbos.length, 0, 'Beim Abmelden ist das Gerät abgemeldet');
    assert.equal((await page.evaluate(() => window.__push)).unsubscribe, 2);
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok(`Push (${name}): Gerät ein-/ausschalten, Schalter, Kanäle, Test, Abmelden`);
    await ctx.close();
  }

  // ---- 2) Beim Start: schon eingeschaltetes Gerät wird dem Konto zugeordnet (still)
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { vorStart: async (a) => {
      await stub('granted')(a);
      await a.page.addInitScript(() => {
        const bytes = (n, w) => btoa(String.fromCharCode(...Array.from({ length: n }, (_, i) => (i * 5 + w) % 256))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const urspr = Object.getOwnPropertyDescriptor(ServiceWorkerRegistration.prototype, 'pushManager');
        Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { configurable: true, get: () => ({
          getSubscription: async () => ({ endpoint: 'https://push.example/schon-da', toJSON: () => ({ endpoint: 'https://push.example/schon-da', keys: { p256dh: bytes(65, 3), auth: bytes(16, 4) } }), unsubscribe: async () => true }),
          subscribe: urspr.get.call(null).subscribe,
        }) });
      });
    } });
    await page.waitForFunction(() => true);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(b.aufrufe.pushAbonnieren?.length, 1, 'beim Start einmal angemeldet');
    assert.equal(b.aufrufe.pushAbonnieren[0].p_endpoint, 'https://push.example/schon-da');
    assert.equal(b.pushAbos.length, 1);
    ok('Push: bereits eingeschaltetes Gerät wird beim Start still dem Konto zugeordnet');
    await ctx.close();
  }

  // ---- 3) Blockiert, nicht unterstützt, iPhone ohne Home-Bildschirm-App, fehlende Migration
  {
    const { ctx, page } = await oeffnen(daten(), { vorStart: stub('denied') });
    const einst = await oeffneEinst(page);
    await einst.getByText(/für diese Seite blockiert/).waitFor();
    assert.equal(await einst.getByRole('button', { name: 'Mitteilungen einschalten' }).count(), 0);
    ok('Push: blockierte Berechtigung wird erklärt');
    await ctx.close();
  }
  {
    const { ctx, page } = await oeffnen(daten(), { vorStart: stub('default', { ohnePush: true, ios: true }) });
    const einst = await oeffneEinst(page);
    await einst.getByText(/Zum Home-Bildschirm/).waitFor();
    await einst.getByText(/ab iOS 16\.4/).waitFor();
    assert.equal(await einst.getByRole('button', { name: 'Mitteilungen einschalten' }).count(), 0);
    ok('Push: iPhone im Browser bekommt den Hinweis zur Home-Bildschirm-App');
    await ctx.close();
  }
  {
    const { ctx, page } = await oeffnen(daten(), { vorStart: stub('default', { ohnePush: true }) });
    const einst = await oeffneEinst(page);
    await einst.getByText('Dieser Browser kann keine Mitteilungen empfangen.').waitFor();
    ok('Push: Browser ohne Push-Unterstützung');
    await ctx.close();
  }
  {
    const b = daten();
    b.pushDa = false; // Migration 0037 fehlt: nichts anderes darf kaputtgehen
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, vorStart: stub('default') });
    const einst = await oeffneEinst(page);
    await einst.getByText(/erst mit Migration 0037/).waitFor();
    assert.doesNotMatch(await einst.locator('.push').innerText(), /\b(false|null|undefined)\b/, 'kein „false/null“ als Text');
    assert.equal(await einst.getByRole('switch', { name: /^Erwähnungen/ }).isDisabled(), true);
    await einst.getByRole('switch', { name: /Lesebestätigung teilen/ }).waitFor();
    await einst.getByRole('switch', { name: /Shop-News/ }).waitFor();
    await einst.getByRole('button', { name: 'Mitteilungen einschalten' }).click();
    await page.getByText('Push ist noch nicht eingerichtet.').first().waitFor();
    assert.equal(b.pushAbos.length, 0);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Push: ohne Migration 0037 bleibt der Rest der Einstellungen heil');
    await ctx.close();
  }
} catch (e) {
  fehler++;
  console.error('FEHLER', e);
}
await beenden(fehler);
