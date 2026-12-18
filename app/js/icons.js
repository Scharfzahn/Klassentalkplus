// Icons für KlassenTalk+ (statt Emojis oder Unicode-Zeichen).
// Die Formen stammen aus den freien Symbolsammlungen Lucide (https://lucide.dev, ISC-Lizenz) und
// Tabler Icons (https://tabler.io/icons, MIT-Lizenz); die Lizenztexte liegen in app/vendor/.
// Alle Icons liegen auf einem 24×24-Raster und werden per DOM gebaut (nie als HTML-Text → CSP-sicher).
// Sie erben die Textfarbe (currentColor) und die Schriftgröße (1.25em); Farbe kommt aus dem CSS.
//   - Kontur: runde Enden, 2 px; "fuell" = zusätzlich ganz gefüllt (Play, Pause, Aufnahme).
// Die Namen sind fest: Abzeichen speichern sie in der Datenbank (badges.icon). Neue Icons: Name ergänzen,
// Pfade aus Lucide/Tabler übernehmen (Kommentar am Zeilenende nennt die Quelle).
// SPDX-License-Identifier: AGPL-3.0-or-later

const NS = 'http://www.w3.org/2000/svg';

// Form: [Tag, Attribute, Füllung?]   Füllung: 'fuell' (deckend, Kontur bleibt)
const FORMEN = {
  antworten: [['path', { d: 'M20 18v-2a4 4 0 0 0-4-4H4' }], ['path', { d: 'm9 17-5-5 5-5' }]], // Lucide reply
  suche: [['path', { d: 'm21 21-4.34-4.34' }], ['circle', { cx: 11, cy: 11, r: 8 }]], // Lucide search
  pin: [['path', { d: 'M9 4v6l-2 4v2h10v-2l-2 -4v-6' }], ['path', { d: 'M12 16l0 5' }], ['path', { d: 'M8 4l8 0' }]], // Tabler pinned
  weiterleiten: [['path', { d: 'm15 17 5-5-5-5' }], ['path', { d: 'M4 18v-2a4 4 0 0 1 4-4h12' }]], // Lucide forward
  kopieren: [['rect', { width: 14, height: 14, x: 8, y: 8, rx: 2, ry: 2 }], ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }]], // Lucide copy
  bearbeiten: [['path', { d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z' }], ['path', { d: 'm15 5 4 4' }]], // Lucide pencil
  loeschen: [['path', { d: 'M10 11v6' }], ['path', { d: 'M14 11v6' }], ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }], ['path', { d: 'M3 6h18' }], ['path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]], // Lucide trash-2
  auge: [['path', { d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0' }], ['circle', { cx: 12, cy: 12, r: 3 }]], // Lucide eye
  haken: [['path', { d: 'M20 6 9 17l-5-5' }]], // Lucide check
  schloss: [['rect', { x: '3', y: '11', width: '18', height: '11', rx: '2', ry: '2' }], ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }]], // Lucide lock
  laden: [['path', { d: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z' }], ['path', { d: 'M3 6h18' }], ['path', { d: 'M16 10a4 4 0 0 1-8 0' }]], // Lucide shopping-bag
  haken2: [['path', { d: 'M18 6 7 17l-5-5' }], ['path', { d: 'm22 10-7.5 7.5L13 16' }]], // Lucide check-check
  senden: [['path', { d: 'M4.698 4.034l16.302 7.966l-16.302 7.966a.503 .503 0 0 1 -.546 -.124a.555 .555 0 0 1 -.12 -.568l2.468 -7.274l-2.468 -7.274a.555 .555 0 0 1 .12 -.568a.503 .503 0 0 1 .546 -.124' }], ['path', { d: 'M6.5 12h14.5' }]], // Tabler send-2
  mikro: [['path', { d: 'M12 19v3' }], ['path', { d: 'M19 10v2a7 7 0 0 1-14 0v-2' }], ['rect', { x: 9, y: 2, width: 6, height: 13, rx: 3 }]], // Lucide mic
  schliessen: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]], // Lucide x
  schild: [['path', { d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' }], ['path', { d: 'm9 12 2 2 4-4' }]], // Lucide shield-check
  megafon: [['path', { d: 'M18 8a3 3 0 0 1 0 6' }], ['path', { d: 'M10 8v11a1 1 0 0 1 -1 1h-1a1 1 0 0 1 -1 -1v-5' }], ['path', { d: 'M12 8l4.524 -3.77a.9 .9 0 0 1 1.476 .692v12.156a.9 .9 0 0 1 -1.476 .692l-4.524 -3.77h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h8' }]], // Tabler speakerphone
  roboter: [['path', { d: 'M12 8V4H8' }], ['rect', { width: 16, height: 12, x: 4, y: 8, rx: 2 }], ['path', { d: 'M2 14h2' }], ['path', { d: 'M20 14h2' }], ['path', { d: 'M15 13v2' }], ['path', { d: 'M9 13v2' }]], // Lucide bot
  chat: [['path', { d: 'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z' }], ['path', { d: 'M7 11h10' }], ['path', { d: 'M7 15h6' }], ['path', { d: 'M7 7h8' }]], // Lucide message-square-text
  rucksack: [['path', { d: 'M5 18v-6a6 6 0 0 1 6 -6h2a6 6 0 0 1 6 6v6a3 3 0 0 1 -3 3h-8a3 3 0 0 1 -3 -3' }], ['path', { d: 'M10 6v-1a2 2 0 1 1 4 0v1' }], ['path', { d: 'M9 21v-4a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v4' }], ['path', { d: 'M11 10h2' }]], // Tabler backpack
  download: [['path', { d: 'M12 15V3' }], ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }], ['path', { d: 'm7 10 5 5 5-5' }]], // Lucide download
  personen: [['path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }], ['path', { d: 'M16 3.128a4 4 0 0 1 0 7.744' }], ['path', { d: 'M22 21v-2a4 4 0 0 0-3-3.87' }], ['circle', { cx: 9, cy: 7, r: 4 }]], // Lucide users
  plus: [['path', { d: 'M5 12h14' }], ['path', { d: 'M12 5v14' }]], // Lucide plus
  zurueck: [['path', { d: 'm15 18-6-6 6-6' }]], // Lucide chevron-left
  weiter: [['path', { d: 'm9 18 6-6-6-6' }]], // Lucide chevron-right
  hoch: [['path', { d: 'm18 15-6-6-6 6' }]], // Lucide chevron-up
  runter: [['path', { d: 'm6 9 6 6 6-6' }]], // Lucide chevron-down
  pfeilRunter: [['path', { d: 'M12 5v14' }], ['path', { d: 'm19 12-7 7-7-7' }]], // Lucide arrow-down
  play: [['path', { d: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z' }, 'fuell']], // Lucide play
  pause: [['rect', { x: 14, y: 3, width: 5, height: 18, rx: 1 }, 'fuell'], ['rect', { x: 5, y: 3, width: 5, height: 18, rx: 1 }, 'fuell']], // Lucide pause
  lautsprecher: [['path', { d: 'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z' }], ['path', { d: 'M16 9a5 5 0 0 1 0 6' }], ['path', { d: 'M19.364 18.364a9 9 0 0 0 0-12.728' }]], // Lucide volume-2
  mikroAus: [['path', { d: 'M12 19v3' }], ['path', { d: 'M15 9.34V5a3 3 0 0 0-5.68-1.33' }], ['path', { d: 'M16.95 16.95A7 7 0 0 1 5 12v-2' }], ['path', { d: 'M18.89 13.23A7 7 0 0 0 19 12v-2' }], ['path', { d: 'm2 2 20 20' }], ['path', { d: 'M9 9v3a3 3 0 0 0 5.12 2.12' }]], // Lucide mic-off
  kopfhoerer: [['path', { d: 'M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3' }]], // Lucide headphones
  kopfhoererAus: [['path', { d: 'M21 14h-1.343' }], ['path', { d: 'M9.128 3.47A9 9 0 0 1 21 12v3.343' }], ['path', { d: 'm2 2 20 20' }], ['path', { d: 'M20.414 20.414A2 2 0 0 1 19 21h-1a2 2 0 0 1-2-2v-3' }], ['path', { d: 'M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 2.636-6.364' }]], // Lucide headphone-off
  auflegen: [['path', { d: 'M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384', transform: 'rotate(135 12 12)' }]], // Lucide phone
  raute: [['line', { x1: 4, x2: 20, y1: 9, y2: 9 }], ['line', { x1: 4, x2: 20, y1: 15, y2: 15 }], ['line', { x1: 10, x2: 8, y1: 3, y2: 21 }], ['line', { x1: 16, x2: 14, y1: 3, y2: 21 }]], // Lucide hash
  einstellungen: [['path', { d: 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915' }], ['circle', { cx: 12, cy: 12, r: 3 }]], // Lucide settings
  kamera: [['path', { d: 'M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z' }], ['circle', { cx: 12, cy: 13, r: 3 }]], // Lucide camera
  spiel: [['line', { x1: 6, x2: 10, y1: 11, y2: 11 }], ['line', { x1: 8, x2: 8, y1: 9, y2: 13 }], ['line', { x1: 15, x2: 15.01, y1: 12, y2: 12 }], ['line', { x1: 18, x2: 18.01, y1: 10, y2: 10 }], ['path', { d: 'M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258q-.01-.075-.017-.151A4 4 0 0 0 17.32 5' }]], // Lucide gamepad-2
  faden: [['path', { d: 'm15 10 5 5-5 5' }], ['path', { d: 'M4 4v7a4 4 0 0 0 4 4h12' }]], // Lucide corner-down-right
  sticker: [['path', { d: 'M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z' }], ['path', { d: 'M15 3v5a1 1 0 0 0 1 1h5' }], ['path', { d: 'M8 13h.01' }], ['path', { d: 'M16 13h.01' }], ['path', { d: 'M10 16s.8 1 2 1c1.3 0 2-1 2-1' }]], // Lucide sticker
  wuerfel: [['path', { d: 'M3 5a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14' }], ['path', { d: 'M8 8.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0' }], ['path', { d: 'M15 8.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0' }], ['path', { d: 'M15 15.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0' }], ['path', { d: 'M8 15.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0' }], ['path', { d: 'M11.5 12a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0' }]], // Tabler dice-5
  umfrage: [['path', { d: 'M5 21v-6' }], ['path', { d: 'M12 21V3' }], ['path', { d: 'M19 21V9' }]], // Lucide chart-no-axes-column
  glocke: [['path', { d: 'M10.268 21a2 2 0 0 0 3.464 0' }], ['path', { d: 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326' }]], // Lucide bell
  befehl: [['path', { d: 'm18 16 4-4-4-4' }], ['path', { d: 'm6 8-4 4 4 4' }], ['path', { d: 'm14.5 4-5 16' }]], // Lucide code-xml
  bueroklammer: [['path', { d: 'm16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551' }]], // Lucide paperclip
  datei: [['path', { d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z' }], ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }], ['path', { d: 'M10 9H8' }], ['path', { d: 'M16 13H8' }], ['path', { d: 'M16 17H8' }]], // Lucide file-text
  herz: [['path', { d: 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5' }]], // Lucide heart
  stern: [['path', { d: 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z' }]], // Lucide star
  funke: [['path', { d: 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z' }], ['path', { d: 'M20 2v4' }], ['path', { d: 'M22 4h-4' }], ['circle', { cx: 4, cy: 20, r: 2 }]], // Lucide sparkles
  bildschirm: [['path', { d: 'M13 3H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-3' }], ['path', { d: 'M8 21h8' }], ['path', { d: 'M12 17v4' }], ['path', { d: 'm17 8 5-5' }], ['path', { d: 'M17 3h5v5' }]], // Lucide screen-share
  aufnahme: [['circle', { cx: 12, cy: 12, r: 6 }, 'fuell']],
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
