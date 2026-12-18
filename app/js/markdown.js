// Kleiner, sicherer Markdown-Teil für Bio und Chat-Nachrichten: Überschriften (# bis ###), fett, kursiv, unterstrichen (__Text__ wie in Discord),
// durchgestrichen, Code, Links, Listen, Zitate.
// Es entsteht nie HTML-Text: erst ein Baum (parse), daraus echte DOM-Knoten (rendern). Rohes HTML bleibt Text,
// Bilder gibt es nicht, Links nur mit http/https.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { el, haptik, toast } from './util.js';

const MAX_TIEFE = 3;

/** Nur http/https erlaubt; liefert die bereinigte Adresse oder null. */
export function sichereAdresse(roh) {
  try {
    const u = new URL(String(roh).trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}

// Inline-Regeln in der Reihenfolge ihrer Stärke; die früheste Fundstelle gewinnt.
const INLINE = [
  { art: 'code', re: /`([^`\n]+)`/ },
  { art: 'link', re: /\[([^\]\n]+)\]\(([^)\s]+)\)/ },
  { art: 'fett', re: /\*\*(?=\S)([^\n]+?)(?<=\S)\*\*/ },
  { art: 'unter', re: /(?<![\w_])__(?=[^\s_])([^\n]+?)(?<=[^\s_])__(?![\w_])/ },
  { art: 'durch', re: /~~(?=\S)([^\n]+?)(?<=\S)~~/ },
  { art: 'kursiv', re: /(?<![\w*])\*(?=[^\s*])([^\n*]+?)(?<=[^\s*])\*(?![\w*])/ },
  { art: 'kursiv', re: /(?<![\w_])_(?=[^\s_])([^\n_]+?)(?<=[^\s_])_(?![\w_])/ },
  { art: 'auto', re: /https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/ },
];

/** Inline-Text → Liste von Knoten: string | { art, kinder?, text?, href? }. */
export function inline(text, tiefe = 0) {
  const aus = [];
  let rest = String(text);
  while (rest) {
    let beste = null;
    for (const r of INLINE) {
      const m = r.re.exec(rest);
      if (m && (!beste || m.index < beste.m.index)) beste = { r, m };
    }
    if (!beste) { aus.push(rest); break; }
    const { r, m } = beste;
    if (m.index > 0) aus.push(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
    if (r.art === 'code') aus.push({ art: 'code', text: m[1] });
    else if (r.art === 'auto') {
      const href = sichereAdresse(m[0]);
      aus.push(href ? { art: 'link', href, kinder: [m[0]] } : m[0]);
    } else if (r.art === 'link') {
      const href = sichereAdresse(m[2]);
      aus.push(href ? { art: 'link', href, kinder: tiefe < MAX_TIEFE ? inline(m[1], tiefe + 1) : [m[1]] } : m[0]);
    } else aus.push({ art: r.art, kinder: tiefe < MAX_TIEFE ? inline(m[1], tiefe + 1) : [m[1]] });
  }
  return aus;
}

/** Text → Blöcke: { art: 'absatz'|'zitat'|'liste'|'code'|'leer' (n freie Zeilen), ... }. */
export function parse(text) {
  const zeilen = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const bloecke = [];
  let i = 0;
  while (i < zeilen.length) {
    const z = zeilen[i];
    if (!z.trim()) { // jede leere Zeile bleibt als freie Zeile sichtbar (nicht am Anfang, höchstens 5 hintereinander)
      const letzter = bloecke.at(-1);
      if (letzter?.art === 'leer') letzter.n = Math.min(5, letzter.n + 1);
      else if (letzter) bloecke.push({ art: 'leer', n: 1 });
      i++;
      continue;
    }
    if (/^```/.test(z)) {
      const code = [];
      i++;
      while (i < zeilen.length && !/^```/.test(zeilen[i])) code.push(zeilen[i++]);
      i++; // schließende Zeile (oder Textende)
      bloecke.push({ art: 'code', text: code.join('\n') });
    } else if (/^#{1,3}\s+\S/.test(z)) {
      const stufe = /^#+/.exec(z)[0].length;
      bloecke.push({ art: 'ueberschrift', stufe, kinder: inline(z.replace(/^#{1,3}\s+/, '').replace(/\s+#+\s*$/, '')) });
      i++;
    } else if (/^>\s?/.test(z)) {
      const q = [];
      while (i < zeilen.length && /^>\s?/.test(zeilen[i])) q.push(zeilen[i++].replace(/^>\s?/, ''));
      bloecke.push({ art: 'zitat', kinder: inline(q.join('\n')) });
    } else if (/^\s{0,3}([-*+]|\d+[.)])\s+\S/.test(z)) {
      const geordnet = /^\s{0,3}\d/.test(z);
      const punkte = [];
      while (i < zeilen.length && /^\s{0,3}([-*+]|\d+[.)])\s+\S/.test(zeilen[i])) {
        punkte.push(inline(zeilen[i++].replace(/^\s{0,3}([-*+]|\d+[.)])\s+/, '')));
      }
      bloecke.push({ art: 'liste', geordnet, punkte });
    } else {
      const a = [];
      while (i < zeilen.length && zeilen[i].trim() && !/^```|^>\s?|^#{1,3}\s+\S|^\s{0,3}([-*+]|\d+[.)])\s+\S/.test(zeilen[i])) a.push(zeilen[i++]);
      bloecke.push({ art: 'absatz', kinder: inline(a.join('\n')) });
    }
  }
  if (bloecke.at(-1)?.art === 'leer') bloecke.pop(); // am Ende nichts freihalten
  return bloecke;
}

