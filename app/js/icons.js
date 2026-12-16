// Eigene Icons für KlassenTalk+ (statt Emojis oder Unicode-Zeichen).
// Alle Icons sind einfache SVG-Formen auf einem 24×24-Raster, gebaut per DOM (nie als HTML-Text → CSP-sicher).
// Sie erben die Textfarbe (currentColor) und die Schriftgröße (1.25em); Farbe kommt aus dem CSS.
//   - Kontur: runde Enden, 2 px; "duo" = zusätzlich eine weiche Füllung in derselben Farbe, "voll" = ganz gefüllt
// SPDX-License-Identifier: AGPL-3.0-or-later

const NS = 'http://www.w3.org/2000/svg';

// Form: [Tag, Attribute, Füllung?]   Füllung: 'duo' (weich) | 'voll' (deckend, ohne Kontur)
const FORMEN = {
  antworten: [['path', { d: 'M9.5 5 4 10.5 9.5 16' }], ['path', { d: 'M4 10.5h9a7 7 0 0 1 7 7V19' }]],
  suche: [['circle', { cx: 11, cy: 11, r: 6.5 }, 'duo'], ['path', { d: 'm16 16 4.5 4.5' }]],
  pin: [['path', { d: 'M9 4h6l-1 6 3 3v1.5H7V13l3-3z' }, 'duo'], ['path', { d: 'M12 14.5V20' }]],
  weiterleiten: [['path', { d: 'M14.5 5 20 10.5 14.5 16' }], ['path', { d: 'M20 10.5h-9a7 7 0 0 0-7 7V19' }]],
  kopieren: [['rect', { x: 8.5, y: 8.5, width: 12, height: 12, rx: 3 }, 'duo'], ['path', { d: 'M15.5 8.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v5.5a3 3 0 0 0 3 3h1.5' }]],
  bearbeiten: [['path', { d: 'M4 20h4.2L19.3 8.9a2.9 2.9 0 0 0-4.1-4.1L4 16v4z' }, 'duo'], ['path', { d: 'm13.5 6.5 4 4' }]],
  loeschen: [['path', { d: 'M6 7.5 7 19a2 2 0 0 0 2 1.9h6a2 2 0 0 0 2-1.9l1-11.5z' }, 'duo'], ['path', { d: 'M4 7.5h16M9.5 7.5V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2.5M10 11.5v5M14 11.5v5' }]],
  auge: [['path', { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' }, 'duo'], ['circle', { cx: 12, cy: 12, r: 3 }]],
  haken: [['path', { d: 'm5 12.5 4.6 4.6L19 7.5' }]],
  haken2: [['path', { d: 'M1.5 13.2 6.2 18 15 8.5' }], ['path', { d: 'm10.6 16.4 1.6 1.6L22 8.2' }]],
  senden: [['path', { d: 'M3.6 4.2a.9.9 0 0 1 1.2-1.1l16 7.8a1.1 1.1 0 0 1 0 2l-16 7.8a.9.9 0 0 1-1.2-1.1l2.3-6.6a1 1 0 0 1 .8-.7l6.8-1-6.8-1a1 1 0 0 1-.8-.7z' }, 'voll']],
  mikro: [['rect', { x: 8.5, y: 3, width: 7, height: 12.5, rx: 3.5 }, 'duo'], ['path', { d: 'M5 11.5a7 7 0 0 0 14 0M12 18.5V21M8.5 21h7' }]],
  schliessen: [['path', { d: 'm6 6 12 12M18 6 6 18' }]],
  schild: [['path', { d: 'M12 3 4.5 6v5.5c0 4.4 3.1 8.1 7.5 9.5 4.4-1.4 7.5-5.1 7.5-9.5V6z' }, 'duo'], ['path', { d: 'm8.8 12.2 2.3 2.3 4.2-4.6' }]],
  megafon: [['path', { d: 'M3 10.5a2 2 0 0 1 2-2h3l8-4.2a1 1 0 0 1 1.5.9v13.6a1 1 0 0 1-1.5.9L8 15.5H5a2 2 0 0 1-2-2z' }, 'duo'], ['path', { d: 'M8 15.7l1.2 3.7h2.4l-.8-3.2M20.2 9.3a4.2 4.2 0 0 1 0 5.4' }]],
  roboter: [['rect', { x: 4.5, y: 8, width: 15, height: 11.5, rx: 3.5 }, 'duo'], ['path', { d: 'M12 8V5M2.5 12.5v3M21.5 12.5v3' }], ['circle', { cx: 12, cy: 4, r: 1 }, 'voll'], ['circle', { cx: 9.2, cy: 13.4, r: 1.3 }, 'voll'], ['circle', { cx: 14.8, cy: 13.4, r: 1.3 }, 'voll']],
  chat: [['path', { d: 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6.2L7 21.3V18H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z' }, 'duo'], ['path', { d: 'M8 9.5h8M8 13h5' }]],
  rucksack: [['path', { d: 'M7.5 21h9a2.5 2.5 0 0 0 2.5-2.5v-7A6.5 6.5 0 0 0 12.5 5h-1A6.5 6.5 0 0 0 5 11.5v7A2.5 2.5 0 0 0 7.5 21z' }, 'duo'], ['path', { d: 'M9.3 5.2V4.5a2.7 2.7 0 0 1 5.4 0v.7M8.5 15.5h7v3.5h-7zM5 12.5h2M17 12.5h2' }]],
  download: [['path', { d: 'M12 4v11M7.2 10.8 12 15.6l4.8-4.8M5 20h14' }]],
  personen: [['circle', { cx: 9, cy: 8, r: 3.5 }, 'duo'], ['path', { d: 'M2.8 20.2a6.2 6.2 0 0 1 12.4 0' }], ['path', { d: 'M16 4.7a3.5 3.5 0 0 1 0 6.6M18.4 14.4a6.2 6.2 0 0 1 2.8 5.8' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  zurueck: [['path', { d: 'm14.5 5.5-6.5 6.5 6.5 6.5' }]],
  weiter: [['path', { d: 'm9.5 5.5 6.5 6.5-6.5 6.5' }]],
  hoch: [['path', { d: 'm5.5 14.5 6.5-6.5 6.5 6.5' }]],
  runter: [['path', { d: 'm5.5 9.5 6.5 6.5 6.5-6.5' }]],
  pfeilRunter: [['path', { d: 'M12 4.5v14M6 12.8l6 6 6-6' }]],
  play: [['path', { d: 'M8 5.6v12.8a1 1 0 0 0 1.5.9l10.2-6.4a1 1 0 0 0 0-1.8L9.5 4.7A1 1 0 0 0 8 5.6z' }, 'voll']],
  pause: [['rect', { x: 6, y: 5, width: 4, height: 14, rx: 1.4 }, 'voll'], ['rect', { x: 14, y: 5, width: 4, height: 14, rx: 1.4 }, 'voll']],
  aufnahme: [['circle', { cx: 12, cy: 12, r: 6.5 }, 'voll']],
  bildschirm: [['rect', { x: 3, y: 4.5, width: 18, height: 12, rx: 2.5 }, 'duo'], ['path', { d: 'M8.5 20h7M12 16.5V20' }]],
  lautsprecher: [['path', { d: 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4z' }, 'duo'], ['path', { d: 'M15.6 9.2a3.8 3.8 0 0 1 0 5.6M18.2 6.6a7.5 7.5 0 0 1 0 10.8' }]],
  mikroAus: [['rect', { x: 8.5, y: 3, width: 7, height: 12.5, rx: 3.5 }, 'duo'], ['path', { d: 'M5 11.5a7 7 0 0 0 14 0M12 18.5V21M8.5 21h7M4 4l16 16' }]],
  kopfhoerer: [['path', { d: 'M4 15v-3a8 8 0 0 1 16 0v3' }], ['rect', { x: 3, y: 14, width: 4.5, height: 6.5, rx: 2 }, 'duo'], ['rect', { x: 16.5, y: 14, width: 4.5, height: 6.5, rx: 2 }, 'duo']],
  kopfhoererAus: [['path', { d: 'M4 15v-3a8 8 0 0 1 12-6.9M20 12v3' }], ['rect', { x: 3, y: 14, width: 4.5, height: 6.5, rx: 2 }, 'duo'], ['rect', { x: 16.5, y: 14, width: 4.5, height: 6.5, rx: 2 }, 'duo'], ['path', { d: 'M4 4l16 16' }]],
  auflegen: [['path', { d: 'M3 14.2c4.2-3.8 13.8-3.8 18 0l-1.5 2.8a1 1 0 0 1-1.3.5l-2.8-1.2a1 1 0 0 1-.6-1v-1.5a11.5 11.5 0 0 0-5.6 0V15a1 1 0 0 1-.6 1L5.8 17.3a1 1 0 0 1-1.3-.5z' }, 'duo']],
  raute: [['path', { d: 'M5 9h15M4 15h15M10.2 3.5 8.4 20.5M16.2 3.5l-1.8 17' }]],
  einstellungen: [['path', { d: 'M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20' }], ['circle', { cx: 15, cy: 7, r: 2.5 }], ['circle', { cx: 9, cy: 17, r: 2.5 }]],
  kamera: [['path', { d: 'M4 9a2.5 2.5 0 0 1 2.5-2.5H8L9.3 4.5h5.4L16 6.5h1.5A2.5 2.5 0 0 1 20 9v7.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z' }, 'duo'], ['circle', { cx: 12, cy: 12.6, r: 3.3 }]],
  spiel: [['path', { d: 'M7.2 8h9.6a4.6 4.6 0 0 1 4.5 3.7l.7 3.7a2.5 2.5 0 0 1-4.2 2.2L15 15.8H9l-2.8 2.8a2.5 2.5 0 0 1-4.2-2.2l.7-3.7A4.6 4.6 0 0 1 7.2 8z' }, 'duo'], ['path', { d: 'M8.5 10.7v3M7 12.2h3' }], ['circle', { cx: 15.3, cy: 11.4, r: .9 }, 'voll'], ['circle', { cx: 17.6, cy: 13.4, r: .9 }, 'voll']],
  faden: [['path', { d: 'M5 4v9a3 3 0 0 0 3 3h10.5M14.5 12.5 18.5 16l-4 3.5' }]],
  sticker: [['path', { d: 'M20 12.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h5.5z' }, 'duo'], ['path', { d: 'M20 12.5h-4a3 3 0 0 0-3 3V20' }], ['circle', { cx: 9, cy: 9.5, r: .9 }, 'voll'], ['circle', { cx: 14.6, cy: 9.5, r: .9 }, 'voll'], ['path', { d: 'M8.6 13.2a3.6 3.6 0 0 0 3.4 2.2' }]],
  wuerfel: [['rect', { x: 4, y: 4, width: 16, height: 16, rx: 4 }, 'duo'], ['circle', { cx: 8.8, cy: 8.8, r: 1.1 }, 'voll'], ['circle', { cx: 15.2, cy: 8.8, r: 1.1 }, 'voll'], ['circle', { cx: 12, cy: 12, r: 1.1 }, 'voll'], ['circle', { cx: 8.8, cy: 15.2, r: 1.1 }, 'voll'], ['circle', { cx: 15.2, cy: 15.2, r: 1.1 }, 'voll']],
  umfrage: [['rect', { x: 4, y: 11, width: 4, height: 9, rx: 1.2 }, 'duo'], ['rect', { x: 10, y: 4, width: 4, height: 16, rx: 1.2 }, 'duo'], ['rect', { x: 16, y: 8, width: 4, height: 12, rx: 1.2 }, 'duo']],
  glocke: [['path', { d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z' }, 'duo'], ['path', { d: 'M10 20.5a2.2 2.2 0 0 0 4 0' }]],
  befehl: [['path', { d: 'M8.5 5 4 12l4.5 7M15.5 5 20 12l-4.5 7' }]],
  bueroklammer: [['path', { d: 'm20 11.2-8.3 8.3a5.2 5.2 0 0 1-7.4-7.4l8.6-8.6a3.5 3.5 0 0 1 5 5l-8.7 8.6a1.8 1.8 0 0 1-2.5-2.5l7.9-7.9' }]],
  datei: [['path', { d: 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z' }, 'duo'], ['path', { d: 'M14 3v5h5M8.5 13h7M8.5 16.5h5' }]],
  herz: [['path', { d: 'M12 20.2S3.8 15.3 3.8 9.4A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.2 2.7c0 5.9-8.2 10.8-8.2 10.8z' }, 'duo']],
  stern: [['path', { d: 'm12 3.6 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z' }, 'duo']],
  funke: [['path', { d: 'M12 3.2c.4 3.9 1.7 6.3 3.2 7.6 1.5 1.3 3.5 1.8 5.8 2-2.3.2-4.3.7-5.8 2-1.5 1.3-2.8 3.7-3.2 7.6-.4-3.9-1.7-6.3-3.2-7.6-1.5-1.3-3.5-1.8-5.8-2 2.3-.2 4.3-.7 5.8-2 1.5-1.3 2.8-3.7 3.2-7.6z' }, 'duo']],
};

/**
 * Icon als SVG-Element. Größe über die Schrift (`font-size`), Farbe über `color`.
 * @param {string} name   Name aus FORMEN
 * @param {{ klasse?: string }} [opt]
 */
export function icon(name, { klasse = '' } = {}) {
  const formen = FORMEN[name];
  if (!formen) throw new Error(`Unbekanntes Icon: ${name}`);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `ico ico--${name}${klasse ? ` ${klasse}` : ''}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attr, fuellung] of formen) {
    const f = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attr)) f.setAttribute(k, String(v));
    if (fuellung) f.setAttribute('class', `ico__${fuellung}`);
    svg.append(f);
  }
  return svg;
}

/** Symbol eines Kanals: Lautsprecher für Sprachkanäle, Megafon für Ankündigungen, sonst eine Raute (#). */
export const kanalIcon = (k, opt) => icon(k.kind === 'voice' ? 'lautsprecher' : k.is_announcement ? 'megafon' : 'raute', opt);

/** Kanäle sind einheitlich neutral (wie in Discord): die Farbe kommt aus dem Stil, nicht pro Kanal. */
export const kanalTon = () => 'var(--text-2)';
