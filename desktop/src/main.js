// KlassenTalk+ Desktop – Hauptprozess.
// Die App ist ein schlankes Fenster um die Web-App (sie lädt sich selbst aktuell, ein Update der Oberfläche braucht keine neue
// Installation). Die Desktop-App ergänzt, was ein Browser nicht kann: laufende Spiele erkennen (Status „Zocken“), Infobereich,
// Autostart, Ungelesen-Symbol in der Taskleiste, Bildschirm teilen. Sie braucht keine Admin-Rechte.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { app, BrowserWindow, Menu, Tray, nativeImage, session, shell, ipcMain, desktopCapturer, net, screen, dialog } from 'electron';
import { join } from 'node:path';
import { oeffnen } from './einstellungen.js';
import { erkenneAlle, wachter, eigenesSpielAusDatei } from './spiele.js';
import { leser } from './prozesse.js';
import { updaterBauen } from './updater.js';

const APP_URL = process.env.KT_URL || 'https://scharfzahn.github.io/Klassentalkplus/';
const APP_ORIGIN = new URL(APP_URL).origin;
// Hierhin darf das Fenster selbst navigieren (der Login läuft über den Schulplaner und kommt zurück); alles andere öffnet der Browser.
const FENSTER_ORIGINS = new Set([APP_ORIGIN, 'https://schulplaner.cyou']);
const ABTASTEN_MS = Number(process.env.KT_ABTASTEN_MS) || 8_000;
const BILDER = join(import.meta.dirname, 'bilder');
const VERSTECKT = process.argv.includes('--versteckt');

app.setAppUserModelId('de.klassentalk.desktop'); // nötig für Mitteilungen, Taskleiste und Autostart unter Windows
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let einst;          // Einstellungen (nach app.whenReady)
let fenster = null;
let tray = null;
let beenden = false;
let spiel = null;   // Name des erkannten Spiels (nur im Speicher)
const waechter = wachter({ verzoegerung: 2 });
const prozesseLesen = leser();
let updater = null; // nur in der installierten App (im Entwicklungsmodus gibt es keine Update-Quelle)

const bild = (name) => nativeImage.createFromPath(join(BILDER, name));
const vertraut = (url) => { try { return new URL(url).origin === APP_ORIGIN; } catch { return false; } };

// ------------------------------------------------------------------ Spiel-Erkennung
let abtastLaeuft = false;
async function abtasten() {
  if (abtastLaeuft || !einst.daten.spielErkennung) return;
  abtastLaeuft = true;
  try {
    const treffer = erkenneAlle(await prozesseLesen(), { eigene: einst.daten.eigeneSpiele, ignoriert: einst.daten.ignorierteProgramme, ignorierteSpiele: einst.daten.ignorierteSpiele });
    const aenderung = waechter.schritt(treffer);
    if (aenderung) spielSetzen(aenderung.name);
  } catch (e) {
    console.error('Spiel-Erkennung:', e.message);
  } finally { abtastLaeuft = false; }
}
function spielSetzen(name) {
  spiel = name;
  fenster?.webContents.send('kt:spiel', name);
  trayAktualisieren();
}
/** Spiel ignorieren (oder wieder erlauben): das nächste laufende Spiel zählt, sonst gar keins. */
function spielIgnorieren(name, ignorieren) {
  const liste = einst.daten.ignorierteSpiele.filter((n) => n.toLowerCase() !== name.toLowerCase());
  einst.setzen({ ignorierteSpiele: ignorieren ? [...liste, name] : liste });
  if (ignorieren && spiel?.toLowerCase() === name.toLowerCase()) { waechter.zuruecksetzen(); spielSetzen(null); }
  trayAktualisieren();
  abtasten();
}
/** Eigenes Spiel: Programm im Dateidialog wählen, der Name kommt aus dem Dateinamen (Feinschliff in der Einstellungsdatei). */
async function eigenesSpielHinzufuegen() {
  const r = await dialog.showOpenDialog(fenster ?? undefined, {
    title: 'Programm des Spiels auswählen', properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'Programme', extensions: ['exe'] }, { name: 'Alle Dateien', extensions: ['*'] }] : [],
  });
  const s = !r.canceled && eigenesSpielAusDatei(r.filePaths[0]);
  if (!s) return;
  einst.setzen({
    eigeneSpiele: { ...einst.daten.eigeneSpiele, [s.programm]: s.name },
    ignorierteSpiele: einst.daten.ignorierteSpiele.filter((n) => n.toLowerCase() !== s.name.toLowerCase()),
  });
  trayAktualisieren();
  abtasten();
}
function eigenesSpielEntfernen(programm) {
  const { [programm]: _weg, ...rest } = einst.daten.eigeneSpiele;
  einst.setzen({ eigeneSpiele: rest });
  trayAktualisieren();
  abtasten();
}
function erkennungUmschalten(an) {
  einst.setzen({ spielErkennung: an });
  if (!an) { waechter.zuruecksetzen(); spielSetzen(null); } else abtasten();
}

