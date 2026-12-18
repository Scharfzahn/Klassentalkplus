// Verwaltung für Moderation und Admins: Personen (Rolle, Stummschalten) und Kanäle (anlegen, ändern,
// sortieren, löschen). Die Datenbank entscheidet über jedes Recht; hier werden nur nicht erlaubte
// Knöpfe gar nicht erst angeboten.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { beobachten as beobachtenStatus, statusText, statusVon } from './status.js';
import { icon, kanalIcon, kanalTon } from './icons.js';
import { bestaetigen, blatt } from './ui.js';
import { avatarMitStatus, punkteAktualisieren } from './ui-status.js';
import { avatarKnoten } from './avatar.js';
import { el, haptik, leeren, toast } from './util.js';

export const ROLLEN_NAME = { member: 'Mitglied', moderator: 'Moderator', admin: 'Admin' };
const DAUERN = [['10 Minuten', 10 * 60_000], ['1 Stunde', 3600_000], ['1 Tag', 86_400_000], ['7 Tage', 7 * 86_400_000]];

function zeitText(wert) {
  const d = new Date(wert);
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? `${hm} Uhr`
    : `${d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}, ${hm} Uhr`;
}
const stummBis = (p) => (p.muted_until && new Date(p.muted_until) > new Date() ? p.muted_until : null);

