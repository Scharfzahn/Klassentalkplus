// Profilrahmen und Profildeko (Migration 0048), wie bei Discord:
//   * Rahmen (art = rahmen): Bild-Ebenen rund um die ganze Profilkarte, hinter und vor der Karte, oben/unten/mittig verankert.
//     Maße wie in Discords Vorlage: die Karte ist `innen` Einheiten breit (1200), das Bild steht links/rechts `seite` über,
//     oben `oben`, unten `unten`. Alles in Prozent der Kartenbreite, darum passt der Rahmen an jede Karte.
//   * Profildeko (art = effekt): liegt über der Karte, läuft beim Öffnen EINMAL und verschwindet danach.
// Eingebaute Artikel: pfad „rahmen:katze“ (SVG in img/rahmen/) bzw. „effekt:schnee“ (reines CSS); hochgeladene haben `teile`.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { schildUrl } from './namensschild.js';
import { el, reduziert } from './util.js';

const zahl = (v, min, max, sonst) => { const n = Number(v); return v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : sonst; };

const vier = (name, oben, unten) => ['oben-hinten', 'unten-hinten', 'oben-vorn', 'unten-vorn'].map((d) => {
  const [anker, ebene] = d.split('-');
  return { url: `img/rahmen/${name}-${d}.svg`, anker, ebene, innen: 1200, seite: 56, oben, unten };
});
const RAHMEN = { katze: vier('katze', 260, 120), sterne: vier('sterne', 170, 130), ranken: vier('ranken', 110, 110) };
const EFFEKTE = { schnee: { teilchen: 46, dauer: 5200 }, konfetti: { teilchen: 60, dauer: 4600 }, funken: { teilchen: 44, dauer: 4800 } };
const AUSBLENDEN = 350;

/** Was trägt diese Person? Der Artikel oder null (auch, solange der Shop noch nicht geladen ist). */
export function getragen(p, art) {
  const id = p?.[chat.SHOP_ARTEN[art].feld];
  const a = id && chat.shopArtikel(id);
  return a && a.art === art ? a : null;
}

function rahmenTeile(a) {
  if (a.pfad.startsWith('rahmen:')) return RAHMEN[a.pfad.slice(7)] ?? [];
  return (Array.isArray(a.teile) ? a.teile : []).map((t) => ({ ...t, url: schildUrl(t.pfad) }));
}

/** Rahmen um `huelle` legen (null = abnehmen). Die Karte ist ein Kind der Hülle; die Ebenen sind dekorativ. */
export function rahmenEinsetzen(huelle, a) {
  huelle.querySelectorAll(':scope > .prahmen').forEach((n) => n.remove());
  const teile = a ? rahmenTeile(a) : [];
  huelle.classList.toggle('hat-rahmen', teile.length > 0);
  let platzOben = 0, platzUnten = 0;
  for (const t of teile) {
    const innen = zahl(t.innen, 100, 4000, 1200);
    const p = (v, max) => (zahl(v, 0, max * innen, 0) / innen) * 100; // Anteil der Kartenbreite in Prozent
    const seite = p(t.seite, 0.3), oben = p(t.oben, 0.6), unten = p(t.unten, 0.6);
    platzOben = Math.max(platzOben, oben); platzUnten = Math.max(platzUnten, unten);
    const anker = ['oben', 'unten', 'mitte'].includes(t.anker) ? t.anker : 'mitte';
    huelle.append(el('span', {
      class: `prahmen prahmen--${anker} prahmen--${t.ebene === 'vorn' ? 'vorn' : 'hinten'}`, 'aria-hidden': 'true',
      style: { '--seite': `-${seite}%`, '--oben': `-${oben}%`, '--unten': `-${unten}%` },
    }, [el('img', { src: t.url, alt: '', decoding: 'async', draggable: 'false' })]));
  }
  huelle.style.setProperty('--platz-oben', String(platzOben / 100));
  huelle.style.setProperty('--platz-unten', String(platzUnten / 100));
}

/** Hülle um ein Profilblatt von `id`: schmuecken() legt den Rahmen an und spielt die Profildeko je Öffnen einmal (auch, wenn der
 *  Shop erst später lädt, und noch einmal, wenn man währenddessen eine andere anlegt). */
export function profilHuelle(id) {
  const huelle = el('div', { class: 'profil-huelle' });
  let rahmenId = null, effektId = null;
  const schmuecken = () => {
    const p = chat.person(id);
    const rahmen = getragen(p, 'rahmen'), effekt = getragen(p, 'effekt');
    if ((rahmen?.id ?? null) !== rahmenId) { rahmenId = rahmen?.id ?? null; rahmenEinsetzen(huelle, rahmen); }
    huelle.classList.toggle('hat-effekt', !!effekt);
    if ((effekt?.id ?? null) !== effektId) { effektId = effekt?.id ?? null; effektAbspielen(huelle, effekt); }
  };
  return { huelle, schmuecken };
}

// ---- Profildeko
const effektTeile = (a) => (Array.isArray(a.teile) ? a.teile : []).filter((t) => t.rolle === 'effekt');
const teilMit = (a, ...rollen) => { for (const r of rollen) { const t = (a.teile ?? []).find((x) => x.rolle === r); if (t) return t; } return a.teile?.[0]; };