// ------------------------------------------------------------------ Fenster
function fensterBauen() {
  const f = einst.daten.fenster;
  const sichtbar = f.x !== undefined && screen.getAllDisplays().some((d) => f.x >= d.bounds.x - 50 && f.x < d.bounds.x + d.bounds.width - 100 && f.y >= d.bounds.y - 50 && f.y < d.bounds.y + d.bounds.height - 100);
  const win = new BrowserWindow({
    width: f.breite, height: f.hoehe, ...(sichtbar ? { x: f.x, y: f.y } : {}),
    minWidth: 480, minHeight: 600,
    show: false, backgroundColor: '#313338', title: 'KlassenTalk+', autoHideMenuBar: true,
    icon: bild('icon-256.png'),
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      backgroundThrottling: false, // Sprachkanal und Lebenszeichen sollen auch im Infobereich weiterlaufen
      additionalArguments: [`--kt-origin=${APP_ORIGIN}`, `--kt-version=${app.getVersion()}`],
    },
  });
  fenster = win;
  if (f.maximiert) win.maximize();
  win.webContents.setUserAgent(`${win.webContents.getUserAgent().replace(/ Electron\/\S+/, '')} KlassenTalkDesktop/${app.getVersion()}`);

  win.once('ready-to-show', () => { if (!VERSTECKT) win.show(); });
  win.webContents.on('did-finish-load', () => win.webContents.setZoomLevel(einst.daten.zoom));

  // Navigation absichern: nur die App und der Schulplaner-Login im Fenster, alles andere im Browser
  win.webContents.on('will-navigate', (e, url) => {
    let u; try { u = new URL(url); } catch { return e.preventDefault(); }
    if (u.protocol === 'file:' || FENSTER_ORIGINS.has(u.origin)) return;
    e.preventDefault();
    extern(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { extern(url); return { action: 'deny' }; });

  // Keine Verbindung: Hinweisseite zeigen und alle 10 Sekunden neu versuchen
  let offlineTimer = null;
  win.webContents.on('did-fail-load', (_e, code, _text, url, hauptFenster) => {
    if (!hauptFenster || code === -3 || !url.startsWith('http')) return; // -3 = abgebrochen (z. B. durch Weiterleitung)
    win.loadFile(join(import.meta.dirname, 'offline.html'));
    clearInterval(offlineTimer);
    offlineTimer = setInterval(() => { if (win.isDestroyed()) return clearInterval(offlineTimer); if (net.isOnline()) { clearInterval(offlineTimer); win.loadURL(APP_URL); } }, 10_000);
  });
  win.webContents.on('did-navigate', () => { if (vertraut(win.webContents.getURL())) clearInterval(offlineTimer); });

  // Fensterlage merken
  let lageTimer = null;
  const lageMerken = () => {
    clearTimeout(lageTimer);
    lageTimer = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
      const maximiert = win.isMaximized();
      const b = maximiert ? einst.daten.fenster : win.getBounds();
      einst.setzen({ fenster: { breite: b.width ?? b.breite, hoehe: b.height ?? b.hoehe, x: b.x, y: b.y, maximiert } });
    }, 500);
  };
  win.on('resize', lageMerken);
  win.on('move', lageMerken);
  win.on('maximize', lageMerken);
  win.on('unmaximize', lageMerken);

  win.on('focus', () => { win.flashFrame(false); });
  win.on('close', (e) => {
    einst.setzen({ zoom: Math.round(win.webContents.getZoomLevel()) });
    if (!beenden && einst.daten.imTrayBleiben && tray) {
      e.preventDefault();
      win.hide();
      if (!einst.daten.trayHinweisGezeigt && process.platform === 'win32') {
        einst.setzen({ trayHinweisGezeigt: true });
        tray.displayBalloon({ iconType: 'info', title: 'KlassenTalk+ läuft weiter', content: 'Die App ist im Infobereich (neben der Uhr). Rechtsklick auf das Symbol → Beenden.' });
      }
    }
  });
  win.on('closed', () => { fenster = null; });

  win.loadURL(APP_URL);
  return win;
}