/** Öffnet die Verwaltung. Gibt die Funktion zum Schließen zurück. */
export function verwaltungOeffnen({ person = null } = {}) {
  let tab = 'personen';
  let ansicht = person ? { art: 'person', id: person } : { art: 'liste' }; // liste | person (id) | kanal (id oder null = neu)
  let zu = () => {};

  const inhalt = el('div', { class: 'verw__inhalt' });
  const tabs = el('div', { class: 'verw-tabs', role: 'tablist', 'aria-label': 'Bereich' });

  // ---------------------------------------------------------------- Rahmen
  function zeichneTabs() {
    leeren(tabs);
    const liste = [['personen', 'Personen'], ...(chat.istAdmin() ? [['kanaele', 'Kanäle']] : [])];
    tabs.hidden = liste.length < 2;
    for (const [id, text] of liste) {
      tabs.append(el('button', {
        class: 'verw-tab', type: 'button', role: 'tab', 'aria-selected': String(tab === id), text,
        onclick: () => { if (tab === id && ansicht.art === 'liste') return; haptik('tipp'); tab = id; gehe({ art: 'liste' }); },
      }));
    }
  }

  /** Navigation: neue Ansicht zeigen und den Fokus auf deren Überschrift setzen. */
  function gehe(neu) {
    ansicht = neu;
    zeichne();
    inhalt.querySelector('[data-fokus]')?.focus({ preventScroll: true });
  }

  /** Neu zeichnen, ohne Fokus oder Eingaben anzufassen (z. B. nach einem Echtzeit-Ereignis). */
  function zeichne() {
    if (!chat.istModeration()) { zu(); return; }
    if (tab === 'kanaele' && !chat.istAdmin()) { tab = 'personen'; ansicht = { art: 'liste' }; }
    zeichneTabs();
    leeren(inhalt);
    inhalt.classList.remove('verw__inhalt--neu');
    void inhalt.offsetWidth; // Animation neu starten
    inhalt.classList.add('verw__inhalt--neu');
    if (ansicht.art === 'liste') inhalt.append(tab === 'personen' ? personenListe() : kanalListe());
    else if (ansicht.art === 'person') inhalt.append(personDetail(ansicht.id));
    else if (ansicht.art === 'kategorie') inhalt.append(kategorieFormular(ansicht.id));
    else inhalt.append(kanalFormular(ansicht.id));
  }

  const zurueck = (text, ziel) => el('button', { class: 'verw-zurueck', type: 'button', onclick: () => { haptik('tipp'); gehe(ziel); } }, [
    icon('zurueck'), text,
  ]);
  const kopfzeile = (text) => el('h3', { class: 'verw__titel', tabindex: '-1', 'data-fokus': '', text });

  // ---------------------------------------------------------------- Personen
  function personenListe() {
    const leute = [...chat.state.leute.values()].sort((a, b) => chat.RANG[b.role] - chat.RANG[a.role] || a.display_name.localeCompare(b.display_name, 'de'));
    return el('div', { class: 'verw-liste' }, [
      kopfzeile(`Personen (${leute.length})`),
      ...leute.map((p, i) => {
        const ich = p.id === chat.state.meId;
        const offen = !ich || chat.istAdmin(); // Admins öffnen sich selbst (Aura einstellen); Rolle/Stumm bleiben dort ausgeblendet
        const stumm = stummBis(p);
        const knopf = el('button', {
          class: 'verw-zeile', type: 'button', style: { '--i': Math.min(i, 12) }, disabled: !offen,
          'aria-label': `${p.display_name}, ${ROLLEN_NAME[p.role]}${stumm ? ', stummgeschaltet' : ''}${ich ? ', das bist du' : ''}${offen ? ', öffnen' : ''}, ${statusText(statusVon(p.id))}`,
          onclick: () => { haptik('tipp'); gehe({ art: 'person', id: p.id }); },
        }, [
          avatarMitStatus(p.id, p.display_name),
          el('span', { class: 'verw-zeile__text' }, [
            el('strong', { text: p.display_name + (ich ? ' (du)' : '') }),
            el('small', { text: stumm ? `${ROLLEN_NAME[p.role]} · stumm bis ${zeitText(stumm)}` : ROLLEN_NAME[p.role] }),
          ]),
          offen && el('span', { class: 'verw-zeile__pfeil', 'aria-hidden': 'true' }, [icon('weiter')]),
        ]);
        return knopf;
      }),
    ]);
  }

  function personDetail(id) {
    const p = chat.person(id);
    if (!p) return el('div', {}, [zurueck('Personen', { art: 'liste' }), el('p', { class: 'leer-hinweis', text: 'Diese Person gibt es nicht mehr.' })]);
    const stumm = stummBis(p);
    const teile = [
      zurueck('Personen', { art: 'liste' }),
      el('div', { class: 'blatt__wer' }, [
        avatarKnoten(p.id, p.display_name),
        el('div', {}, [el('h3', { class: 'verw__titel', tabindex: '-1', 'data-fokus': '', text: p.display_name }), el('small', { text: ROLLEN_NAME[p.role] })]),
      ]),
    ];

    if (chat.darfRolleAendern(p)) {
      const gruppe = el('div', { class: 'segment', role: 'radiogroup', 'aria-label': `Rolle von ${p.display_name}` },
        chat.ROLLEN.map((r) => el('button', {
          class: 'segment__knopf', type: 'button', role: 'radio', 'aria-checked': String(p.role === r), text: ROLLEN_NAME[r],
          onclick: () => rolleWaehlen(p, r),
        })));
      teile.push(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Rolle' }), gruppe,
        el('p', { class: 'verw-hilfe', text: 'Moderatoren dürfen Leute stummschalten und deren Nachrichten löschen. Admins verwalten zusätzlich Rollen und Kanäle.' }),
      ]));
    }

    if (chat.darfStummschalten(p)) {
      const tu = async (bis, text) => {
        try { await chat.stummSchalten(p.id, bis); haptik('erfolg'); toast(text, 'ok'); zeichne(); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
      };
      teile.push(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Stummschalten' }),
        stumm && el('p', { class: 'verw-hinweis', text: `${p.display_name} ist stummgeschaltet bis ${zeitText(stumm)}.` }),
        el('div', { class: 'verw-knoepfe' }, DAUERN.map(([text, ms]) => el('button', {
          class: 'btn', type: 'button', text, onclick: () => tu(new Date(Date.now() + ms), `${p.display_name} ist für ${text} stumm.`),
        }))),
        stumm && el('button', { class: 'btn btn--voll', type: 'button', text: 'Stummschaltung aufheben', onclick: () => tu(null, 'Stummschaltung aufgehoben.') }),
      ]));
    }

    if (p.tag && chat.istModeration()) {
      teile.push(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Tag' }),
        el('p', { class: 'verw-hilfe', text: `${p.display_name} zeigt den Tag „${p.tag}“ neben dem Namen.` }),
        el('button', {
          class: 'btn btn--gefahr btn--voll', type: 'button', text: 'Tag entfernen',
          onclick: () => bestaetigen('Tag entfernen?', `Der Tag „${p.tag}“ verschwindet bei ${p.display_name}. Die Person kann später einen neuen wählen.`, 'Entfernen', async () => {
            try { await chat.tagEntfernen(p.id); haptik('erfolg'); toast('Tag entfernt.', 'ok'); zeichne(); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
          }),
        }),
      ]));
    }

    if (chat.istAdmin()) {
      const feld = el('input', { class: 'feld verw-aura__feld', id: 'verw-aura', type: 'number', inputmode: 'numeric', 'aria-label': `Aura von ${p.display_name}`, min: 0, max: chat.AURA_MAX, step: 1, value: String(chat.auraVon(p.id)) });
      const speichern = el('button', { class: 'btn btn--primaer', type: 'submit', text: 'Speichern' });
      teile.push(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Aura' }),
        el('form', { class: 'verw-aura', novalidate: true, onsubmit: async (e) => {
          e.preventDefault();
          speichern.disabled = true;
          try { await chat.auraSetzen(p.id, feld.value.trim() === '' ? NaN : Number(feld.value)); haptik('erfolg'); toast(`${p.display_name} hat jetzt ${feld.value} Aura.`, 'ok'); }
          catch (err) { haptik('fehler'); toast(err.message, 'fehler'); }
          finally { speichern.disabled = false; }
        } }, [feld, speichern]),
        el('p', { class: 'verw-hilfe', text: 'Stellt die Summe direkt ein (z. B. als Startwert oder Korrektur). Ab 10 gibt es „Hilfsbereit“, ab 50 „Aura-Meister“.' }),
      ]));
      // Belohnung: kommt zur Aura dazu, die Person sieht die Begründung beim nächsten Öffnen (Migration 0033)
      const menge = el('input', { class: 'feld verw-aura__feld', type: 'number', inputmode: 'numeric', 'aria-label': 'Wie viel Aura schenken', min: 1, max: 1000, step: 1, value: '5' });
      const grund = el('input', { class: 'feld', type: 'text', maxlength: '120', 'aria-label': 'Begründung', placeholder: 'Begründung (z. B. Klassensprecher, Wettbewerb gewonnen)' });
      const schenken = el('button', { class: 'btn btn--primaer', type: 'submit', text: 'Schenken' });
      teile.push(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Aura schenken' }),
        el('form', { class: 'verw-schenken', novalidate: true, onsubmit: async (e) => {
          e.preventDefault();
          schenken.disabled = true;
          try {
            await chat.auraSchenken(p.id, Number(menge.value), grund.value);
            haptik('erfolg'); toast(`${p.display_name} bekommt ${menge.value} Aura.`, 'ok');
            grund.value = '';
            zeichne();
          } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); }
          finally { schenken.disabled = false; }
        } }, [el('div', { class: 'verw-aura' }, [menge, schenken]), grund]),
        el('p', { class: 'verw-hilfe', text: 'Kommt zur Aura dazu. Die Person sieht beim nächsten Öffnen der App, wofür.' }),
      ]));
    }

    if (teile.length === 2) teile.push(el('p', { class: 'leer-hinweis', text: 'Für diese Person gibt es keine Aktionen, die du ausführen darfst.' }));
    return el('div', { class: 'verw-detail' }, teile);
  }

  function rolleWaehlen(p, rolle) {
    if (rolle === p.role) return;
    const tu = async () => {
      await chat.rolleSetzen(p.id, rolle);
      haptik('erfolg');
      toast(`${p.display_name} ist jetzt ${ROLLEN_NAME[rolle]}.`, 'ok');
      zeichne();
    };
    const fehler = (e) => { haptik('fehler'); toast(e.message, 'fehler'); };
    if (rolle === 'admin') {
      bestaetigen(`${p.display_name} zum Admin machen?`, 'Admins können Rollen ändern, Kanäle verwalten und alle Nachrichten löschen.', 'Zum Admin machen', async () => {
        try { await tu(); } catch (e) { fehler(e); throw e; }
      }, false);
    } else tu().catch(fehler);
  }

  // ---------------------------------------------------------------- Kanäle
  function kanalListe() {
    const ks = chat.state.kanaele;
    const kats = chat.state.kategorien;
    const gruppen = [['-text', 'Ohne Kategorie · Kanäle'], ['-sprache', 'Ohne Kategorie · Sprachkanäle'], ...kats.map((k) => [k.id, k.name])];
    let nr = 0;
    const zeile = (k, i, n) => el('div', { class: 'verw-zeile verw-zeile--kanal', style: { '--i': Math.min(nr++, 12) } }, [
      el('button', {
        class: 'verw-zeile__haupt', type: 'button', 'aria-label': `Kanal ${k.name} bearbeiten`,
        onclick: () => { haptik('tipp'); gehe({ art: 'kanal', id: k.id }); },
      }, [
        el('span', { class: 'kanal__symbol', 'aria-hidden': 'true', style: { '--ton': kanalTon(k) } }, [kanalIcon(k)]),
        el('span', { class: 'verw-zeile__text' }, [
          el('strong', { text: k.name }),
          el('small', { text: `${k.kind === 'voice' ? 'Sprachkanal · ' : ''}Sehen: ${ROLLEN_NAME[k.min_read_role]} · ${k.kind === 'voice' ? 'Sprechen' : 'Schreiben'}: ${ROLLEN_NAME[k.min_write_role]}` }),
        ]),
      ]),
      el('div', { class: 'verw-pfeile' }, [
        el('button', { class: 'knopf-klein', type: 'button', 'aria-label': `${k.name} nach oben`, disabled: i === 0, onclick: () => verschieben(k, -1) }, [icon('hoch')]),
        el('button', { class: 'knopf-klein', type: 'button', 'aria-label': `${k.name} nach unten`, disabled: i === n - 1, onclick: () => verschieben(k, 1) }, [icon('runter')]),
      ]),
    ]);
    const kanalTeile = [];
    for (const [id, titel] of gruppen) {
      const g = ks.filter((k) => chat.kanalGruppe(k) === id);
      if (!g.length && id.startsWith('-')) continue;
      if (kats.length || g.length !== ks.length) kanalTeile.push(el('div', { class: 'verw-kategorie', text: titel }));
      if (!g.length) kanalTeile.push(el('p', { class: 'verw-hilfe', text: 'Noch keine Kanäle in dieser Kategorie.' }));
      g.forEach((k, i) => kanalTeile.push(zeile(k, i, g.length)));
    }
    const kategorieTeile = chat.state.kategorienDa ? [
      el('h3', { class: 'verw__titel verw__titel--abstand', text: `Kategorien (${kats.length})` }),
      el('p', { class: 'verw-hilfe', text: 'Eigene Überschriften in der Kanalliste, z. B. „Lernen“ oder „Freizeit“. Kanäle ordnest du beim Bearbeiten eines Kanals zu.' }),
      ...kats.map((kat, i) => el('div', { class: 'verw-zeile verw-zeile--kanal', style: { '--i': Math.min(nr++, 12) } }, [
        el('button', {
          class: 'verw-zeile__haupt', type: 'button', 'aria-label': `Kategorie ${kat.name} bearbeiten`,
          onclick: () => { haptik('tipp'); gehe({ art: 'kategorie', id: kat.id }); },
        }, [
          el('span', { class: 'kanal__symbol', 'aria-hidden': 'true' }, [icon('runter')]),
          el('span', { class: 'verw-zeile__text' }, [
            el('strong', { text: kat.name }),
            el('small', { text: (() => { const n = ks.filter((k) => k.kategorie_id === kat.id).length; return `${n} ${n === 1 ? 'Kanal' : 'Kanäle'}`; })() }),
          ]),
        ]),
        el('div', { class: 'verw-pfeile' }, [
          el('button', { class: 'knopf-klein', type: 'button', 'aria-label': `Kategorie ${kat.name} nach oben`, disabled: i === 0, onclick: () => katVerschieben(kat, -1) }, [icon('hoch')]),
          el('button', { class: 'knopf-klein', type: 'button', 'aria-label': `Kategorie ${kat.name} nach unten`, disabled: i === kats.length - 1, onclick: () => katVerschieben(kat, 1) }, [icon('runter')]),
        ]),
      ])),
      el('button', { class: 'btn btn--voll', type: 'button', onclick: () => { haptik('tipp'); gehe({ art: 'kategorie', id: null }); } }, [icon('plus'), 'Neue Kategorie']),
    ] : [];
    return el('div', { class: 'verw-liste' }, [
      kopfzeile(`Kanäle (${ks.length})`),
      ...kanalTeile,
      el('button', { class: 'btn btn--primaer btn--voll', type: 'button', onclick: () => { haptik('tipp'); gehe({ art: 'kanal', id: null }); } }, [icon('plus'), 'Neuer Kanal']),
      ...kategorieTeile,
    ]);
  }

  async function katVerschieben(kat, richtung) {
    haptik('tipp');
    try { await chat.kategorieVerschieben(kat.id, richtung); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
  }

  function kategorieFormular(id) {
    const alt = id ? chat.kategorieNachId(id) : null;
    if (id && !alt) return el('div', {}, [zurueck('Kanäle', { art: 'liste' }), el('p', { class: 'leer-hinweis', text: 'Diese Kategorie gibt es nicht mehr.' })]);
    const name = el('input', { class: 'feld', id: 'verw-kat-name', maxlength: chat.KATEGORIE_MAX, autocomplete: 'off', value: alt?.name ?? '' });
    const meldung = el('div', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
    const speichern = el('button', { class: 'btn btn--primaer btn--voll', type: 'submit', text: alt ? 'Speichern' : 'Kategorie anlegen' });
    const form = el('form', { class: 'verw-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      meldung.hidden = true;
      speichern.disabled = true;
      try {
        if (alt) await chat.kategorieUmbenennen(alt.id, name.value); else await chat.kategorieAnlegen(name.value);
        haptik('erfolg');
        toast(alt ? 'Gespeichert.' : 'Kategorie angelegt.', 'ok');
        gehe({ art: 'liste' });
      } catch (err) {
        haptik('fehler');
        meldung.textContent = err.message;
        meldung.hidden = false;
        speichern.disabled = false;
      }
    } }, [
      el('label', { for: 'verw-kat-name', class: 'verw-label', text: 'Name' }), name,
      el('p', { class: 'verw-hilfe', text: 'Bis 30 Zeichen, Leerzeichen erlaubt (z. B. „Lernen & Hausaufgaben“).' }),
      meldung, speichern,
      alt && el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', text: 'Kategorie löschen …', onclick: () => katLoeschen(alt) }),
    ]);
    return el('div', { class: 'verw-detail' }, [
      zurueck('Kanäle', { art: 'liste' }),
      el('h3', { class: 'verw__titel', tabindex: '-1', 'data-fokus': '', text: alt ? `Kategorie „${alt.name}“ bearbeiten` : 'Neue Kategorie' }),
      form,
    ]);
  }

  function katLoeschen(kat) {
    bestaetigen(`Kategorie „${kat.name}“ löschen?`, 'Die Kanäle darin bleiben mit allen Nachrichten erhalten und stehen danach ohne Kategorie in der Liste.', 'Kategorie löschen', async () => {
      try {
        await chat.kategorieLoeschen(kat.id);
        haptik('erfolg');
        toast(`Kategorie „${kat.name}“ gelöscht.`, 'ok');
        gehe({ art: 'liste' });
      } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
    });
  }

  async function verschieben(k, richtung) {
    haptik('tipp');
    try { await chat.kanalVerschieben(k.id, richtung); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
  }

  function kanalFormular(id) {
    const alt = id ? chat.kanalNachId(id) : null;
    if (id && !alt) return el('div', {}, [zurueck('Kanäle', { art: 'liste' }), el('p', { class: 'leer-hinweis', text: 'Diesen Kanal gibt es nicht mehr.' })]);

    const name = el('input', { class: 'feld', id: 'verw-name', maxlength: 30, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: alt?.name ?? '' });
    const thema = el('input', { class: 'feld', id: 'verw-thema', maxlength: 200, autocomplete: 'off', value: alt?.topic ?? '' });
    const ankuendigung = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'verw-ankuendigung' });
    ankuendigung.checked = !!alt?.is_announcement;
    const sprachSchalter = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'verw-sprache', disabled: !!alt });
    sprachSchalter.checked = alt?.kind === 'voice';
    const optionen = (von = 'member') => chat.ROLLEN.filter((r) => chat.RANG[r] >= chat.RANG[von]).map((r) => el('option', { value: r, text: ROLLEN_NAME[r] }));
    const kategorie = el('select', { class: 'feld', id: 'verw-kategorie' }, [
      el('option', { value: '', text: 'Ohne Kategorie' }),
      ...chat.state.kategorien.map((kat) => el('option', { value: kat.id, text: kat.name })),
    ]);
    kategorie.value = alt?.kategorie_id && chat.kategorieNachId(alt.kategorie_id) ? alt.kategorie_id : '';
    const lesen = el('select', { class: 'feld', id: 'verw-lesen' }, optionen());
    const schreiben = el('select', { class: 'feld', id: 'verw-schreiben' }, optionen());
    lesen.value = alt?.min_read_role ?? 'member';
    const schreibenAufbauen = (wunsch) => {
      leeren(schreiben).append(...optionen(lesen.value));
      schreiben.value = chat.RANG[wunsch] >= chat.RANG[lesen.value] ? wunsch : lesen.value;
    };
    schreibenAufbauen(alt?.min_write_role ?? 'member');
    lesen.addEventListener('change', () => schreibenAufbauen(schreiben.value));
    ankuendigung.addEventListener('change', () => { if (ankuendigung.checked && schreiben.value === 'member') schreibenAufbauen('admin'); });
    const schreibenLabel = el('label', { for: 'verw-schreiben', class: 'verw-label' });
    const ankuendigungZeile = el('label', { class: 'schalter-zeile', for: 'verw-ankuendigung' }, [
      el('span', { class: 'verw-zeile__text' }, [el('strong', { text: 'Ankündigungskanal' }), el('small', { text: 'Für wichtige Mitteilungen, mit Lesebestätigung pro Nachricht.' })]),
      ankuendigung,
    ]);
    const artAnzeigen = () => {
      const ton = sprachSchalter.checked;
      if (ton) ankuendigung.checked = false;
      ankuendigungZeile.hidden = ton;
      schreibenLabel.textContent = ton ? 'Sprechen und Beitreten ab' : 'Schreiben darf ab';
    };
    sprachSchalter.addEventListener('change', artAnzeigen);
    artAnzeigen();

    const meldung = el('div', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
    const speichern = el('button', { class: 'btn btn--primaer btn--voll', type: 'submit', text: alt ? 'Speichern' : 'Kanal anlegen' });
    const felder = () => ({ name: name.value, topic: thema.value, is_announcement: ankuendigung.checked, min_read_role: lesen.value, min_write_role: schreiben.value, sprache: sprachSchalter.checked, kategorie_id: kategorie.value || null });

    const form = el('form', { class: 'verw-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      meldung.hidden = true;
      speichern.disabled = true;
      try {
        if (alt) await chat.kanalAendern(alt.id, felder()); else await chat.kanalAnlegen(felder());
        haptik('erfolg');
        toast(alt ? 'Gespeichert.' : 'Kanal angelegt.', 'ok');
        gehe({ art: 'liste' });
      } catch (err) {
        haptik('fehler');
        meldung.textContent = err.message;
        meldung.hidden = false;
        speichern.disabled = false;
      }
    } }, [
      el('label', { for: 'verw-name', class: 'verw-label', text: 'Name' }), name,
      el('p', { class: 'verw-hilfe', text: 'Groß oder klein, ohne Leerzeichen (z. B. Mathe-Hausaufgaben). Leerzeichen werden zu „-“.' }),
      el('label', { for: 'verw-thema', class: 'verw-label', text: 'Thema (optional)' }), thema,
      el('label', { class: 'schalter-zeile', for: 'verw-sprache' }, [
        el('span', { class: 'verw-zeile__text' }, [el('strong', { text: 'Sprachkanal' }), el('small', { text: alt ? 'Die Art lässt sich nach dem Anlegen nicht ändern.' : 'Zum Live-Sprechen statt Schreiben (ohne Aufnahme).' })]),
        sprachSchalter,
      ]),
      ankuendigungZeile,
      chat.state.kategorienDa && el('label', { for: 'verw-kategorie', class: 'verw-label', text: 'Kategorie' }),
      chat.state.kategorienDa && kategorie,
      el('label', { for: 'verw-lesen', class: 'verw-label', text: 'Sehen darf ab' }), lesen,
      schreibenLabel, schreiben,
      meldung, speichern,
      alt && el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', text: 'Kanal löschen …', onclick: () => loeschen(alt) }),
    ]);
    return el('div', { class: 'verw-detail' }, [
      zurueck('Kanäle', { art: 'liste' }),
      el('h3', { class: 'verw__titel', tabindex: '-1', 'data-fokus': '', text: alt ? `# ${alt.name} bearbeiten` : 'Neuer Kanal' }),
      form,
    ]);
  }

  function loeschen(k) {
    bestaetigen(`Kanal „${k.name}“ löschen?`, 'Alle Nachrichten in diesem Kanal werden für alle gelöscht. Das geht nicht rückgängig.', 'Kanal löschen', async () => {
      try {
        await chat.kanalLoeschen(k.id);
        haptik('erfolg');
        toast(`Kanal „${k.name}“ gelöscht.`, 'ok');
        gehe({ art: 'liste' });
      } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
    });
  }

  // ---------------------------------------------------------------- Start
  const abbestellen = chat.beobachten((art) => {
    if (art === 'leute' || art === 'kanaele') {
      // Nur Listen und Personen-Ansichten frisch zeichnen; ein offenes Formular behält seine Eingaben.
      if (ansicht.art !== 'kanal' && ansicht.art !== 'kategorie') zeichne();
      else if (art === 'kanaele' && ansicht.art === 'kanal' && ansicht.id && !chat.kanalNachId(ansicht.id)) gehe({ art: 'liste' });
      else if (art === 'kanaele' && ansicht.art === 'kategorie' && ansicht.id && !chat.kategorieNachId(ansicht.id)) gehe({ art: 'liste' });
      else if (!chat.istAdmin()) zeichne();
    }
  });
  const abStatus = beobachtenStatus(() => punkteAktualisieren(inhalt)); // online/offline: nur die Punkte nachführen
  zeichne(); // vor dem Öffnen, damit der Anfangsfokus auf dem ersten Tab landet
  zu = blatt([
    el('h2', { text: 'Verwaltung' }),
    tabs,
    inhalt,
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Fertig', onclick: () => zu() }),
  ], { klasse: 'blatt--hoch', beiSchliessen: () => { abbestellen(); abStatus(); } });
  return zu;
}
