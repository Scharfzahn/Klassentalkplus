// Tags (Migration 0027): kurzes Kürzel mit Symbol und Farbe neben dem Namen – wie die Server-Tags bei Discord.
// tagPille() für die Anzeige (Chat, Mitgliederliste, eigene Leiste, Profil), tagAbschnitt() für „Mein Konto“.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { bestaetigen } from './ui.js';
import { el, haptik, leeren, toast } from './util.js';

export const TAG_SYMBOLE = [['stern', 'Stern'], ['herz', 'Herz'], ['funke', 'Funke'], ['schild', 'Schild'], ['spiel', 'Controller'], ['kopfhoerer', 'Kopfhörer'], ['wuerfel', 'Würfel'], ['glocke', 'Glocke']];
export const TAG_FARBEN = [['violett', 'Violett'], ['blau', 'Blau'], ['tuerkis', 'Türkis'], ['gruen', 'Grün'], ['gelb', 'Gelb'], ['orange', 'Orange'], ['rot', 'Rot'], ['pink', 'Pink']];

/** Pille „★ PRME“ oder null. person = Profil-Zeile (mit tag, tag_symbol, tag_farbe). */
export function tagPille(person, { klein = false } = {}) {
  if (!person?.tag) return null;
  const symbol = person.tag_symbol || 'stern';
  return el('span', { class: `tag-pille${klein ? ' tag-pille--klein' : ''}`, 'data-farbe': person.tag_farbe || 'violett', role: 'img', 'aria-label': `Tag ${person.tag}`, title: `Tag ${person.tag}` }, [
    el('span', { class: 'tag-pille__symbol', 'aria-hidden': 'true' }, [icon(symbol)]),
    el('span', { class: 'tag-pille__text', 'aria-hidden': 'true', text: person.tag }),
  ]);
}