function extern(url) {
  try { const u = new URL(url); if (['https:', 'http:', 'mailto:'].includes(u.protocol)) shell.openExternal(u.href); } catch { /* ungültig: ignorieren */ }
}
function zeigen() {
  if (!fenster) return fensterBauen();
  if (fenster.isMinimized()) fenster.restore();
  fenster.show();
  fenster.focus();
}

// ------------------------------------------------------------------ Infobereich
function trayAktualisieren() {
  if (!tray) return;
  const d = einst.daten;
  tray.setToolTip(spiel ? `KlassenTalk+ – Spielt ${spiel}` : 'KlassenTalk+');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'KlassenTalk+ öffnen', click: zeigen },
    { type: 'separator' },
    { label: spiel ? `Erkannt: ${spiel}` : (d.spielErkennung ? 'Kein Spiel erkannt' : 'Spiel-Erkennung ist aus'), enabled: false },
    { label: 'Laufende Spiele erkennen (Status „Zocken“)', type: 'checkbox', checked: d.spielErkennung, click: (m) => { erkennungUmschalten(m.checked); trayAktualisieren(); } },
    ...(spiel ? [{ label: `„${spiel.slice(0, 40)}“ nicht mehr anzeigen`, click: () => spielIgnorieren(spiel, true) }] : []),
    ...(d.ignorierteSpiele.length ? [{ label: `Ignorierte Spiele (${d.ignorierteSpiele.length})`, submenu: [{ label: 'Anklicken = wieder anzeigen', enabled: false }, { type: 'separator' }, ...d.ignorierteSpiele.map((n) => ({ label: n.slice(0, 50), click: () => spielIgnorieren(n, false) }))] }] : []),
    { label: 'Eigenes Spiel hinzufügen …', click: eigenesSpielHinzufuegen },
    ...(Object.keys(d.eigeneSpiele).length ? [{ label: `Eigene Spiele (${Object.keys(d.eigeneSpiele).length})`, submenu: [{ label: 'Anklicken = entfernen', enabled: false }, { type: 'separator' }, ...Object.entries(d.eigeneSpiele).map(([prog, n]) => ({ label: `${n.slice(0, 40)} (${prog.slice(0, 30)})`, click: () => eigenesSpielEntfernen(prog) }))] }] : []),
    { label: 'Einstellungsdatei öffnen (Namen ändern) …', click: () => { einst.sofortSpeichern(); shell.openPath(einst.datei); } },
    { type: 'separator' },
    { label: 'Beim Anmelden an Windows starten', type: 'checkbox', checked: d.mitWindowsStarten, click: (m) => autostart(m.checked) },
    { label: 'Beim Schließen im Infobereich bleiben', type: 'checkbox', checked: d.imTrayBleiben, click: (m) => einst.setzen({ imTrayBleiben: m.checked }) },
    { type: 'separator' },
    ...updateMenue(d),
    { type: 'separator' },
    { label: 'Beenden', click: () => { beenden = true; app.quit(); } },
  ]));
}
function updateMenue(d) {
  const version = { label: `KlassenTalk+ Desktop ${app.getVersion()}`, enabled: false };
  if (!updater) return [version];
  const st = updater.stand;
  const punkt = st.art === 'bereit' ? { label: `Update ${st.version ?? ''} installieren (startet neu)`, click: () => { beenden = true; updater.installieren(); } }
    : st.art === 'lade' ? { label: `Update ${st.version ?? ''} wird geladen …`, enabled: false }
    : st.art === 'suche' ? { label: 'Suche nach Updates …', enabled: false }
    : { label: st.art === 'aktuell' ? 'Auf dem neuesten Stand – erneut suchen' : st.art === 'fehler' ? 'Update-Suche fehlgeschlagen – erneut versuchen' : 'Nach Updates suchen', click: () => updater.pruefen() };
  return [
    version, punkt,
    { label: 'Automatisch nach Updates suchen', type: 'checkbox', checked: d.updatesSuchen, click: (m) => { einst.setzen({ updatesSuchen: m.checked }); if (m.checked) updater.starten(5_000); else updater.stoppen(); } },
  ];
}
async function updateStarten() {
  if (!app.isPackaged) return;
  try {
    const { default: pkg } = await import('electron-updater');
    let gemeldet = '';
    updater = updaterBauen({
      autoUpdater: pkg.autoUpdater,
      bei: (st) => {
        trayAktualisieren();
        if (st.art === 'bereit' && st.version !== gemeldet && process.platform === 'win32' && tray) {
          gemeldet = st.version;
          tray.displayBalloon({ iconType: 'info', title: 'Update bereit', content: `KlassenTalk+ Desktop ${st.version} ist geladen. Rechtsklick auf das Symbol → „Update installieren“, oder es wird beim nächsten Beenden installiert.` });
        }
      },
    });
    if (einst.daten.updatesSuchen) updater.starten();
    trayAktualisieren();
  } catch (e) { console.error('Updater:', e.message); }
}
function autostart(an) {
  einst.setzen({ mitWindowsStarten: an });
  // Eintrag im Benutzer-Teil der Registrierung (HKCU\…\Run) – braucht keine Admin-Rechte
  app.setLoginItemSettings({ openAtLogin: an, path: process.execPath, args: an ? ['--versteckt'] : [] });
}
function trayBauen() {
  tray = new Tray(bild(process.platform === 'win32' ? 'tray.ico' : 'tray.png'));
  tray.on('click', zeigen);
  trayAktualisieren();
}

