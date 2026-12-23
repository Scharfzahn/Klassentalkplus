// Shop (Migration 0030/0031): eigene Vollbild-Seite im Stil des Discord-Shops. Startseite: je Kategorie ein Banner (Pfeil → ganze
// Kategorie) und eine Reihe Karten zum Wischen. Die Vorschau ist eine echte Zeile wie in der Mitgliederliste (Profilbild, Name, Status,
// Schild dahinter). Antippen öffnet die Details mit Kaufen/Tragen. Admins stellen über „+“ ein und nehmen in den Details heraus.
// Die Datenbank prüft alles (shop_kaufen: genug Aura, nicht doppelt; Anlegen/Löschen nur Admins).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { schildAusPfad } from './namensschild.js';
import { tagPille } from './tag.js';
import { aktionsBlatt, bestaetigen, blatt } from './ui.js';
import { paketLesen } from './profildeko-paket.js';
import { effektAbspielen } from './profildeko.js';
import { dekoVorschau, profilVorschau } from './ui-deko.js';
import { nameFarbe } from './ui-profil-ansicht.js';
import { avatarMitStatus, statusUntertitel } from './ui-status.js';
import { el, haptik, leeren, toast } from './util.js';

const ALLE = '__alle';
const MEINE = '__meine';
const katVon = chat.shopKategorieVon;
const artVon = chat.shopArt;
const istSchild = (a) => artVon(a) === 'schild';
const istProfil = (art) => art === 'rahmen' || art === 'effekt'; // Migration 0048: Schmuck der ganzen Profilkarte
// Sortierung (nur auf diesem Gerät): Empfohlen = Reihenfolge der Admins
const SORTEN = [['empfohlen', 'Empfohlen'], ['preis-auf', 'Preis: niedrig zuerst'], ['preis-ab', 'Preis: hoch zuerst'], ['neu', 'Neueste zuerst']];
let sorte = 'empfohlen';
function sortiert(liste) {
  const l = [...liste];
  if (sorte === 'preis-auf') l.sort((x, y) => x.preis - y.preis);
  else if (sorte === 'preis-ab') l.sort((x, y) => y.preis - x.preis);
  else if (sorte === 'neu') l.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  return l;
}
let offen = null;

/** Eine Zeile wie in der Mitgliederliste, mit dem Schild dahinter (dekorativ). */
/** Vorschau eines Bundles: das erste Schild als Zeile, darunter bis zu drei Dekos nebeneinander, dazu „+n“ für den Rest. Dekorativ. */
export function buendelVorschau(artikel, gross = false) {
  const schilder = artikel.filter(istSchild);
  const dekos = artikel.filter((a) => !istSchild(a)); // Avatar-Dekos, Rahmen, Profildekos
  const gezeigt = (schilder.length ? 1 : 0) + Math.min(dekos.length, 3);
  return el('span', { class: `buendel-vorschau${gross ? ' buendel-vorschau--gross' : ''}`, 'aria-hidden': 'true' }, [
    schilder[0] ? el('span', { class: 'buendel-vorschau__schild' }, [mitgliedVorschau(schilder[0].pfad)]) : null,
    dekos.length ? el('span', { class: 'buendel-vorschau__dekos' }, dekos.slice(0, 3).map((d) => el('span', { class: 'buendel-vorschau__deko' }, [vorschau(d)]))) : null,
    artikel.length > gezeigt ? el('span', { class: 'buendel-vorschau__mehr', text: `+${artikel.length - gezeigt}` }) : null,
  ].filter(Boolean));
}
export function mitgliedVorschau(pfad) {
  const ich = chat.ich();
  const f = nameFarbe(ich?.id);
  const sub = ich ? statusUntertitel(ich.id) : { knoten: [] };
  return el('div', { class: 'shop-zeile', 'aria-hidden': 'true' }, [
    el('div', { class: 'mitglied__knopf mitglied__knopf--schild', 'data-schild': 'shop' }, [
      schildAusPfad(pfad, 'shop'),
      ich ? avatarMitStatus(ich.id, ich.display_name, '') : null,
      el('span', { class: 'mitglied__text' }, [
        el('span', { class: 'name-zeile' }, [
          el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: ich?.display_name ?? 'Du' }),
          ich ? tagPille(ich, { klein: true }) : null,
        ].filter(Boolean)),
        el('small', {}, sub.knoten),
      ]),
    ].filter(Boolean)),
  ]);
}

/** Vorschau eines Artikels: Schild = Zeile der Mitgliederliste, Deko = mein Profilbild, Rahmen/Profildeko = kleine Profilkarte. */
const vorschau = (a, gross = false) => (istSchild(a) ? mitgliedVorschau(a.pfad) : istProfil(artVon(a)) ? profilVorschau(a, { gross, laufend: !gross }) : dekoVorschau(a.pfad, { gross }));

