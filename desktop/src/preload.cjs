// Brücke zwischen KlassenTalk+ (Web-App) und der Desktop-App. Läuft isoliert und im Sandkasten.
// Die Brücke gibt es NUR auf der eigenen Adresse der App (--kt-origin), nie auf fremden Seiten (z. B. beim Schulplaner-Login).
// Die Web-App erwartet genau dies (app/js/aktivitaet.js): window.klassentalkDesktop.beiSpielWechsel(fn) → fn({ name }) bzw. fn(null).
// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--kt-origin='));
const version = (process.argv.find((a) => a.startsWith('--kt-version=')) ?? '').slice(13);

if (arg && location.origin === arg.slice('--kt-origin='.length)) {
  const lauscher = new Set();
  let aktuell = null;
  ipcRenderer.on('kt:spiel', (_e, name) => {
    aktuell = typeof name === 'string' && name ? name : null;
    for (const fn of lauscher) { try { fn(aktuell ? { name: aktuell } : null); } catch (e) { console.error('Spiel-Rückruf:', e); } }
  });
  contextBridge.exposeInMainWorld('klassentalkDesktop', {
    ist: true,
    version,
    plattform: process.platform,
    /** Spiel erkannt / beendet. Meldet das aktuelle Spiel sofort, falls schon eins läuft. Gibt eine Funktion zum Abbestellen zurück. */
    beiSpielWechsel(fn) {
      if (typeof fn !== 'function') return () => {};
      lauscher.add(fn);
      if (aktuell) { try { fn({ name: aktuell }); } catch (e) { console.error('Spiel-Rückruf:', e); } }
      return () => { lauscher.delete(fn); };
    },
    /** Ungelesenes für Taskleiste: Anzahl, Erwähnungen, kleines PNG (data-URL) als Symbol über dem Taskleisten-Symbol (oder null). */
    setzeUngelesen(anzahl, erwaehnungen, symbol) {
      ipcRenderer.send('kt:ungelesen', Number(anzahl) || 0, Number(erwaehnungen) || 0, typeof symbol === 'string' ? symbol : null);
    },
  });
  ipcRenderer.send('kt:bereit');
}