// ------------------------------------------------------------------ Taskleiste: Ungelesen
let letzteErwaehnungen = 0;
ipcMain.on('kt:bereit', (e) => { if (vertraut(e.senderFrame?.url ?? '') && spiel) e.sender.send('kt:spiel', spiel); });
ipcMain.on('kt:ungelesen', (e, anzahl, erwaehnungen, symbol) => {
  if (!vertraut(e.senderFrame?.url ?? '') || !fenster) return;
  const n = Math.max(0, Math.min(9999, Math.trunc(Number(anzahl) || 0)));
  const erw = Math.max(0, Math.min(9999, Math.trunc(Number(erwaehnungen) || 0)));
  let overlay = null;
  if (n && typeof symbol === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]{20,30000}$/.test(symbol)) {
    const b = nativeImage.createFromDataURL(symbol);
    const { width, height } = b.getSize();
    if (width && width <= 64 && height <= 64) overlay = b;
  }
  if (process.platform === 'win32') fenster.setOverlayIcon(overlay, n ? `${n} ungelesen` : '');
  else app.setBadgeCount(n);
  if (erw > letzteErwaehnungen && !fenster.isFocused()) fenster.flashFrame(true); // Taskleiste blinkt bei neuer Erwähnung
  letzteErwaehnungen = erw;
});