export function shopOeffnen() {
  if (offen) return;
  const vorher = document.activeElement;
  let ansicht = ALLE;
  let beschaeftigt = false;

  const auraChip = el('span', { class: 'shop2__aura', 'aria-live': 'polite' });
  const reiter = el('nav', { class: 'shop2__reiter', role: 'tablist', 'aria-label': 'Kategorien' });
  const sortWahl = el('select', { class: 'shop2__sortierung', 'aria-label': 'Sortieren' }, SORTEN.map(([w, t]) => el('option', { value: w, text: t })));
  sortWahl.value = sorte;
  sortWahl.addEventListener('change', () => { haptik('tipp'); sorte = sortWahl.value; zeichne(); });
  const inhalt = el('main', { class: 'shop2__inhalt' });
  // Admins: „so sehen andere den Shop“ (blendet alle Admin-Knöpfe und ausgeblendete Artikel/Bundles aus; nur Anzeige)
  const mitgliedKnopf = chat.echtAdmin() ? el('button', {
    class: 'knopf-rund', type: 'button', 'aria-label': 'Als Mitglied ansehen', title: 'Shop so ansehen, wie ihn Mitglieder sehen',
    onclick: () => { haptik('tipp'); chat.setzeAnsichtAls(chat.ansichtAls.rolle ? null : 'member'); toast(chat.ansichtAls.rolle ? 'Du siehst jetzt die ganze App wie ein Mitglied.' : 'Admin-Ansicht.', 'ok'); },
  }, [icon('auge')]) : null;
  const plusKnopf = chat.echtAdmin() ? el('button', { class: 'knopf-rund', type: 'button', 'aria-label': 'Hinzufügen', title: 'Neuer Artikel oder neues Bundle', onclick: () => aktionsBlatt('Hinzufügen', [
    { text: 'Neuer Artikel', symbol: icon('plus'), tu: neuesSchild },
    { text: 'Neues Bundle', symbol: icon('laden'), tu: () => buendelBearbeiten(null) },
  ]) }, [icon('plus')]) : null;
  const mitgliedHinweis = el('p', { class: 'shop2__als-mitglied', role: 'status', text: 'Ansicht als Mitglied (gilt für die ganze App): So sehen es alle anderen. Mit dem Auge oben kommst du zurück.' });
  mitgliedHinweis.hidden = true;

  const tu = async (fn, ok) => {
    if (beschaeftigt) return false;
    beschaeftigt = true;
    let geklappt = true;
    try { await fn(); haptik('erfolg'); if (ok) toast(ok, 'ok'); } catch (e) { geklappt = false; haptik('fehler'); toast(e.message, 'fehler'); }
    beschaeftigt = false;
    zeichne();
    return geklappt;
  };
  const zustand = (a) => (chat.ich()?.[chat.SHOP_ARTEN[artVon(a)].feld] === a.id ? 'an' : chat.shop.gekauft.has(a.id) ? 'gekauft' : 'neu');

  // Admins: von Hand aus-/einblenden und „sichtbar bis“ (Migration 0034). Die Datenbank sperrt das Kaufen selbst.
  const datumText = (iso) => new Date(iso).toLocaleDateString('de-DE');
  function ausblenden(a, schliessen) {
    const aus = a.aktiv === false, abgelaufen = !!a.sichtbar_bis && new Date(a.sichtbar_bis) <= new Date();
    const bis = el('input', { class: 'feld', type: 'date', 'aria-label': 'Sichtbar bis (Datum; leer = unbegrenzt)', value: a.sichtbar_bis ? new Date(a.sichtbar_bis).toLocaleDateString('sv') : '' });
    const hinweis = aus ? 'Ausgeblendet: nur Admins sehen dieses Schild.'
      : abgelaufen ? `Seit ${datumText(a.sichtbar_bis)} ausgeblendet: nur Admins sehen dieses Schild.`
        : a.sichtbar_bis ? `Sichtbar bis einschließlich ${datumText(a.sichtbar_bis)}.` : 'Für alle sichtbar.';
    return el('div', { class: 'shop2__zeit' }, [
      el('p', { class: 'shop2__zeit-text', text: hinweis }),
      el('button', { class: 'btn btn--voll', type: 'button', onclick: async () => { if (await tu(() => chat.shopArtikelAusblenden(a.id, !(aus || abgelaufen)), aus || abgelaufen ? 'Eingeblendet.' : 'Ausgeblendet.')) schliessen(); } },
        [aus || abgelaufen ? 'Wieder einblenden' : 'Ausblenden']),
      el('div', { class: 'shop2__zeit-zeile' }, [
        bis,
        el('button', { class: 'btn', type: 'button', onclick: async () => {
          const iso = bis.value ? new Date(`${bis.value}T23:59:59`).toISOString() : null; // bis zum Ende dieses Tages
          if (await tu(() => chat.shopArtikelSichtbarBis(a.id, iso), iso ? 'Datum gespeichert.' : 'Unbegrenzt sichtbar.')) schliessen();
        } }, ['Datum speichern']),
      ]),
    ]);
  }

  // ---- Details (Blatt): große Vorschau, Kaufen / Tragen / Ablegen, Admin: herausnehmen
  function details(a0, geschwister = [a0]) {
    haptik('tipp');
    let zu = null;
    const huelle = el('div', { class: 'shop2__detail' }); // Inhalt wird beim Wechsel der Variante neu gebaut
    const fuell = (a) => { leeren(huelle); huelle.append(...inhalt(a)); };
    const varianten = (a) => (geschwister.length < 2 ? null : el('div', { class: 'shop2__varianten', role: 'radiogroup', 'aria-label': 'Variante' },
      geschwister.map((v) => el('button', {
        class: 'shop2-variante', type: 'button', role: 'radio', 'aria-checked': String(v.id === a.id),
        onclick: () => { if (v.id === a.id) return; haptik('tipp'); fuell(v); },
      }, [
        v.variante_farbe ? el('span', { class: 'shop2-variante__punkt', style: { background: v.variante_farbe }, 'aria-hidden': 'true' }) : null,
        v.variante || v.name,
        chat.shop.gekauft.has(v.id) ? el('span', { class: 'nur-vorlesen', text: ', gekauft' }) : null,
      ].filter(Boolean)))));
    function inhalt(a) {
    const aura = chat.auraVon(chat.state.meId);
    const { wort } = chat.SHOP_ARTEN[artVon(a)];
    const tragen = (id) => chat.shopTragen(artVon(a), id);
    const bild = vorschau(a, true);
    const z = zustand(a);
    const knopf = z === 'an'
      ? el('button', { class: 'btn btn--voll', type: 'button', onclick: async () => { if (await tu(() => tragen(null), `${wort} abgelegt.`)) zu?.(); } }, ['Ablegen'])
      : z === 'gekauft'
        ? el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => { if (await tu(() => tragen(a.id), `${wort} angelegt.`)) zu?.(); } }, ['Tragen'])
        : el('button', {
          class: 'btn btn--primaer btn--voll', type: 'button',
          onclick: () => {
            if (aura < a.preis) { haptik('fehler'); toast(`Dafür brauchst du ${a.preis} Aura (du hast ${aura}).`, 'fehler'); return; }
            zu?.();
            bestaetigen(`„${a.name}“ kaufen?`, `Kostet ${a.preis} Aura. Danach hast du noch ${aura - a.preis}.`, 'Kaufen',
              () => tu(async () => { await chat.shopKaufen(a.id); await tragen(a.id); }, 'Gekauft und angelegt!'), false);
          },
        }, [`Für ${a.preis} Aura kaufen`]);
    return [
      el('div', { class: `shop2__detail-vorschau${istProfil(artVon(a)) ? ' shop2__detail-vorschau--profil' : ''}` }, [bild]),
      artVon(a) === 'effekt' ? el('button', { class: 'btn btn--voll', type: 'button', onclick: () => { haptik('tipp'); effektAbspielen(bild, a); } }, ['Nochmal abspielen']) : null,
      varianten(a),
      el('h2', { text: geschwister.length > 1 && a.gruppe ? a.gruppe : a.name }),
      el('p', { text: a.beschreibung || katVon(a) }),
      el('p', { class: 'shop2__preis' }, z === 'neu' ? [icon('funke'), `${a.preis} Aura`] : [icon('haken'), z === 'an' ? 'Trägst du gerade' : 'Gekauft']),
      knopf,
      chat.shopAdmin() ? el('button', { class: 'btn btn--voll', type: 'button', onclick: () => { zu?.(); schildBearbeiten(a); } }, [icon('bearbeiten'), 'Bearbeiten (Preis, Name …)']) : null,
      chat.shopAdmin() ? ausblenden(a, () => zu?.()) : null,
      chat.shopAdmin() ? el('div', { class: 'shop2__reihenfolge', role: 'group', 'aria-label': 'Reihenfolge in der Kategorie' }, [
        el('button', { class: 'btn', type: 'button', onclick: () => tu(() => chat.shopArtikelVerschieben(a.id, -1)) }, [icon('zurueck'), 'Nach vorne']),
        el('button', { class: 'btn', type: 'button', onclick: () => tu(() => chat.shopArtikelVerschieben(a.id, 1)) }, ['Nach hinten', icon('weiter')]),
      ]) : null,
      chat.shopAdmin() ? el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', onclick: () => {
        zu?.();
        bestaetigen('Aus dem Shop nehmen?', 'Wer es gekauft hat, verliert es. Aura gibt es nicht zurück.', 'Entfernen', () => tu(() => chat.shopArtikelLoeschen(a.id), 'Entfernt.'));
      } }, [icon('loeschen'), 'Aus dem Shop nehmen']) : null,
    ].filter(Boolean);
    }
    zu = blatt([huelle], { klasse: 'blatt--shop-detail' });
    fuell(a0);
  }

  // Eine Karte = ein Artikel oder eine Gruppe von Varianten (Migration 0041): dann Farbpunkte, Vorschau der getragenen/gekauften/ersten
  const karte = (k) => {
    const a = chat.shopHauptArtikel(k);
    const gruppe = k.artikel.length > 1;
    const z = zustand(a);
    const aus = k.artikel.every((x) => !chat.shopSichtbar(x));
    const ab = gruppe && new Set(k.artikel.map((x) => x.preis)).size > 1 ? Math.min(...k.artikel.map((x) => x.preis)) : null;
    const titel = gruppe && k.gruppe ? k.gruppe : a.name;
    return el('button', {
      class: `shop2-karte${z === 'an' ? ' shop2-karte--an' : ''}${aus ? ' shop2-karte--aus' : ''}`, type: 'button', role: 'listitem',
      'aria-label': `${titel}${gruppe ? `, ${k.artikel.length} Varianten` : ''}, ${z === 'an' ? 'trägst du' : z === 'gekauft' ? 'gekauft' : `${ab !== null ? 'ab ' : ''}${ab ?? a.preis} Aura`}${aus ? ', ausgeblendet' : ''}`,
      onclick: () => details(a, k.artikel),
    }, [
      el('span', { class: `shop2-karte__bild${istSchild(a) ? '' : ' shop2-karte__bild--deko'}` }, [vorschau(a)]),
      el('span', { class: 'shop2-karte__name', text: titel }),
      gruppe ? el('span', { class: 'shop2-karte__punkte', 'aria-hidden': 'true' }, [
        ...k.artikel.slice(0, 6).map((x) => el('span', { class: `shop2-variante__punkt${x.id === a.id ? ' shop2-variante__punkt--da' : ''}`, style: { background: x.variante_farbe || 'var(--text-2)' }, title: x.variante || x.name })),
        k.artikel.length > 6 ? el('span', { class: 'shop2-karte__mehr', text: `+${k.artikel.length - 6}` }) : null,
      ].filter(Boolean)) : null,
      el('span', { class: 'shop2-karte__preis' }, [
        ...(z === 'neu' ? [icon('funke'), `${ab !== null ? 'ab ' : ''}${ab ?? a.preis}`] : [el('span', { class: 'shop2-karte__marke', text: z === 'an' ? 'Trägst du' : 'Gekauft' })]),
        ...(aus ? [el('span', { class: 'shop2-karte__marke shop2-karte__marke--aus', text: 'Ausgeblendet' })] : []),
      ]),
    ].filter(Boolean));
  };
  const einzeln = (liste) => liste.map((a) => ({ gruppe: null, artikel: [a] }));

  // Banner einer Kategorie: Hintergrund = Schild des neuesten Artikels, darüber der Name groß; Pfeil öffnet die Kategorie
  // Banner einer Kategorie: eingestelltes Bild/Video (0032), sonst das erste Schild; dazu Name, Untertitel, Pfeil
  const banner = (kat, erster, anzahl) => {
    const e = chat.shop.kategorien.get(kat);
    const knopf = el('button', {
      class: `shop2-banner${e?.banner_pfad ? ' shop2-banner--eigen' : ''}`, type: 'button', 'aria-label': `${kat}, alle ${anzahl} anzeigen`,
      onclick: () => { haptik('tipp'); ansicht = kat; zeichne(); inhalt.scrollTop = 0; },
    }, [
      e?.banner_pfad || (erster && istSchild(erster)) ? schildAusPfad(e?.banner_pfad || erster.pfad, 'banner')
        : el('span', { class: 'shop2-banner__deko', 'aria-hidden': 'true' }, [erster ? vorschau(erster) : null].filter(Boolean)), // Deko-Kategorie ohne Banner: Farbverlauf mit der ersten Deko
      el('span', { class: 'shop2-banner__text' }, [
        el('span', { class: 'shop2-banner__name', text: kat }),
        e?.untertitel ? el('span', { class: 'shop2-banner__unter', text: e.untertitel }) : null,
      ].filter(Boolean)),
      el('span', { class: 'shop2-banner__pfeil', 'aria-hidden': 'true' }, [icon('weiter')]),
    ]);
    return el('div', { class: 'shop2-banner-huelle' }, [
      knopf,
      chat.shopAdmin() ? el('button', { class: 'shop2-banner__bearbeiten', type: 'button', 'aria-label': `Kategorie ${kat} bearbeiten`, title: 'Banner und Reihenfolge', onclick: () => kategorieBearbeiten(kat) }, [icon('bearbeiten')]) : null,
    ].filter(Boolean));
  };

  // Admins: Banner, Untertitel und Reihenfolge einer Kategorie
  function kategorieBearbeiten(kat) {
    haptik('tipp');
    const e = chat.shop.kategorien.get(kat);
    const untertitel = el('input', { class: 'feld', type: 'text', maxlength: '80', placeholder: 'Untertitel (optional)', 'aria-label': 'Untertitel', value: e?.untertitel ?? '' });
    const datei = el('input', { class: 'feld', type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,video/webm', 'aria-label': 'Neues Banner (Bild, GIF oder WebM)' });
    const weg = el('input', { type: 'checkbox', id: 'shop-banner-weg' });
    let zu = null;
    const speichern = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => {
      speichern.disabled = true;
      const ok = await tu(() => chat.shopKategorieSpeichern(kat, { untertitel: untertitel.value, datei: datei.files?.[0], entfernen: weg.checked }), 'Gespeichert.');
      speichern.disabled = false;
      if (ok) zu?.();
    } }, ['Speichern']);
    zu = blatt([
      el('h2', { text: `Kategorie „${kat}“` }),
      e?.banner_pfad ? el('div', { class: 'shop2__banner-vorschau' }, [schildAusPfad(e.banner_pfad, 'banner')]) : null,
      el('p', { class: 'verw-hilfe', text: 'Banner: breites Bild oder Video (z. B. 1200 × 300), PNG, JPEG, WebP, GIF oder WebM, höchstens 3 MB. Ohne Banner wird das erste Schild gezeigt.' }),
      datei,
      e?.banner_pfad ? el('label', { class: 'shop2__haken', for: 'shop-banner-weg' }, [weg, 'Banner entfernen']) : null,
      untertitel,
      el('div', { class: 'shop2__reihenfolge', role: 'group', 'aria-label': 'Reihenfolge der Kategorie' }, [
        el('button', { class: 'btn', type: 'button', onclick: () => tu(() => chat.shopKategorieVerschieben(kat, -1), 'Nach oben verschoben.') }, [icon('hoch'), 'Nach oben']),
        el('button', { class: 'btn', type: 'button', onclick: () => tu(() => chat.shopKategorieVerschieben(kat, 1), 'Nach unten verschoben.') }, [icon('runter'), 'Nach unten']),
      ]),
      speichern,
    ].filter(Boolean));
  }

  // ---- Bundles (Migration 0042): mehrere Artikel zu einem günstigeren Gesamtpreis
  const artName = (a) => (a.gruppe && a.variante ? `${a.gruppe} (${a.variante})` : a.name);
  const buendelKarte = (b) => {
    const r = chat.shopBuendelRechnung(b);
    const aus = !chat.shopBuendelSichtbar(b);
    const prozent = r.summe > 0 && b.preis < r.summe ? Math.round((1 - b.preis / r.summe) * 100) : 0;
    return el('button', {
      class: `shop2-karte shop2-karte--buendel${r.komplett ? ' shop2-karte--an' : ''}${aus ? ' shop2-karte--aus' : ''}`, type: 'button', role: 'listitem',
      'aria-label': `Bundle ${b.name}, ${r.artikel.length} Artikel, ${r.komplett ? 'alles gekauft' : `${r.zahlen} Aura`}${aus ? ', ausgeblendet' : ''}`,
      onclick: () => buendelDetails(b),
    }, [
      el('span', { class: 'shop2-karte__bild shop2-karte__bild--buendel' }, [
        buendelVorschau(r.artikel),
        el('span', { class: 'shop2-karte__stapel', 'aria-hidden': 'true', text: `${r.artikel.length} in 1${prozent ? ` · −${prozent} %` : ''}` }),
      ]),
      el('span', { class: 'shop2-karte__name', text: b.name }),
      el('span', { class: 'shop2-karte__preis' }, [
        ...(r.komplett ? [el('span', { class: 'shop2-karte__marke', text: 'Alles gekauft' })]
          : [icon('funke'), String(r.zahlen), ...(r.spart > 0 ? [el('s', { class: 'shop2-karte__alt', text: String(r.fehlt) })] : [])]),
        ...(aus ? [el('span', { class: 'shop2-karte__marke shop2-karte__marke--aus', text: 'Ausgeblendet' })] : []),
      ]),
    ]);
  };

  function buendelDetails(b) {
    haptik('tipp');
    let zu = null;
    const wahl = new Map(); // Variantengruppe → gewählter Artikel (Migration 0044); ohne Eintrag: schon gekaufte, sonst erste
    const huelle = el('div', { class: 'shop2__detail' }); // wird bei jeder Auswahl neu gebaut (Vorschau, Liste, Preis)
    const fuell = () => { leeren(huelle); huelle.append(...inhalt()); };
    const aus = b.aktiv === false || (!!b.sichtbar_bis && new Date(b.sichtbar_bis) <= new Date());
    function inhalt() {
      const r = chat.shopBuendelRechnung(b, wahl);
      const aura = chat.auraVon(chat.state.meId);
      const preisZeile = r.komplett ? [icon('haken'), 'Alles gekauft']
        : [icon('funke'), `${r.zahlen} Aura`, ...(r.spart > 0 ? [el('s', { class: 'shop2-karte__alt', text: `${r.fehlt}` }), el('span', { class: 'shop2__spart', text: `Du sparst ${r.spart}` })] : [])];
      const gewaehlt = r.slots.map((sl) => sl.gewaehlt);
      const knopf = r.komplett ? null : el('button', {
        class: 'btn btn--primaer btn--voll', type: 'button',
        onclick: () => {
          if (aura < r.zahlen) { haptik('fehler'); toast(`Dafür brauchst du ${r.zahlen} Aura (du hast ${aura}).`, 'fehler'); return; }
          zu?.();
          bestaetigen(`Bundle „${b.name}“ kaufen?`, `Kostet ${r.zahlen} Aura${r.besitzt ? ` (du hast schon ${r.besitzt} von ${r.artikel.length})` : ''}. Danach hast du noch ${aura - r.zahlen}.`, 'Kaufen',
            () => tu(() => chat.shopBuendelKaufen(b.id, gewaehlt), 'Gekauft! Du findest alles unter „Meine Artikel“.'), false);
        },
      }, [`Für ${r.zahlen} Aura kaufen`]);
      const hatAlle = chat.shopBuendelAlle(b) && new Set(r.alle.filter((a) => a.gruppe).map((a) => `${a.art}|${a.gruppe}`)).size < r.alle.filter((a) => a.gruppe).length;
      return [
        el('div', { class: 'shop2__detail-vorschau shop2__detail-vorschau--buendel' }, [buendelVorschau(r.artikel, true)]),
        el('h2', { text: b.name }),
        el('p', { text: b.beschreibung || `${r.artikel.length} Artikel zum Vorteilspreis` }),
        ...r.slots.map((sl) => el('div', { class: 'shop2__wahl' }, [
          el('p', { class: 'shop2__wahl-titel', text: `Wähle: ${sl.gruppe}` }),
          el('div', { class: 'shop2__varianten', role: 'radiogroup', 'aria-label': `Variante von ${sl.gruppe}` }, sl.artikel.map((v) => el('button', {
            class: 'shop2-variante', type: 'button', role: 'radio', 'aria-checked': String(v.id === sl.gewaehlt),
            onclick: () => { if (v.id === sl.gewaehlt) return; haptik('tipp'); wahl.set(sl.schluessel, v.id); fuell(); },
          }, [
            v.variante_farbe ? el('span', { class: 'shop2-variante__punkt', style: { background: v.variante_farbe }, 'aria-hidden': 'true' }) : null,
            v.variante || v.name,
            chat.shop.gekauft.has(v.id) ? el('span', { class: 'nur-vorlesen', text: ', hast du schon' }) : null,
          ].filter(Boolean)))),
        ])),
        hatAlle ? el('p', { class: 'verw-hilfe', text: 'Alle Varianten sind im Bundle enthalten.' }) : null,
        el('ul', { class: 'shop2__buendel-liste', 'aria-label': 'Enthaltene Artikel' }, r.artikel.map((a) => el('li', {}, [
          el('span', { class: 'shop2__buendel-text' }, [
            el('strong', { text: artName(a) }),
            el('small', { text: `${chat.SHOP_ARTEN[artVon(a)].name} · ${chat.shop.gekauft.has(a.id) ? 'hast du schon' : `einzeln ${a.preis} Aura`}` }),
          ]),
          chat.shop.gekauft.has(a.id) ? icon('haken') : null,
        ].filter(Boolean)))),
        el('p', { class: 'shop2__preis' }, preisZeile),
        knopf,
        chat.shopAdmin() ? el('div', { class: 'shop2__reihenfolge', role: 'group', 'aria-label': 'Reihenfolge in der Kategorie' }, [
          el('button', { class: 'btn', type: 'button', onclick: () => tu(() => chat.shopBuendelVerschieben(b.id, -1)) }, [icon('zurueck'), 'Nach vorne']),
          el('button', { class: 'btn', type: 'button', onclick: () => tu(() => chat.shopBuendelVerschieben(b.id, 1)) }, ['Nach hinten', icon('weiter')]),
        ]) : null,
        chat.shopAdmin() ? el('button', { class: 'btn btn--voll', type: 'button', onclick: () => { zu?.(); buendelBearbeiten(b); } }, [icon('bearbeiten'), 'Bundle bearbeiten']) : null,
        chat.shopAdmin() ? el('button', { class: 'btn btn--voll', type: 'button', onclick: async () => { if (await tu(() => chat.shopBuendelAusblenden(b.id, !aus), aus ? 'Eingeblendet.' : 'Ausgeblendet.')) zu?.(); } }, [aus ? 'Wieder einblenden' : 'Ausblenden']) : null,
        chat.shopAdmin() ? el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', onclick: () => {
          zu?.();
          bestaetigen('Bundle löschen?', 'Die Artikel bleiben im Shop; wer das Bundle schon gekauft hat, behält seine Artikel.', 'Löschen', () => tu(() => chat.shopBuendelLoeschen(b.id), 'Bundle gelöscht.'));
        } }, [icon('loeschen'), 'Bundle löschen']) : null,
      ].filter(Boolean);
    }
    zu = blatt([huelle], { klasse: 'blatt--shop-detail' });
    fuell();
  }

  // Admins: Bundle anlegen (b = null) oder ändern
  function buendelBearbeiten(b) {
    haptik('tipp');
    const name = el('input', { class: 'feld', type: 'text', maxlength: '40', value: b?.name ?? '', placeholder: 'Name des Bundles', 'aria-label': 'Name' });
    const text = el('input', { class: 'feld', type: 'text', maxlength: '120', value: b?.beschreibung ?? '', placeholder: 'Beschreibung (optional)', 'aria-label': 'Beschreibung' });
    const preis = el('input', { class: 'feld', type: 'number', min: '0', max: '100000', step: '1', value: b ? String(b.preis) : '', placeholder: 'Bundle-Preis in Aura', 'aria-label': 'Bundle-Preis in Aura', inputmode: 'numeric' });
    const alleBekommen = el('input', { type: 'checkbox', id: 'bu-varianten-alle', checked: b ? b.varianten_alle === true : false });
    const kats = [...new Set([...chat.shop.artikel, ...chat.shop.buendel].map(katVon))];
    const vorschlag = el('datalist', { id: 'shop-kategorien-buendel' }, kats.map((k) => el('option', { value: k })));
    const kategorie = el('input', { class: 'feld', type: 'text', maxlength: '30', value: b ? katVon(b) : (ansicht !== ALLE && ansicht !== MEINE ? ansicht : ''), placeholder: 'Kategorie (z. B. Filme, Länder)', 'aria-label': 'Kategorie', list: 'shop-kategorien-buendel' });
    const gewaehlt = new Set(b?.artikel_ids ?? []);
    const summe = el('p', { class: 'verw-hilfe', 'aria-live': 'polite' });
    const rechne = () => {
      const s = [...gewaehlt].map(chat.shopArtikel).filter(Boolean).reduce((n, a) => n + a.preis, 0);
      summe.textContent = gewaehlt.size ? `${gewaehlt.size} Artikel, einzeln zusammen ${s} Aura.${preis.value !== '' && Number(preis.value) < s ? ` Ersparnis: ${s - Number(preis.value)} Aura.` : ''}` : 'Noch nichts ausgewählt.';
    };
    preis.addEventListener('input', rechne);
    const zeilen = [...chat.shop.artikel].sort((x, y) => katVon(x).localeCompare(katVon(y), 'de') || artName(x).localeCompare(artName(y), 'de')).map((a) => {
      const haken = el('input', { type: 'checkbox', id: `bu-${a.id}`, checked: gewaehlt.has(a.id) });
      haken.addEventListener('change', () => { if (haken.checked) gewaehlt.add(a.id); else gewaehlt.delete(a.id); rechne(); });
      return el('label', { class: 'shop2__haken shop2__auswahl-zeile', for: haken.id }, [haken, `${artName(a)} · ${a.preis} Aura`, el('small', { text: katVon(a) })]);
    });
    rechne();
    let zu = null;
    const los = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => {
      los.disabled = true;
      const ok = await tu(() => chat.shopBuendelSpeichern(b?.id ?? null, { name: name.value, beschreibung: text.value, preis: Number(preis.value), artikelIds: [...gewaehlt], kategorie: kategorie.value, variantenAlle: alleBekommen.checked }), b ? 'Gespeichert.' : 'Bundle ist im Shop!');
      los.disabled = false;
      if (ok) zu?.();
    } }, [b ? 'Speichern' : [icon('plus'), 'Bundle anlegen']].flat());
    zu = blatt([
      el('h2', { text: b ? `Bundle „${b.name}“ bearbeiten` : 'Neues Bundle' }),
      el('p', { class: 'verw-hilfe', text: 'Wer schon einen Teil besitzt, zahlt nur anteilig (Bundle-Preis im Verhältnis zu den noch fehlenden Einzelpreisen).' }),
      name, text, kategorie, vorschlag, preis,
      el('div', { class: 'shop2__auswahl', role: 'group', 'aria-label': 'Artikel im Bundle' }, zeilen),
      el('label', { class: 'shop2__haken', for: alleBekommen.id }, [alleBekommen, 'Bei Varianten (z. B. mehrere Farben): Käufer bekommt alle']),
      el('p', { class: 'verw-hilfe', text: 'Aus: Sind mehrere Varianten derselben Gruppe im Bundle, wählt der Käufer eine aus. An: Er bekommt alle.' }),
      summe, los,
    ]);
  }

  // Der Shop baut sich nur neu, wenn sich etwas Sichtbares geändert hat. Ereignisse ohne Wirkung (z. B. „leute“ von einem Sprachkanal,
  // „ansicht“ ohne Wechsel) bauten sonst jedes Mal alle Karten samt Videos neu auf, das machte den Shop zäh. Mehrere Ereignisse in
  // einem Bild werden zu einem Neuaufbau zusammengefasst.
  let signaturLetzte = '', rahmen = 0, ansichtLetzte = null, sorteLetzte = null;
  const signatur = () => JSON.stringify([
    ansicht, sorte, chat.ansichtAls.rolle, chat.istAdmin(), chat.auraVon(chat.state.meId), chat.shop.da,
    chat.shop.artikel, chat.shop.buendel, [...chat.shop.gekauft], [...chat.shop.kategorien], chat.ich(),
    Math.floor(Date.now() / 60000), // „sichtbar bis“ läuft ab: höchstens einmal pro Minute neu prüfen
  ]);
  function zeichne() {
    if (rahmen) { cancelAnimationFrame(rahmen); rahmen = 0; }
    const sig = signatur();
    if (sig === signaturLetzte) return;
    bauen();
    signaturLetzte = signatur(); // nach dem Bauen: bauen() kann die Ansicht korrigiert haben
  }
  const zeichneSpaeter = () => { if (!rahmen) rahmen = requestAnimationFrame(() => { rahmen = 0; zeichne(); }); };
  function bauen() {
    auraChip.replaceChildren(icon('funke'), String(chat.auraVon(chat.state.meId)));
    if (mitgliedKnopf) {
      mitgliedKnopf.setAttribute('aria-pressed', String(!!chat.ansichtAls.rolle));
      mitgliedKnopf.classList.toggle('knopf-rund--an', !!chat.ansichtAls.rolle);
      plusKnopf.hidden = !chat.istAdmin();
    }
    mitgliedHinweis.hidden = !chat.ansichtAls.rolle;
    const alle = chat.shopImShop(); // Mitglieder: ohne ausgeblendete; Admins: alle
    const kats = chat.shopKategorien();
    const meine = chat.shopMeine(); // Besitz bleibt immer sichtbar
    const buendel = chat.shopBuendelImShop();
    if (![ALLE, MEINE, ...kats].includes(ansicht) || (ansicht === MEINE && !meine.length)) ansicht = ALLE;
    // Nur beim Wechsel der Seite einblenden (Animation); ein Neuaufbau wegen neuer Daten bleibt ruhig
    inhalt.classList.toggle('shop2__inhalt--still', ansicht === ansichtLetzte && sorte === sorteLetzte);
    ansichtLetzte = ansicht; sorteLetzte = sorte;
    leeren(reiter);
    for (const [wert, text] of [[ALLE, 'Startseite'], ...kats.map((k) => [k, k]), ...(meine.length ? [[MEINE, 'Meine Artikel']] : [])]) {
      reiter.append(el('button', {
        class: 'shop2__tab', type: 'button', role: 'tab', 'aria-selected': String(ansicht === wert), text,
        onclick: () => { if (ansicht === wert) return; haptik('tipp'); ansicht = wert; zeichne(); inhalt.scrollTop = 0; },
      }));
    }
    leeren(inhalt);
    if (!chat.shop.da) { inhalt.append(el('p', { class: 'leer-hinweis', text: 'Der Shop ist noch nicht freigeschaltet (Migration 0030 fehlt).' })); return; }
    if (!alle.length && !meine.length && !buendel.length) { inhalt.append(el('p', { class: 'leer-hinweis', text: chat.shopAdmin() ? 'Noch leer – oben auf „+“ tippen.' : 'Noch leer – bald gibt es hier Namensschilder, Dekos und Profilrahmen.' })); return; }
    // Je Kategorie zuerst die Bundles, dann die Artikel (Varianten zusammengefasst) – in einer Reihe
    const karten = (k) => [...buendel.filter((x) => katVon(x) === k).map(buendelKarte), ...chat.shopKarten(sortiert(alle.filter((x) => katVon(x) === k))).map(karte)];
    const ersterArtikel = (k) => alle.find((x) => katVon(x) === k) ?? chat.shopArtikel(buendel.find((x) => katVon(x) === k)?.artikel_ids[0]);
    if (ansicht === ALLE) {
      for (const k of kats) {
        inhalt.append(el('section', { class: 'shop2__abschnitt', 'aria-label': k }, [
          banner(k, ersterArtikel(k), karten(k).length),
          el('div', { class: 'shop2__reihe', role: 'list' }, karten(k)),
        ]));
      }
    } else {
      const kartenListe = ansicht === MEINE ? einzeln(sortiert(meine)).map(karte) : karten(ansicht);
      inhalt.append(el('section', { class: 'shop2__abschnitt', 'aria-label': ansicht === MEINE ? 'Meine Artikel' : ansicht }, [
        el('h2', { class: 'shop2__ueberschrift', text: ansicht === MEINE ? 'Meine Artikel' : ansicht }),
        el('div', { class: 'shop2__gitter', role: 'list' }, kartenListe),
      ]));
    }
  }

  // Admins: Felder für Varianten (Gruppe, Name der Variante, Farbpunkt). Leere Gruppe = einzelner Artikel.
  function varianteFelder(a) {
    const gruppen = [...new Set(chat.shop.artikel.map((x) => x.gruppe).filter(Boolean))];
    const liste = el('datalist', { id: `shop-gruppen-${a ? 'bearbeiten' : 'neu'}` }, gruppen.map((g) => el('option', { value: g })));
    const gruppe = el('input', { class: 'feld', type: 'text', maxlength: '40', value: a?.gruppe ?? '', placeholder: 'Gruppe für Varianten (z. B. Welle) – leer = einzeln', 'aria-label': 'Gruppe', list: liste.id });
    const variante = el('input', { class: 'feld', type: 'text', maxlength: '20', value: a?.variante ?? '', placeholder: 'Name der Variante (z. B. Rot)', 'aria-label': 'Name der Variante' });
    const farbe = el('input', { class: 'feld shop2__farbe', type: 'color', value: a?.variante_farbe || '#cccccc', 'aria-label': 'Farbpunkt der Variante' });
    const ohne = el('input', { type: 'checkbox', id: `shop-ohne-farbe-${a ? 'b' : 'n'}`, checked: a ? !a.variante_farbe : true });
    return {
      knoten: [gruppe, liste, variante, el('div', { class: 'shop2__zeit-zeile' }, [farbe, el('label', { class: 'shop2__haken', for: ohne.id }, [ohne, 'Ohne Farbpunkt'])])],
      wert: () => ({ gruppe: gruppe.value, variante: variante.value, farbe: ohne.checked ? '' : farbe.value }),
    };
  }

  // Admins: Name, Beschreibung, Kategorie und Preis eines Schilds ändern
  function schildBearbeiten(a) {
    haptik('tipp');
    const kats = [...new Set(chat.shop.artikel.map(katVon))];
    const vorschlag = el('datalist', { id: 'shop-kategorien-bearbeiten' }, kats.map((k) => el('option', { value: k })));
    const name = el('input', { class: 'feld', type: 'text', maxlength: '40', value: a.name, 'aria-label': 'Name' });
    const text = el('input', { class: 'feld', type: 'text', maxlength: '120', value: a.beschreibung ?? '', placeholder: 'Beschreibung (optional)', 'aria-label': 'Beschreibung' });
    const kategorie = el('input', { class: 'feld', type: 'text', maxlength: '30', value: katVon(a), 'aria-label': 'Kategorie', list: 'shop-kategorien-bearbeiten' });
    const preis = el('input', { class: 'feld', type: 'number', min: '0', max: '100000', step: '1', value: String(a.preis), 'aria-label': 'Preis in Aura', inputmode: 'numeric' });
    const vf = varianteFelder(a);
    let zu = null;
    const los = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => {
      los.disabled = true;
      const ok = await tu(() => chat.shopArtikelAendern(a.id, { name: name.value, beschreibung: text.value, preis: Number(preis.value), kategorie: kategorie.value, variante: vf.wert() }), 'Gespeichert.');
      los.disabled = false;
      if (ok) zu?.();
    } }, ['Speichern']);
    zu = blatt([
      el('h2', { text: `„${a.name}“ bearbeiten` }),
      el('p', { class: 'verw-hilfe', text: 'Wer das Schild schon gekauft hat, behält es. Ein neuer Preis gilt nur für neue Käufe (es gibt keine Rückerstattung).' }),
      name, text, kategorie, vorschlag, preis, ...vf.knoten, los,
    ]);
  }

  // Admins: neues Schild einstellen
  function neuesSchild() {
    haptik('tipp');
    const kats = [...new Set(chat.shop.artikel.map(katVon))];
    const vorschlag = el('datalist', { id: 'shop-kategorien' }, kats.map((k) => el('option', { value: k })));
    const art = el('select', { class: 'feld', 'aria-label': 'Art' }, [el('option', { value: 'schild', text: 'Namensschild' }), el('option', { value: 'deko', text: 'Avatar-Deko (Ring ums Profilbild)' }),
      el('option', { value: 'rahmen', text: 'Profilrahmen (um das ganze Profil)' }), el('option', { value: 'effekt', text: 'Profildeko (läuft beim Öffnen einmal)' })]);
    const hinweis = el('p', { class: 'verw-hilfe' });
    const datei = el('input', { class: 'feld', type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,video/webm', 'aria-label': 'Datei (Bild, GIF oder WebM)' });
    const name = el('input', { class: 'feld', type: 'text', maxlength: '40', placeholder: 'Name', 'aria-label': 'Name' });
    const text = el('input', { class: 'feld', type: 'text', maxlength: '120', placeholder: 'Beschreibung (optional)', 'aria-label': 'Beschreibung' });
    const kategorie = el('input', { class: 'feld', type: 'text', maxlength: '30', placeholder: 'Kategorie (z. B. Filme, Länder)', 'aria-label': 'Kategorie', list: 'shop-kategorien', value: ansicht !== ALLE && ansicht !== MEINE ? ansicht : '' });
    const preis = el('input', { class: 'feld', type: 'number', min: '0', max: '100000', step: '1', placeholder: 'Preis in Aura', 'aria-label': 'Preis in Aura', inputmode: 'numeric' });
    const artGewaehlt = () => {
      const deko = art.value === 'deko', profil = istProfil(art.value);
      datei.accept = profil ? '.zip,application/zip,application/x-zip-compressed' : 'image/png,image/jpeg,image/webp,image/gif,video/webm';
      datei.setAttribute('aria-label', profil ? 'Datei (ZIP)' : 'Datei (Bild, GIF oder WebM)');
      datei.value = '';
      hinweis.textContent = profil
        ? `${chat.SHOP_ARTEN[art.value].name}: eine ZIP mit den Bildern (PNG, WebP oder GIF, je höchstens 10 MB) und der layout.json.${art.value === 'effekt' ? ' Die Animation läuft bei jedem Öffnen des Profils einmal.' : ''}`
        : deko ? 'Deko: quadratisches Bild mit transparenter Mitte (z. B. 512 × 512), PNG, WebP, GIF oder WebM, höchstens 3 MB. Das Profilbild sitzt in der Mitte (rund 83 % der Fläche).'
        : 'Schild: breites Bild oder Video (z. B. 448 × 84), PNG, JPEG, WebP, GIF oder WebM, höchstens 3 MB.';
      const vorschlaege = ['deko', 'rahmen', 'effekt'].map((x) => chat.SHOP_ARTEN[x].name);
      if (!kategorie.value.trim() || vorschlaege.includes(kategorie.value)) kategorie.value = deko || profil ? chat.SHOP_ARTEN[art.value].name : ansicht !== ALLE && ansicht !== MEINE ? ansicht : '';
    };
    art.addEventListener('change', artGewaehlt);
    artGewaehlt();
    const vf = varianteFelder(null);
    let zu = null;
    const los = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => {
      los.disabled = true;
      const felder = { name: name.value, beschreibung: text.value, preis: Number(preis.value), kategorie: kategorie.value, art: art.value, variante: vf.wert() };
      const ok = await tu(async () => {
        if (!istProfil(felder.art)) return chat.shopArtikelAnlegen({ ...felder, datei: datei.files?.[0] });
        const paket = await paketLesen(datei.files?.[0], felder.art);
        return chat.shopProfilAnlegen({ ...felder, name: felder.name.trim() || paket.name, teile: paket.teile });
      }, 'Im Shop!');
      los.disabled = false;
      if (ok) zu?.();
    } }, [icon('plus'), 'In den Shop stellen']);
    zu = blatt([
      el('h2', { text: 'Neuer Artikel' }),
      art, hinweis,
      datei, name, text, kategorie, vorschlag, preis, ...vf.knoten, los,
    ]);
  }

  const seite = el('div', { class: 'shop2', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Shop' }, [
    el('header', { class: 'shop2__kopf' }, [
      el('button', { class: 'knopf-rund', type: 'button', 'aria-label': 'Shop schließen', onclick: () => schliessen() }, [icon('schliessen')]),
      el('h1', { class: 'shop2__titel' }, [icon('laden'), 'Shop']),
      auraChip,
      mitgliedKnopf,
      plusKnopf,
    ].filter(Boolean)),
    mitgliedHinweis,
    el('div', { class: 'shop2__leiste' }, [reiter, sortWahl]),
    inhalt,
  ]);

  const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.schleier:not(.schleier--zu)')) schliessen(); };
  const abo = chat.beobachten((art) => { if (art === 'shop' || art === 'aura' || art === 'leute' || art === 'ansicht') zeichneSpaeter(); });
  function schliessen() {
    if (!offen) return;
    offen = null;
    abo();
    cancelAnimationFrame(rahmen);
    document.removeEventListener('keydown', esc);
    removeEventListener('hashchange', schliessen);
    seite.classList.add('shop2--zu');
    setTimeout(() => seite.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
    vorher?.focus?.();
  }
  offen = schliessen;
  document.addEventListener('keydown', esc);
  addEventListener('hashchange', schliessen);
  document.body.append(seite);
  zeichne();
  seite.querySelector('.knopf-rund').focus();
  chat.ladeShop().catch(() => {});
}
