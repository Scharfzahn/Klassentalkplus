// Shop (Migration 0030/0031): eigene Vollbild-Seite wie bei Discord – Kategorien (Handy: Reiter oben, breit: Leiste links),
// große Karten mit Vorschau des Schilds hinter dem eigenen Namen, Kaufen mit Aura. Admins stellen Schilder ein und nehmen sie heraus.
// Die Datenbank prüft alles (shop_kaufen: genug Aura, nicht doppelt; Anlegen/Löschen nur Admins).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { avatarKnoten } from './avatar.js';
import * as chat from './chat.js';
import { icon } from './icons.js';
import { schildAusPfad } from './namensschild.js';
import { bestaetigen, blatt } from './ui.js';
import { el, haptik, leeren, toast } from './util.js';

const ALLE = '__alle';
const katVon = (a) => a.kategorie || 'Allgemein';
let offen = null;

export function shopOeffnen() {
  if (offen) return;
  const vorher = document.activeElement;
  let kat = ALLE;
  let beschaeftigt = false;

  const auraPille = el('span', { class: 'shopseite__aura', 'aria-live': 'polite' });
  const reiter = el('nav', { class: 'shopseite__kats', role: 'tablist', 'aria-label': 'Kategorien' });
  const titel = el('h2', { class: 'shopseite__titel' });
  const unter = el('p', { class: 'shopseite__unter' });
  const gitter = el('div', { class: 'shopseite__gitter', role: 'list' });
  const neuKnopf = chat.istAdmin() ? el('button', { class: 'btn btn--primaer', type: 'button', onclick: () => { haptik('tipp'); neuesSchild(); } }, [icon('plus'), 'Neues Schild']) : null;

  const tu = async (fn, ok) => {
    if (beschaeftigt) return;
    beschaeftigt = true;
    try { await fn(); haptik('erfolg'); if (ok) toast(ok, 'ok'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
    beschaeftigt = false;
    zeichne();
  };

  const karte = (a, i) => {
    const gekauft = chat.shop.gekauft.has(a.id);
    const traegt = chat.ich()?.namensschild_artikel === a.id;
    const aura = chat.auraVon(chat.state.meId);
    const ich = chat.ich();
    const knopf = traegt
      ? el('button', { class: 'shop-karte__knopf shop-karte__knopf--an', type: 'button', onclick: () => { haptik('tipp'); tu(() => chat.shopSchildTragen(null), 'Schild abgelegt.'); } }, [icon('haken'), 'Trägst du'])
      : gekauft
        ? el('button', { class: 'shop-karte__knopf', type: 'button', onclick: () => { haptik('tipp'); tu(() => chat.shopSchildTragen(a.id), 'Schild angelegt.'); } }, ['Tragen'])
        : el('button', {
          class: `shop-karte__knopf shop-karte__knopf--kaufen${aura < a.preis ? ' shop-karte__knopf--zu-teuer' : ''}`, type: 'button',
          'aria-label': `Für ${a.preis} Aura kaufen`,
          onclick: () => {
            if (aura < a.preis) { haptik('fehler'); toast(`Dafür brauchst du ${a.preis} Aura (du hast ${aura}).`, 'fehler'); return; }
            haptik('tipp');
            bestaetigen(`„${a.name}“ kaufen?`, `Kostet ${a.preis} Aura. Danach hast du noch ${aura - a.preis}.`, 'Kaufen',
              () => tu(async () => { await chat.shopKaufen(a.id); await chat.shopSchildTragen(a.id); }, 'Gekauft und angelegt!'), false);
          },
        }, [icon('funke'), String(a.preis)]);
    const k = el('article', { class: `shop-karte${traegt ? ' shop-karte--an' : ''}`, role: 'listitem', 'aria-label': `${a.name}, ${traegt ? 'trägst du' : gekauft ? 'gekauft' : `${a.preis} Aura`}` }, [
      el('div', { class: 'shop-karte__vorschau' }, [
        schildAusPfad(a.pfad, 'shop'),
        el('div', { class: 'shop-karte__probe', 'aria-hidden': 'true' }, [
          ich ? avatarKnoten(ich.id, ich.display_name, { klasse: 'avatar--klein' }) : null,
          el('span', { class: 'shop-karte__name' }, [ich?.display_name ?? 'Du']),
        ].filter(Boolean)),
        gekauft && !traegt ? el('span', { class: 'shop-karte__marke' }, ['Gekauft']) : null,
      ].filter(Boolean)),
      el('div', { class: 'shop-karte__fuss' }, [
        el('div', { class: 'shop-karte__text' }, [el('strong', { text: a.name }), el('small', { text: a.beschreibung || katVon(a) })]),
        knopf,
      ]),
      chat.istAdmin() ? el('button', {
        class: 'shop-karte__weg', type: 'button', 'aria-label': `${a.name} aus dem Shop nehmen`, title: 'Aus dem Shop nehmen',
        onclick: () => bestaetigen('Aus dem Shop nehmen?', 'Wer es gekauft hat, verliert es. Aura gibt es nicht zurück.', 'Entfernen', () => tu(() => chat.shopArtikelLoeschen(a.id), 'Entfernt.')),
      }, [icon('loeschen')]) : null,
    ].filter(Boolean));
    k.style.setProperty('--i', String(Math.min(i, 12)));
    return k;
  };

  function zeichne() {
    auraPille.replaceChildren(icon('funke'), `${chat.auraVon(chat.state.meId)} Aura`);
    const kats = [...new Set(chat.shop.artikel.map(katVon))].sort((x, y) => x.localeCompare(y, 'de'));
    if (kat !== ALLE && !kats.includes(kat)) kat = ALLE;
    leeren(reiter);
    const gekaufteZahl = chat.shop.artikel.filter((a) => chat.shop.gekauft.has(a.id)).length;
    for (const [wert, text, zahl] of [[ALLE, 'Alles', chat.shop.artikel.length], ...kats.map((k) => [k, k, chat.shop.artikel.filter((a) => katVon(a) === k).length]), ...(gekaufteZahl ? [['__meine', 'Meine Schilder', gekaufteZahl]] : [])]) {
      reiter.append(el('button', {
        class: 'shopseite__kat', type: 'button', role: 'tab', 'aria-selected': String(kat === wert),
        onclick: () => { if (kat === wert) return; haptik('tipp'); kat = wert; zeichne(); gitter.scrollIntoView?.({ block: 'nearest' }); },
      }, [el('span', { text }), el('small', { text: String(zahl) })]));
    }
    const liste = kat === ALLE ? chat.shop.artikel : kat === '__meine' ? chat.shop.artikel.filter((a) => chat.shop.gekauft.has(a.id)) : chat.shop.artikel.filter((a) => katVon(a) === kat);
    titel.textContent = kat === ALLE ? 'Namensschilder' : kat === '__meine' ? 'Meine Schilder' : kat;
    unter.textContent = kat === ALLE ? 'Ein animierter Hintergrund hinter deinem Namen – bezahlt wird mit Aura.' : `${liste.length} ${liste.length === 1 ? 'Schild' : 'Schilder'}`;
    leeren(gitter);
    if (!chat.shop.da) { gitter.append(el('p', { class: 'leer-hinweis', text: 'Der Shop ist noch nicht freigeschaltet (Migration 0030 fehlt).' })); return; }
    if (!liste.length) { gitter.append(el('p', { class: 'leer-hinweis', text: chat.istAdmin() ? 'Noch leer – oben „Neues Schild“ antippen.' : 'Noch leer – bald gibt es hier Namensschilder.' })); return; }
    liste.forEach((a, i) => gitter.append(karte(a, i)));
  }

  // Admins: neues Schild einstellen (Blatt über der Seite)
  function neuesSchild() {
    const kats = [...new Set(chat.shop.artikel.map(katVon))];
    const liste = el('datalist', { id: 'shop-kategorien' }, kats.map((k) => el('option', { value: k })));
    const datei = el('input', { class: 'feld', type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,video/webm', 'aria-label': 'Datei (Bild, GIF oder WebM)' });
    const name = el('input', { class: 'feld', type: 'text', maxlength: '40', placeholder: 'Name', 'aria-label': 'Name' });
    const text = el('input', { class: 'feld', type: 'text', maxlength: '120', placeholder: 'Beschreibung (optional)', 'aria-label': 'Beschreibung' });
    const kategorie = el('input', { class: 'feld', type: 'text', maxlength: '30', placeholder: 'Kategorie (z. B. Filme, Länder)', 'aria-label': 'Kategorie', list: 'shop-kategorien', value: kat !== ALLE && kat !== '__meine' ? kat : '' });
    const preis = el('input', { class: 'feld', type: 'number', min: '0', max: '100000', step: '1', placeholder: 'Preis in Aura', 'aria-label': 'Preis in Aura', inputmode: 'numeric' });
    let zu = null;
    const los = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => {
      if (beschaeftigt) return;
      beschaeftigt = true; los.disabled = true;
      try {
        await chat.shopArtikelAnlegen({ name: name.value, beschreibung: text.value, preis: Number(preis.value), datei: datei.files?.[0], kategorie: kategorie.value });
        haptik('erfolg'); toast('Im Shop!', 'ok');
        if (kategorie.value.trim()) kat = kategorie.value.trim();
        beschaeftigt = false;
        zu?.();
      } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); beschaeftigt = false; los.disabled = false; }
      zeichne();
    } }, [icon('plus'), 'In den Shop stellen']);
    zu = blatt([
      el('h2', { text: 'Neues Schild' }),
      el('p', { class: 'verw-hilfe', text: 'Breites Bild oder Video (z. B. 448 × 84), PNG, JPEG, WebP, GIF oder WebM, höchstens 3 MB.' }),
      datei, name, text, kategorie, liste, preis, los,
    ], { klasse: 'blatt--shop-neu' });
  }

  const seite = el('div', { class: 'shopseite', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Shop' }, [
    el('header', { class: 'shopseite__kopf' }, [
      el('button', { class: 'knopf-rund', type: 'button', 'aria-label': 'Shop schließen', onclick: () => schliessen() }, [icon('zurueck')]),
      el('h1', { class: 'shopseite__name' }, [icon('laden'), 'Shop']),
      auraPille,
    ]),
    el('div', { class: 'shopseite__koerper' }, [
      el('aside', { class: 'shopseite__seite' }, [reiter]),
      el('main', { class: 'shopseite__haupt' }, [
        el('section', { class: 'shopseite__banner' }, [el('div', {}, [titel, unter]), neuKnopf].filter(Boolean)),
        gitter,
      ]),
    ]),
  ]);

  const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.schleier:not(.schleier--zu)')) schliessen(); };
  const abo = chat.beobachten((art) => { if (art === 'shop' || art === 'aura' || art === 'leute') zeichne(); });
  function schliessen() {
    if (!offen) return;
    offen = null;
    abo();
    document.removeEventListener('keydown', esc);
    removeEventListener('hashchange', schliessen);
    seite.classList.add('shopseite--zu');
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
