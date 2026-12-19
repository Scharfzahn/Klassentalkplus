// Ende-zu-Ende-Test: „Schulplaner-Erinnerung schicken“ unter der Kanalliste und „Mitteilungen auf diesem Gerät“ in der Einführung.
// PushManager und Notification sind gestubbt, die Edge Function `push` stammt aus fake-supabase.mjs.
// Start: node tests/e2e/schulplaner.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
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

const warte = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); };
const KNOPF = { name: 'Schulplaner-Erinnerung schicken' };

let fehler = 0;
try {
  // ---- 1) Knopf unter der Chatliste: erster Tipp schaltet ein (Frage, Abo) und sendet; zweiter sendet sofort
  for (const [name, opt] of [['mobil', {}], ['breit', { breit: true }]]) {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b, { ...opt, vorStart: stub('default') });
    const knopf = page.getByRole('button', KNOPF);
    await knopf.waitFor();
    const k = await knopf.boundingBox();
    const liste = await page.getByRole('navigation', { name: 'Kanäle' }).boundingBox();
    assert.ok(k.y >= liste.y + liste.height - 1, 'Knopf liegt unter der Kanalliste');
    assert.ok(k.height >= 40, `Knopf gut antippbar (${k.height}px)`);
    await foto(page, `schulplaner-knopf-${name}`);
    await knopf.click();
    await page.getByText(/Erinnerung gesendet/).waitFor();
    assert.deepEqual(await page.evaluate(() => [window.__push.frage, window.__push.subscribe]), [1, 1], 'erster Tipp: gefragt und abonniert');
    assert.deepEqual(b.aufrufe.pushFunktion, ['schluessel', 'schulplaner']);
    assert.equal(b.pushAbos.length, 1);
    await knopf.click();
    await warte(() => b.aufrufe.pushFunktion.length === 3);
    assert.deepEqual(b.aufrufe.pushFunktion, ['schluessel', 'schulplaner', 'schulplaner'], 'zweiter Tipp sendet sofort');
    assert.deepEqual(await page.evaluate(() => [window.__push.frage, window.__push.subscribe]), [1, 1]);
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok(`Schulplaner-Knopf (${name}): unter der Liste, erster Tipp schaltet ein und sendet, danach sofort`);
    await ctx.close();
  }
  // ---- 2) Erlaubnis verweigert, keine Unterstützung, iPhone im Safari, fehlende Migration
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b, { vorStart: stub('denied') });
    await page.getByRole('button', KNOPF).click();
    await page.getByText(/blockiert/).waitFor();
    assert.equal(b.aufrufe.pushFunktion, undefined, 'ohne Erlaubnis kein Serveraufruf');
    ok('Schulplaner-Knopf: Erlaubnis verweigert → Hinweis, nichts gesendet');
    await ctx.close();
  }
  {
    const { ctx, page } = await oeffnen(daten(), { vorStart: stub('default', { ohnePush: true }) });
    await page.getByRole('button', KNOPF).click();
    await page.getByText('Dieses Gerät kann keine Mitteilungen empfangen.').waitFor();
    ok('Schulplaner-Knopf: Gerät ohne Push → kurzer Hinweis');
    await ctx.close();
  }
  {
    const { ctx, page } = await oeffnen(daten(), { vorStart: stub('default', { ohnePush: true, ios: true }) });
    await page.getByRole('button', KNOPF).click();
    await page.getByText(/Home-Bildschirm hinzufügst \(iOS ab 16\.4\)/).waitFor();
    ok('Schulplaner-Knopf: iPhone im Safari → Hinweis „nur als Home-Bildschirm-App, iOS ab 16.4“');
    await ctx.close();
  }
  {
    const b = daten();
    b.pushDa = false;
    const { ctx, page } = await oeffnen(b, { vorStart: stub('default') });
    await page.getByRole('button', KNOPF).click();
    await page.getByText('Push ist noch nicht eingerichtet.').waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Kanäle' }).count(), 1, 'Rest der App unberührt');
    ok('Schulplaner-Knopf: ohne Migration/Edge Function → Hinweis, App heil');
    await ctx.close();
  }
  // ---- 3) Einführung: Schalter „Mitteilungen auf diesem Gerät“
  {
    const b = daten();
    b.ich.einfuehrung = 0;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, vorStart: stub('default') });
    const dlg = page.getByRole('dialog').filter({ hasText: 'Willkommen bei KlassenTalk+' });
    await dlg.waitFor();
    const s = dlg.getByRole('switch', { name: /Mitteilungen auf diesem Gerät/ });
    assert.equal(await s.isChecked(), false);
    await foto(page, 'einfuehrung-mitteilungen');
    await s.click();
    await warte(() => b.pushAbos.length === 1);
    assert.equal(await s.isChecked(), true);
    assert.equal(b.pushAbos.length, 1, 'Gerät angemeldet');
    await s.click();
    await warte(() => b.pushAbos.length === 0);
    assert.equal(await s.isChecked(), false);
    await page.getByRole('button', { name: 'Los geht’s' }).click();
    await warte(() => b.ich.einfuehrung === 1);
    assert.equal(b.ich.einfuehrung, 1);
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Einführung: Schalter „Mitteilungen auf diesem Gerät“ an und aus');
    await ctx.close();
  }
  // ---- 4) Einstellung „Schulplaner-Knopf“ blendet den Knopf aus und wieder ein; die Tour erwähnt ihn
  {
    const b = daten();
    b.ich.einfuehrung = 0;
    const { ctx, page } = await oeffnen(b, { breit: true, vorStart: stub('default') });
    const dlg = page.getByRole('dialog').filter({ hasText: 'Willkommen bei KlassenTalk+' });
    await dlg.getByText(/Der Glocken-Knopf unter der Kanalliste/).waitFor();
    await page.getByRole('button', { name: 'Los geht’s' }).click();
    await dlg.waitFor({ state: 'detached' });
    await page.getByRole('button', KNOPF).waitFor();
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const einst = page.getByRole('dialog', { name: 'Einstellungen' });
    const sw = einst.getByRole('switch', { name: /Schulplaner-Knopf/ });
    assert.equal(await sw.isChecked(), true);
    await sw.click();
    await page.getByRole('button', KNOPF).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => localStorage.getItem('kf_schulplaner_knopf')), 'aus');
    await sw.click();
    await page.getByRole('button', KNOPF).waitFor({ state: 'visible' });
    ok('Schulplaner-Knopf: in der Tour erwähnt, in den Einstellungen aus- und einblendbar');
    await ctx.close();
  }
  console.log('\nALLE SCHULPLANER-TESTS BESTANDEN');
} catch (e) {
  fehler++; console.error('FEHLER:', e);
}
await beenden(fehler);
