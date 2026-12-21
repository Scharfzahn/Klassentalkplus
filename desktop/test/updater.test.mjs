import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { updaterBauen } from '../src/updater.js';

function attrappe() {
  const u = new EventEmitter();
  Object.assign(u, { aufrufe: 0, installiert: null, checkForUpdates() { this.aufrufe++; return Promise.resolve(); }, quitAndInstall(...a) { this.installiert = a; } });
  return u;
}

test('Ablauf: suchen → laden → bereit → installieren (still, danach starten)', async () => {
  const au = attrappe(); const staende = [];
  const up = updaterBauen({ autoUpdater: au, bei: (s) => staende.push(s.art + (s.version ? `:${s.version}` : '')) });
  assert.equal(au.autoDownload, true);
  assert.equal(au.autoInstallOnAppQuit, true);
  await up.pruefen();
  au.emit('checking-for-update'); au.emit('update-available', { version: '1.0.7' }); au.emit('update-downloaded', { version: '1.0.7' });
  assert.deepEqual(staende, ['suche', 'lade:1.0.7', 'bereit:1.0.7']);
  up.installieren();
  assert.deepEqual(au.installiert, [true, true]);
});

test('nicht doppelt suchen, nicht neu suchen wenn ein Update bereitliegt; installieren ohne Update tut nichts', async () => {
  const au = attrappe();
  const up = updaterBauen({ autoUpdater: au, bei: () => {} });
  up.installieren();
  assert.equal(au.installiert, null);
  au.emit('checking-for-update');
  await up.pruefen();
  assert.equal(au.aufrufe, 0, 'läuft schon');
  au.emit('update-downloaded', { version: '2.0.0' });
  await up.pruefen();
  assert.equal(au.aufrufe, 0, 'bereit');
});

test('Fehler: Meldung statt Absturz, ein bereitliegendes Update bleibt bereit', async () => {
  const au = attrappe(); const art = [];
  const up = updaterBauen({ autoUpdater: au, bei: (s) => art.push(s.art) });
  const stumm = console.error; console.error = () => {};
  au.emit('error', new Error('offline'));
  au.emit('update-downloaded', { version: '1.0.9' });
  au.emit('error', new Error('später offline'));
  console.error = stumm;
  assert.deepEqual(art, ['fehler', 'bereit', 'bereit']);
  assert.equal(up.stand.version, '1.0.9');
});
