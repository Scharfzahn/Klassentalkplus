// Selbst-Update der Desktop-App über GitHub Releases (das Repo ist öffentlich, es braucht weder Token noch eigenen Server).
// Ablauf: nach dem Start und danach alle 4 Stunden nachsehen → neue Version still herunterladen → im Infobereich-Menü erscheint
// „Update installieren“; spätestens beim nächsten Beenden wird sie installiert. Nie mitten im Gespräch neu starten.
// Es wird nur GitHub gefragt (welche Version ist die neueste); es werden keine Daten der Person übertragen.
// Die Oberfläche (die Web-App) aktualisiert sich ohnehin selbst – dieses Update betrifft nur die Hülle (Installer, Erkennung, Infobereich).
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * @param {object} p
 * @param {import('electron-updater').AppUpdater} p.autoUpdater  (für Tests austauschbar)
 * @param {(stand: {art:'aus'|'suche'|'aktuell'|'lade'|'bereit'|'fehler', version?:string})=>void} p.bei  wird bei jeder Änderung gerufen
 */
export function updaterBauen({ autoUpdater, bei, intervallMs = 4 * 3600_000 }) {
  let stand = { art: 'aus' };
  let timer = null;
  const setze = (neu) => { stand = neu; bei(stand); };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // „bereit“ und App beendet → wird installiert
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => setze({ art: 'suche' }));
  autoUpdater.on('update-not-available', () => setze({ art: 'aktuell' }));
  autoUpdater.on('update-available', (i) => setze({ art: 'lade', version: i?.version }));
  autoUpdater.on('update-downloaded', (i) => setze({ art: 'bereit', version: i?.version }));
  autoUpdater.on('error', (e) => { console.error('Update:', e?.message ?? e); setze({ art: stand.art === 'bereit' ? 'bereit' : 'fehler', version: stand.version }); });
  return {
    get stand() { return stand; },
    /** Jetzt nachsehen (nicht doppelt, nicht wenn schon eins bereitliegt). */
    pruefen() {
      if (stand.art === 'suche' || stand.art === 'lade' || stand.art === 'bereit') return Promise.resolve();
      return Promise.resolve(autoUpdater.checkForUpdates()).catch((e) => { console.error('Update-Suche:', e?.message ?? e); setze({ art: 'fehler' }); });
    },
    /** Regelmäßig nachsehen; erster Versuch nach `startMs`, damit der Start nicht gebremst wird. */
    starten(startMs = 20_000) {
      clearInterval(timer);
      setTimeout(() => this.pruefen(), startMs).unref?.();
      timer = setInterval(() => this.pruefen(), intervallMs);
      timer.unref?.();
    },
    stoppen() { clearInterval(timer); timer = null; setze({ art: 'aus' }); },
    /** Heruntergeladenes Update jetzt installieren und neu starten (still, ohne Admin). */
    installieren() { if (stand.art === 'bereit') autoUpdater.quitAndInstall(true, true); },
  };
}
