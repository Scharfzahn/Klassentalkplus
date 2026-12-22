// Komfort für den PC (Maus und Tastatur) und die Desktop-App. Auf dem Handy passiert hier nichts.
//   • Alt+↑ / Alt+↓            vorheriger / nächster Kanal
//   • Alt+Umschalt+↑ / ↓       vorheriger / nächster Kanal mit Ungelesenem
//   • einfach lostippen        landet im Nachrichtenfeld (wie bei Discord), wenn nichts anderes den Fokus hat
//   • Desktop-App: Zahl der ungelesenen Nachrichten als Symbol auf dem Taskleisten-Symbol (window.klassentalkDesktop.setzeUngelesen)
// Rechtsklick auf eine Nachricht (Aktionen) steht in ui-chat.js.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { cfg } from './config.js';
import { el } from './util.js';

const pcModus = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
const feldSichtbar = (f) => !!f && f.offsetParent !== null && !f.disabled;

function kanalSpringen(richtung, nurUngelesen) {
  const links = [...document.querySelectorAll('a.kanal')];
  if (!links.length) return false;
  // Der aktuelle Kanal steht in der Adresse (die Liste wird nach dem Wechsel erst kurz danach neu gezeichnet)
  const jetzt = links.findIndex((a) => a.getAttribute('href') === location.hash);
  for (let i = 1; i <= links.length; i++) {
    const a = links[(((jetzt < 0 ? (richtung > 0 ? -1 : 0) : jetzt) + richtung * i) % links.length + links.length) % links.length];
    if (a === links[jetzt]) break;
    if (nurUngelesen && !a.classList.contains('kanal--neu')) continue;
    a.click();
    a.scrollIntoView({ block: 'nearest' });
    return true;
  }
  return false;
}

function tastenStarten() {
  document.addEventListener('keydown', (e) => {
    if (!pcModus() || e.isComposing || document.querySelector('[role="dialog"]')) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (kanalSpringen(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey)) e.preventDefault();
      return;
    }
    // Lostippen: nur einzelne Zeichen ohne Strg/Alt/Meta, und nur wenn gerade kein Eingabefeld oder Knopf den Fokus hat
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
    const ziel = document.activeElement;
    if (ziel && ziel !== document.body && ziel.matches('input, textarea, select, button, a, [contenteditable], [role="button"], [role="slider"], [tabindex]')) return;
    const feld = document.querySelector('textarea.eingabe__feld');
    if (feldSichtbar(feld)) feld.focus({ preventScroll: true }); // das Zeichen landet danach im Feld
  });
}

// ---- Taskleisten-Symbol der Desktop-App
function zaehlerSymbol(n) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#e5384f';
  x.beginPath(); x.arc(16, 16, 15, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const t = n > 99 ? '99+' : String(n);
  x.font = `700 ${t.length > 2 ? 15 : t.length > 1 ? 19 : 22}px system-ui, sans-serif`;
  x.fillText(t, 16, 17);
  return c.toDataURL('image/png');
}
function zaehlerStarten() {
  const brueke = window.klassentalkDesktop;
  if (typeof brueke?.setzeUngelesen !== 'function') return;
  let zuletzt = '';
  const abgleichen = () => {
    const summe = (m) => [...m.values()].reduce((a, b) => a + b, 0);
    const n = summe(chat.state.ungelesen);
    const erw = summe(chat.state.erwaehnungen);
    const schluessel = `${n}/${erw}`;
    if (schluessel === zuletzt) return;
    zuletzt = schluessel;
    try { brueke.setzeUngelesen(n, erw, n ? zaehlerSymbol(n) : null); } catch (e) { console.error('Desktop-Symbol:', e); }
  };
  chat.beobachten((art) => { if (art === 'ungelesen') abgleichen(); });
  abgleichen();
}

export function pcStarten() {
  desktopBanner();
  tastenStarten();
  zaehlerStarten();
}

// ---- Desktop-App herunterladen (nur am Windows-PC, nicht in der Desktop-App selbst)
export const windowsPc = () => !window.klassentalkDesktop && /Windows/.test(navigator.userAgentData?.platform ?? navigator.userAgent) && matchMedia('(pointer: fine)').matches;
export const desktopLink = `${cfg.quellcodeUrl}/releases/latest/download/KlassenTalkPlus-Setup.exe`;
/** Abschnitt „Desktop-App“ für die Einstellungen (null, wenn nicht am Windows-PC). */
export function desktopAbschnitt() {
  if (!windowsPc()) return null;
  return el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Desktop-App' }),
    el('p', { class: 'hinweis', text: 'Für Windows: zeigt automatisch „Zocken“, wenn du spielst, und läuft im Hintergrund weiter. Keine Admin-Rechte nötig, aktualisiert sich selbst.' }),
    el('a', { class: 'btn btn--voll', href: desktopLink, rel: 'noopener noreferrer', text: 'Für Windows herunterladen' }),
  ]);
}

const BANNER_KEY = 'kf_desktop_banner_zu';
/** Blauer Hinweis ganz oben am Windows-PC: Desktop-App laden. Lässt sich wegklicken (wird dann nicht mehr gezeigt). */
export function desktopBanner() {
  let weg = false;
  try { weg = localStorage.getItem(BANNER_KEY) === '1'; } catch { /* egal */ }
  if (weg || !windowsPc() || document.querySelector('.desktop-banner')) return;
  const zu = () => { banner.remove(); document.documentElement.classList.remove('mit-banner'); try { localStorage.setItem(BANNER_KEY, '1'); } catch { /* egal */ } };
  const banner = el('div', { class: 'desktop-banner', role: 'region', 'aria-label': 'Desktop-App' }, [
    el('span', { class: 'desktop-banner__text', text: 'KlassenTalk+ für Windows: zeigt automatisch „Zocken“, läuft im Hintergrund, ohne Admin-Rechte.' }),
    el('a', { class: 'desktop-banner__knopf', href: desktopLink, rel: 'noopener noreferrer', text: 'Herunterladen' }),
    el('button', { class: 'desktop-banner__zu', type: 'button', 'aria-label': 'Hinweis schließen', text: '×', onclick: zu }),
  ]);
  document.body.prepend(banner);
  document.documentElement.classList.add('mit-banner');
}