/** Text in die Zwischenablage; meldet das Ergebnis kurz (Antippen von Code kopiert ihn). */
async function kopieren(text) {
  try {
    await navigator.clipboard.writeText(text);
    haptik('erfolg');
    toast('Kopiert.', 'ok');
  } catch {
    haptik('fehler');
    toast('Kopieren nicht möglich.', 'fehler');
  }
}

/** Code-Element, das beim Antippen (oder Enter/Leertaste) seinen Text kopiert. */
function codeKnoten(text, tag = 'code') {
  return el(tag, {
    class: 'code-kopieren', role: 'button', tabindex: '0', title: 'Antippen zum Kopieren', 'aria-label': `Code kopieren: ${text.slice(0, 60)}`, text,
    onclick: (e) => { e.stopPropagation(); kopieren(text); },
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); kopieren(text); } },
  });
}

function knoten(k, opt) {
  if (typeof k === 'string') {
    // Zeilenumbruch im Absatz bleibt ein Umbruch; opt.text darf Textstücke weiter aufteilen (z. B. @Erwähnungen)
    return k.split('\n').flatMap((t, n) => { const x = opt.text ? opt.text(t) : [t]; return n ? [el('br'), ...x] : x; });
  }
  const kinder = k.kinder ? k.kinder.flatMap((c) => knoten(c, opt)) : [];
  switch (k.art) {
    case 'code': return codeKnoten(k.text);
    case 'fett': return el('strong', {}, kinder);
    case 'kursiv': return el('em', {}, kinder);
    case 'unter': return el('u', {}, kinder);
    case 'durch': return el('s', {}, kinder);
    case 'link': return el('a', { ...opt.link, href: k.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, kinder);
    default: return kinder;
  }
}

/**
 * Markdown → Container (div.markdown). Optionen: text(string) → Knoten-Liste für Textstücke (Erwähnungen),
 * link = zusätzliche Attribute für Links (z. B. Klasse, onclick).
 */
export function rendern(text, opt = {}) {
  const wurzel = el('div', { class: 'markdown' });
  for (const b of parse(text)) {
    const kinder = () => b.kinder.flatMap((k) => knoten(k, opt));
    if (b.art === 'leer') wurzel.append(el('div', { class: 'markdown__leer', 'aria-hidden': 'true', style: { '--n': String(b.n) } }));
    else if (b.art === 'absatz') wurzel.append(el('p', {}, kinder()));
    else if (b.art === 'ueberschrift') wurzel.append(el('div', { class: `markdown__ueberschrift markdown__ueberschrift--${b.stufe}`, role: 'heading', 'aria-level': String(b.stufe + 2) }, kinder()));
    else if (b.art === 'zitat') wurzel.append(el('blockquote', {}, kinder()));
    else if (b.art === 'code') wurzel.append(el('pre', {}, [codeKnoten(b.text)]));
    else wurzel.append(el(b.geordnet ? 'ol' : 'ul', {}, b.punkte.map((p) => el('li', {}, p.flatMap((k) => knoten(k, opt))))));
  }
  return wurzel;
}
