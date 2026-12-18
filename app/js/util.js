// Kleine Helfer. Stile werden über CSSOM gesetzt (erlaubt trotz strenger CSP), nie als style-Attribut.
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * el('button', { class: 'btn', onclick: fn, style: { '--x': '1' }, 'aria-label': 'x' }, [kinder])
 * null/false-Kinder werden übersprungen. Texte werden nie als HTML gelesen.
 */
export function el(tag, props = {}, kinder = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'style') for (const [s, w] of Object.entries(v)) (s.startsWith('--') ? n.style.setProperty(s, w) : (n.style[s] = w));
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else n.setAttribute(k, String(v));
  }
  append(n, kinder);
  return n;
}

export function append(eltern, kinder) {
  for (const k of [].concat(kinder)) {
    if (k == null || k === false) continue;
    eltern.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return eltern;
}

export function leeren(n) { n.replaceChildren(); return n; }

export function zufallsKennung(bytes = 24) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const reduziert = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Kurze Rückmeldung unten ("Toast"). */
export function toast(text, art = 'info') {
  const host = document.getElementById('toasts') || document.body.appendChild(el('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' }));
  const t = el('div', { class: `toast toast--${art}`, role: art === 'fehler' ? 'alert' : 'status', text });
  host.append(t);
  setTimeout(() => {
    t.classList.add('toast--weg');
    setTimeout(() => t.remove(), reduziert() ? 0 : 250);
  }, art === 'fehler' ? 6000 : 3000);
}

const HAPTIK_AUS = 'kf_haptik';
export const haptikAn = () => { try { return localStorage.getItem(HAPTIK_AUS) !== 'aus'; } catch { return true; } };
export function haptikSetzen(an) { try { if (an) localStorage.removeItem(HAPTIK_AUS); else localStorage.setItem(HAPTIK_AUS, 'aus'); } catch { /* egal */ } }

// iPhone/iPad kennen kein navigator.vibrate. Seit iOS 18 gibt aber ein Schalter (<input type="checkbox" switch>)
// beim Umlegen ein spürbares Klicken – darum ein unsichtbarer Schalter, der bei jeder Aktion kurz umgelegt wird.
let schalter = null;
function unsichtbarerSchalter() {
  if (schalter?.isConnected) return schalter;
  const box = el('input', { type: 'checkbox', switch: true, tabindex: '-1' });
  schalter = el('label', { class: 'haptik-schalter', 'aria-hidden': 'true', 'data-haptik': '' }, [box]);
  // Der Klick gehört niemandem sonst (Menüs schließen, Klick-Schlucker …)
  schalter.addEventListener('click', (e) => e.stopPropagation());
  document.body.append(schalter);
  return schalter;
}

/** Kurzes Feedback bei echten Aktionen: Vibration (Android) bzw. unsichtbarer Schalter (iOS). Abschaltbar im Konto. */
export function haptik(art = 'tipp') {
  if (!haptikAn()) return;
  try {
    if (typeof navigator.vibrate === 'function') { navigator.vibrate(art === 'fehler' ? [30, 40, 30] : art === 'erfolg' ? 18 : 8); return; }
    const s = unsichtbarerSchalter();
    s.click();
    if (art === 'fehler' || art === 'erfolg') setTimeout(() => s.click(), art === 'fehler' ? 90 : 60);
  } catch { /* egal */ }
}

export function initiale(name) {
  return (name || '?').trim().slice(0, 1).toUpperCase() || '?';
}

// Gedeckte, flache Farben (weiße Schrift bleibt gut lesbar) – wie die Standard-Profilbilder in Chat-Apps.
const FARBEN = ['#5865f2', '#2e7d4f', '#c2410c', '#b4326e', '#0e7490', '#7c3aed', '#a16207', '#be3144', '#475569', '#0f766e'];

/** Stabile Farbe pro Person (aus der Kennung), ohne Daten zu speichern. */
export function farbeFuer(id) {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  // Endmischung (Murmur3), damit auch fast gleiche Kennungen verschiedene Farben ergeben
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return FARBEN[(h >>> 0) % FARBEN.length];
}

// Namensfarben ohne Rot und Grün (die gehören Admins und Moderation), bunt für alle anderen.
const NAMEN_FARBEN = ['#5865f2', '#c2410c', '#b4326e', '#0e7490', '#7c3aed', '#a16207', '#2563eb', '#a21caf'];

/** Stabile bunte Namensfarbe pro Person (ohne Rot/Grün). */
export function buntFarbe(id) {
  const k = farbeFuer(id); // gleiche Streuung wie beim Avatar, nur andere Palette
  let h = 0;
  for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return NAMEN_FARBEN[h % NAMEN_FARBEN.length];
}