function stil(t) { // Lage in der Vorlage (450 Einheiten breit) → Prozent der Kartenbreite
  const p = (v, min, max, sonst) => `${(zahl(v, min, max, sonst) / 450) * 100}%`;
  return { left: p(t.links, -4000, 4000, 0), marginTop: p(t.hoch, -4000, 4000, 0), width: p(t.breite, 1, 8000, 450) };
}

/** Standbild einer Profildeko (Shop-Karten): Vorschaubild bzw. ein paar ruhende Teilchen. */
export function effektStandbild(a) {
  if (a.pfad.startsWith('effekt:') && EFFEKTE[a.pfad.slice(7)]) return teilchen(a.pfad.slice(7), true);
  const t = teilMit(a, 'bild', 'ruhig');
  return el('span', { class: 'peffekt', 'aria-hidden': 'true' }, t ? [el('img', { class: 'peffekt__bild', src: schildUrl(t.pfad), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false', style: t.rolle === 'effekt' ? stil(t) : {} })] : []);
}

function teilchen(name, still = false) {
  const { teilchen: n } = EFFEKTE[name];
  const z = (a, b) => a + Math.random() * (b - a);
  return el('span', { class: `peffekt peffekt--${name}${still ? ' peffekt--still' : ''}`, 'aria-hidden': 'true' },
    Array.from({ length: still ? 22 : n }, (_, i) => el('i', { style: {
      '--x': `${z(0, 100).toFixed(1)}%`, '--y': `${z(4, 92).toFixed(1)}%`, '--g': z(0.5, 1.3).toFixed(2), '--weg': `${z(-46, 46).toFixed(0)}px`,
      '--dreh': `${z(-720, 720).toFixed(0)}deg`, '--dauer': `${z(2.1, 3.1).toFixed(2)}s`, '--warten': `${z(0, 1.4).toFixed(2)}s`, '--farbe': `hsl(${(i * 47) % 360} 90% 62%)`,
    } })));
}

const pause = (ms) => new Promise((f) => setTimeout(f, ms));

/**
 * Shop-Übersicht: die Profildeko immer wieder abspielen, solange die Karte zu sehen ist; dazwischen steht das Standbild.
 * Bei „Bewegung reduzieren“ bleibt es beim Standbild.
 */
export function effektSchleife(huelle, a) {
  huelle.append(effektStandbild(a));
  if (reduziert()) return;
  let sichtbar = false, laeuft = false;
  const schleife = async () => {
    if (laeuft) return;
    laeuft = true;
    while (sichtbar && huelle.isConnected) {
      const beginn = Date.now();
      await effektAbspielen(huelle, a);
      huelle.append(effektStandbild(a));
      await pause(Math.max(2000, 4000 - (Date.now() - beginn))); // auch ohne Netz nie eine heiße Schleife
    }
    laeuft = false;
  };
  new IntersectionObserver(([e]) => { sichtbar = e.isIntersecting; if (sichtbar) schleife(); }).observe(huelle);
}

/**
 * Profildeko über `huelle` einmal abspielen; danach verschwindet sie. Ein laufender Durchgang wird ersetzt.
 * Animierte Bilder werden geladen und über eine frische blob-Adresse gezeigt: Nur so beginnt die Animation jedes Mal von vorn
 * (Browser teilen sich sonst den Stand gleicher Adressen). Wird die Karte vorher geschlossen, hört alles von selbst auf.
 */
export async function effektAbspielen(huelle, a) {
  huelle.querySelectorAll(':scope > .peffekt').forEach((n) => n.remove());
  if (!a) return;
  const eingebaut = a.pfad.startsWith('effekt:') ? EFFEKTE[a.pfad.slice(7)] : null;
  if (a.pfad.startsWith('effekt:') && !eingebaut) return;
  const ruhig = reduziert();
  const ebene = eingebaut ? teilchen(a.pfad.slice(7), ruhig) : ruhig ? effektStandbild({ ...a, teile: [teilMit(a, 'ruhig', 'bild')].filter(Boolean) }) : el('span', { class: 'peffekt', 'aria-hidden': 'true' });
  huelle.append(ebene);
  if (eingebaut) await pause(eingebaut.dauer);
  else if (ruhig) await pause(3000);
  else await Promise.all(effektTeile(a).map((t) => teilAbspielen(ebene, t).catch(() => {}))); // Datei fehlt / kein Netz: einfach keine Animation
  if (!ebene.isConnected) return;
  ebene.classList.add('peffekt--weg');
  await pause(AUSBLENDEN);
  ebene.remove();
}

async function teilAbspielen(ebene, t) {
  const r = await fetch(schildUrl(t.pfad));
  if (!r.ok) return;
  const url = URL.createObjectURL(await r.blob());
  try {
    await pause(zahl(t.start, 0, 15000, 0));
    if (!ebene.isConnected) return;
    const bild = el('img', { class: 'peffekt__bild', src: url, alt: '', draggable: 'false', style: stil(t) });
    ebene.append(bild);
    await bild.decode?.().catch(() => {});
    await pause(zahl(t.dauer, 200, 15000, 3000) - AUSBLENDEN); // beim Ausblenden läuft das Ende noch mit, nie der Neustart
  } finally { setTimeout(() => URL.revokeObjectURL(url), AUSBLENDEN + 200); }
}