/** Abschnitt „Tag“ im Konto: Kürzel, Symbol, Farbe, Vorschau. Gibt { knoten, ende } zurück. */
export function tagAbschnitt() {
  const ich = chat.ich();
  let symbol = ich?.tag_symbol || 'stern';
  let farbe = ich?.tag_farbe || 'violett';
  const feld = el('input', {
    class: 'feld tag-wahl__feld', id: 'konto-tag', type: 'text', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
    placeholder: 'z. B. 8T', value: ich?.tag ?? '', 'aria-describedby': 'konto-tag-hilfe',
  });
  const vorschau = el('div', { class: 'tag-wahl__vorschau', 'aria-live': 'polite' });
  const zeichneVorschau = () => {
    const tag = feld.value.toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, '').slice(0, 4);
    if (feld.value !== tag) feld.value = tag;
    const adm = tag === chat.ADMIN_TAG.tag && chat.istAdmin(); // fester Look des Admin-Tags
    leeren(vorschau).append(
      el('strong', { class: 'tag-wahl__name', text: ich?.display_name ?? 'Du' }),
      tag.length >= 2 ? tagPille({ tag, tag_symbol: adm ? chat.ADMIN_TAG.symbol : symbol, tag_farbe: adm ? chat.ADMIN_TAG.farbe : farbe }) : el('small', { class: 'verw-hilfe', text: 'Noch kein Tag' }),
    );
  };
  const reihe = (titel, eintraege, aktuell, setzen, bau) => {
    const gruppe = el('div', { class: 'tag-wahl__reihe', role: 'radiogroup', 'aria-label': titel });
    const zeichne = () => {
      leeren(gruppe);
      for (const [wert, name] of eintraege) {
        gruppe.append(el('button', {
          class: 'tag-wahl__knopf', type: 'button', role: 'radio', 'aria-checked': String(wert === aktuell()), 'aria-label': name, title: name,
          'data-farbe': farbe, onclick: () => { haptik('tipp'); setzen(wert); zeichneAlle(); },
        }, [bau(wert)]));
      }
    };
    return { gruppe, zeichne };
  };
  const symbole = reihe('Symbol', TAG_SYMBOLE, () => symbol, (w) => { symbol = w; }, (w) => icon(w));
  const farben = reihe('Farbe', TAG_FARBEN, () => farbe, (w) => { farbe = w; }, (w) => el('span', { class: 'tag-wahl__farbe', 'data-farbe': w }));
  const zeichneAlle = () => { symbole.zeichne(); farben.zeichne(); zeichneVorschau(); };
  feld.addEventListener('input', zeichneVorschau);

  const speichern = el('button', {
    class: 'btn btn--primaer', type: 'button', text: 'Tag speichern',
    onclick: async (e) => {
      const knopf = e.currentTarget;
      const tag = feld.value.trim();
      if (tag.length < 2) { haptik('fehler'); toast('Ein Tag hat 2 bis 4 Buchstaben oder Ziffern.', 'fehler'); feld.focus(); return; }
      knopf.disabled = true;
      try { await chat.tagSetzen({ tag, symbol, farbe }); haptik('erfolg'); toast('Tag gespeichert.', 'ok'); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); }
      knopf.disabled = false;
    },
  });
  const weg = el('button', {
    class: 'btn', type: 'button', text: 'Tag ablegen',
    onclick: async (e) => {
      const knopf = e.currentTarget;
      knopf.disabled = true;
      try { await chat.tagSetzen({ tag: null, symbol, farbe }); feld.value = ''; zeichneVorschau(); haptik('erfolg'); toast('Tag abgelegt.', 'ok'); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); }
      knopf.disabled = false;
    },
  });
  zeichneAlle();

  // Gesperrt (Migration 0038): Tags kosten einmalig Aura, Admins zahlen nichts. Erst danach erscheint der Editor.
  const hilfe = el('p', { class: 'verw-hilfe', id: 'konto-tag-hilfe' });
  const sperre = el('div', { class: 'tag-wahl__sperre' });
  const editor = el('div', { class: 'tag-wahl__editor' }, [
    el('label', { class: 'nur-vorlesen', for: 'konto-tag', text: 'Tag (2 bis 4 Zeichen)' }),
    el('div', { class: 'tag-wahl__zeile' }, [feld, vorschau]),
    symbole.gruppe, farben.gruppe,
    el('div', { class: 'tag-wahl__knoepfe' }, [speichern, weg]),
  ]);
  const zeichneSperre = () => {
    const gesperrt = chat.tagGesperrt();
    const aura = chat.auraVon(chat.state.meId);
    editor.hidden = gesperrt;
    sperre.hidden = !gesperrt;
    hilfe.textContent = gesperrt
      ? 'Ein kurzes Kürzel neben deinem Namen, mit Symbol und Farbe – wie die Server-Tags bei Discord.'
      : 'Ein kurzes Kürzel neben deinem Namen (2–4 Buchstaben oder Ziffern), mit Symbol und Farbe. „ADMN“ ist für Admins, „MOD“ für die Moderation reserviert (Admins nehmen ADMN über den Admin-Tag oben). Moderation kann unpassende Tags entfernen.';
    if (!gesperrt) { leeren(sperre); return; }
    const reicht = aura >= chat.TAG_PREIS;
    leeren(sperre).append(
      el('p', { class: 'tag-wahl__preis' }, [icon('funke'), `Einmalig ${chat.TAG_PREIS} Aura – danach änderst du Kürzel, Symbol und Farbe, so oft du willst.`]),
      el('p', { class: 'verw-hilfe', text: reicht ? `Du hast ${aura} Aura.` : `Du hast ${aura} Aura – dir fehlen noch ${chat.TAG_PREIS - aura}.` }),
      el('button', {
        class: 'btn btn--primaer btn--voll', type: 'button', 'aria-disabled': String(!reicht),
        onclick: () => {
          if (!reicht) { haptik('fehler'); toast(`Dafür brauchst du ${chat.TAG_PREIS} Aura (du hast ${aura}).`, 'fehler'); return; }
          haptik('tipp');
          bestaetigen('Tags freischalten?', `Kostet einmalig ${chat.TAG_PREIS} Aura. Danach hast du noch ${aura - chat.TAG_PREIS}.`, 'Freischalten',
            async () => { try { await chat.tagFreischalten(); haptik('erfolg'); toast('Tags freigeschaltet!', 'ok'); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); throw err; } }, false);
        },
      }, [`Für ${chat.TAG_PREIS} Aura freischalten`]),
    );
  };
  // Admins: der feste Tag „ADMN“ (rot, mit Schild) ist gratis, auch ohne Freischalten
  const adminTag = el('div', { class: 'tag-wahl__admin' });
  const zeichneAdmin = () => {
    leeren(adminTag);
    adminTag.hidden = !chat.istAdmin();
    if (adminTag.hidden) return;
    const traegt = chat.ich()?.tag === chat.ADMIN_TAG.tag;
    adminTag.append(
      el('div', { class: 'tag-wahl__zeile' }, [
        el('strong', { class: 'tag-wahl__name', text: 'Admin-Tag' }),
        tagPille({ tag: chat.ADMIN_TAG.tag, tag_symbol: chat.ADMIN_TAG.symbol, tag_farbe: chat.ADMIN_TAG.farbe }),
      ]),
      el('p', { class: 'verw-hilfe', text: 'Nur für Admins und gratis – ohne Freischalten. Aussehen fest: rot mit Schild.' }),
      el('button', {
        class: `btn ${traegt ? '' : 'btn--primaer'} btn--voll`.replace('  ', ' '), type: 'button', disabled: traegt, text: traegt ? 'Du trägst den Admin-Tag' : 'Admin-Tag nehmen',
        onclick: async (e) => {
          const knopf = e.currentTarget;
          knopf.disabled = true;
          try { await chat.tagSetzen({ tag: chat.ADMIN_TAG.tag, symbol: chat.ADMIN_TAG.symbol, farbe: chat.ADMIN_TAG.farbe }); haptik('erfolg'); toast('Admin-Tag gesetzt.', 'ok'); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); knopf.disabled = false; }
        },
      }),
    );
  };
  zeichneSperre();
  zeichneAdmin();
  const abo = chat.beobachten((art) => { if (art === 'leute' || art === 'aura') { zeichneSperre(); zeichneAdmin(); } });
  const knoten = el('section', { class: 'verw-abschnitt tag-wahl' }, [el('h4', { text: 'Tag' }), hilfe, adminTag, sperre, editor]);
  return { knoten, ende: abo };
}
