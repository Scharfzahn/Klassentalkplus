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

/** Kleine Vibration bei echten Aktionen (nur wo unterstützt). */
export function haptik(art = 'tipp') {
  try { navigator.vibrate?.(art === 'fehler' ? [30, 40, 30] : art === 'erfolg' ? 18 : 8); } catch { /* egal */ }
}

export function initiale(name) {
  return (name || '?').trim().slice(0, 1).toUpperCase() || '?';
}

/** Stabile Farbe pro Person (aus der Kennung), ohne Daten zu speichern. */
export function farbeFuer(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 48%)`;
}
