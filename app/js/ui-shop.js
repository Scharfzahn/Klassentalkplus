// Shop (Migration 0030): Namensschilder mit Aura kaufen. Admins stellen neue Schilder ein (Bild, GIF oder WebM) und nehmen sie heraus.
// Die Datenbank prüft alles (shop_kaufen: genug Aura, nicht doppelt; Anlegen/Löschen nur Admins).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { schildAusPfad } from './namensschild.js';
import { bestaetigen, blatt } from './ui.js';
import { el, haptik, leeren, toast } from './util.js';

export function shopOeffnen() {
  const kopf = el('p', { class: 'shop__aura', 'aria-live': 'polite' });
  const liste = el('div', { class: 'shop__liste', role: 'list' });
  let beschaeftigt = false;

  const karte = (a) => {
    const gekauft = chat.shop.gekauft.has(a.id);
    const traegt = chat.ich()?.namensschild_artikel === a.id;
    const aura = chat.auraVon(chat.state.meId);
    const tu = async (fn, ok) => {
      if (beschaeftigt) return;
      beschaeftigt = true;
      try { await fn(); haptik('erfolg'); if (ok) toast(ok, 'ok'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
      beschaeftigt = false;
      zeichne();
    };
    const knopf = traegt
      ? el('button', { class: 'btn', type: 'button', disabled: true }, [icon('haken'), 'Trägst du'])
      : gekauft
        ? el('button', { class: 'btn btn--primaer', type: 'button', onclick: () => { haptik('tipp'); tu(() => chat.shopSchildTragen(a.id), 'Schild angelegt.'); } }, ['Tragen'])
        : el('button', {
          class: 'btn btn--primaer', type: 'button', 'aria-disabled': aura >= a.preis ? null : 'true',
          onclick: () => {
            if (aura < a.preis) { haptik('fehler'); toast(`Dafür brauchst du ${a.preis} Aura (du hast ${aura}).`, 'fehler'); return; }
            haptik('tipp');
            bestaetigen(`„${a.name}“ kaufen?`, `Kostet ${a.preis} Aura. Danach hast du noch ${aura - a.preis}.`, 'Kaufen',
              () => tu(async () => { await chat.shopKaufen(a.id); await chat.shopSchildTragen(a.id); }, 'Gekauft und angelegt!'), false);
          },
        }, [`${a.preis} Aura`]);
    return el('article', { class: `shop-karte${traegt ? ' shop-karte--an' : ''}`, role: 'listitem', 'aria-label': `${a.name}, ${gekauft ? 'gekauft' : `${a.preis} Aura`}` }, [
      el('div', { class: 'shop-karte__vorschau' }, [
        schildAusPfad(a.pfad, 'shop'),
        el('span', { class: 'shop-karte__name' }, [chat.ich()?.display_name ?? 'Du']),
      ]),
      el('div', { class: 'shop-karte__fuss' }, [
        el('div', { class: 'shop-karte__text' }, [el('strong', { text: a.name }), a.beschreibung ? el('small', { text: a.beschreibung }) : null].filter(Boolean)),
        knopf,
      ]),
      chat.istAdmin() ? el('button', {
        class: 'shop-karte__weg', type: 'button', 'aria-label': `${a.name} aus dem Shop nehmen`, title: 'Aus dem Shop nehmen',
        onclick: () => bestaetigen('Aus dem Shop nehmen?', 'Wer es gekauft hat, verliert es. Aura gibt es nicht zurück.', 'Entfernen', () => tu(() => chat.shopArtikelLoeschen(a.id), 'Entfernt.')),
      }, [icon('loeschen')]) : null,
    ].filter(Boolean));
  };

  function zeichne() {
    kopf.textContent = `Du hast ${chat.auraVon(chat.state.meId)} Aura.`;
    leeren(liste);
    if (!chat.shop.da) { liste.append(el('p', { class: 'leer-hinweis', text: 'Der Shop ist noch nicht freigeschaltet (Migration 0030 fehlt).' })); return; }
    if (!chat.shop.artikel.length) { liste.append(el('p', { class: 'leer-hinweis', text: chat.istAdmin() ? 'Noch leer – stell unten das erste Schild ein.' : 'Noch leer – bald gibt es hier Namensschilder.' })); return; }
    for (const a of chat.shop.artikel) liste.append(karte(a));
  }

  // Admins: neues Schild einstellen
  let formular = null;
  if (chat.istAdmin()) {
    const datei = el('input', { class: 'feld', type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,video/webm', 'aria-label': 'Datei (Bild, GIF oder WebM)' });
    const name = el('input', { class: 'feld', type: 'text', maxlength: '40', placeholder: 'Name', 'aria-label': 'Name' });
    const text = el('input', { class: 'feld', type: 'text', maxlength: '120', placeholder: 'Beschreibung (optional)', 'aria-label': 'Beschreibung' });
    const preis = el('input', { class: 'feld', type: 'number', min: '0', max: '100000', step: '1', placeholder: 'Preis in Aura', 'aria-label': 'Preis in Aura', inputmode: 'numeric' });
    const los = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: async () => {
      if (beschaeftigt) return;
      beschaeftigt = true; los.disabled = true;
      try {
        await chat.shopArtikelAnlegen({ name: name.value, beschreibung: text.value, preis: Number(preis.value), datei: datei.files?.[0] });
        name.value = ''; text.value = ''; preis.value = ''; datei.value = '';
        haptik('erfolg'); toast('Im Shop!', 'ok');
      } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
      beschaeftigt = false; los.disabled = false;
      zeichne();
    } }, [icon('plus'), 'In den Shop stellen']);
    formular = el('section', { class: 'verw-abschnitt shop__neu' }, [
      el('h3', { text: 'Neues Schild (nur Admins)' }),
      el('p', { class: 'verw-hilfe', text: 'Breites Bild oder Video (z. B. 448 × 84), PNG, JPEG, WebP, GIF oder WebM, höchstens 3 MB.' }),
      datei, name, text, preis, los,
    ]);
  }

  const abo = chat.beobachten((art) => { if (art === 'shop' || art === 'aura' || art === 'leute') zeichne(); });
  zeichne();
  chat.ladeShop().catch(() => {});
  return blatt([el('h2', { text: 'Shop' }), kopf, liste, formular].filter(Boolean), { klasse: 'blatt--hoch blatt--shop', beiSchliessen: abo });
}