// ------------------------------------------------------------------ Berechtigungen, Bildschirm teilen
function sicherheit() {
  const erlaubt = new Set(['media', 'display-capture', 'notifications', 'clipboard-sanitized-write', 'fullscreen', 'audioCapture']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, ok, details) => ok(erlaubt.has(permission) && vertraut(details.requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => erlaubt.has(permission) && vertraut(origin));
  // Bildschirm teilen (Sprachkanal): kleine Auswahl als Menü am Mauszeiger. Ohne diesen Handler scheitert getDisplayMedia in Electron.
  session.defaultSession.setDisplayMediaRequestHandler(async (anfrage, rueck) => {
    if (!vertraut(anfrage.frame?.url ?? '') || !fenster) return rueck({});
    let quellen = [];
    try { quellen = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 192, height: 108 } }); } catch { /* keine Erlaubnis des Systems */ }
    if (!quellen.length) return rueck({});
    let gewaehlt = false;
    const eintrag = (q) => ({
      label: q.name.slice(0, 60) || 'Unbenannt', icon: q.thumbnail.isEmpty() ? undefined : q.thumbnail.resize({ height: 36 }),
      click: () => { gewaehlt = true; rueck({ video: q, ...(anfrage.audioRequested && process.platform === 'win32' ? { audio: 'loopback' } : {}) }); },
    });
    const schirme = quellen.filter((q) => q.id.startsWith('screen:'));
    const fensterListe = quellen.filter((q) => q.id.startsWith('window:')).slice(0, 25);
    Menu.buildFromTemplate([
      { label: 'Was möchtest du teilen?', enabled: false }, { type: 'separator' },
      ...schirme.map(eintrag), ...(fensterListe.length ? [{ type: 'separator' }, ...fensterListe.map(eintrag)] : []),
      { type: 'separator' }, { label: 'Abbrechen' },
    ]).popup({ window: fenster, callback: () => setTimeout(() => { if (!gewaehlt) rueck({}); }, 0) });
  });
}

function menue() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Datei', submenu: [{ label: 'Neu laden', accelerator: 'CmdOrCtrl+R', click: () => fenster?.webContents.reload() }, { type: 'separator' }, { label: 'Beenden', accelerator: 'CmdOrCtrl+Q', click: () => { beenden = true; app.quit(); } }] },
    { label: 'Bearbeiten', submenu: [{ role: 'undo', label: 'Rückgängig' }, { role: 'redo', label: 'Wiederholen' }, { type: 'separator' }, { role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' }] },
    { label: 'Ansicht', submenu: [{ role: 'zoomIn', label: 'Vergrößern' }, { role: 'zoomOut', label: 'Verkleinern' }, { role: 'resetZoom', label: 'Zoom zurücksetzen' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Vollbild' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' }])] },
  ]));
}

// ------------------------------------------------------------------ Start
app.on('second-instance', zeigen);
app.on('before-quit', () => { beenden = true; einst?.sofortSpeichern(); session.defaultSession.flushStorageData(); });
app.on('window-all-closed', () => { /* bleibt im Infobereich; beendet wird über „Beenden“ */ if (!tray || !einst.daten.imTrayBleiben) app.quit(); });
app.on('web-contents-created', (_e, wc) => { wc.on('will-attach-webview', (ev) => ev.preventDefault()); });

app.whenReady().then(() => {
  einst = oeffnen(app.getPath('userData'));
  // Autostart-Eintrag mit dem Schalter abgleichen (z. B. nach Neuinstallation in einen anderen Ordner)
  if (einst.daten.mitWindowsStarten !== app.getLoginItemSettings().openAtLogin) autostart(einst.daten.mitWindowsStarten);
  sicherheit();
  menue();
  trayBauen();
  fensterBauen();
  updateStarten();
  // Angemeldet bleiben: Anmeldung (localStorage) und Cookies regelmäßig auf die Platte schreiben, damit sie auch einen Absturz oder
  // ein hartes Beenden (Task-Manager, Neustart) überstehen
  setInterval(() => { session.defaultSession.flushStorageData(); session.defaultSession.cookies.flushStore().catch(() => {}); }, 60_000).unref();
  app.on('activate', zeigen);
  setInterval(abtasten, ABTASTEN_MS);
  abtasten();
});
