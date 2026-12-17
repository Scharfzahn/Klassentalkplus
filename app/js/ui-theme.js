// Konto-Blatt: Abschnitt „Aussehen“ – Modus (System/Hell/Dunkel) und Farb-Theme wählen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { icon } from './icons.js';
import { klang, klaengeAn, klaengeSetzen } from './klaenge.js';
import { FARBEN, MODI, farbe, farbeSetzen, modus, modusSetzen } from './theme.js';
import { el, haptik } from './util.js';

/** Auswahl-Gruppe (radiogroup) mit Pfeiltasten. */
function radioTasten(gruppe, knoepfe, waehlen) {
  gruppe.addEventListener('keydown', (e) => {
    const richtung = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!richtung) return;
    e.preventDefault();
    const i = knoepfe.indexOf(document.activeElement);
    const n = knoepfe[(i + richtung + knoepfe.length) % knoepfe.length];
    n.focus();
    waehlen(n);
  });
}

export function aussehenAbschnitt() {
  // --- Modus
  const modusKnoepfe = MODI.map(([wert, text]) => el('button', {
    class: 'segment__knopf', type: 'button', role: 'radio', 'data-wert': wert, text,
    onclick: (e) => setzeModus(e.currentTarget),
  }));
  const modusGruppe = el('div', { class: 'segment', role: 'radiogroup', 'aria-label': 'Modus' }, modusKnoepfe);
  const zeichneModus = () => modusKnoepfe.forEach((k) => {
    const an = k.dataset.wert === modus();
    k.setAttribute('aria-checked', String(an));
    k.tabIndex = an ? 0 : -1;
  });
  const setzeModus = (k) => { if (k.dataset.wert === modus()) return; haptik('tipp'); modusSetzen(k.dataset.wert); zeichneModus(); };
  radioTasten(modusGruppe, modusKnoepfe, setzeModus);

  // --- Farbe
  const farbKnoepfe = FARBEN.map(([wert, name, ton]) => el('button', {
    class: 'farbwahl__knopf', type: 'button', role: 'radio', 'aria-label': name, title: name, 'data-wert': wert,
    style: { '--ton': ton }, onclick: (e) => setzeFarbe(e.currentTarget),
  }, [el('span', { class: 'farbwahl__kachel' }, [icon('haken')])]));
  const farbGruppe = el('div', { class: 'farbwahl', role: 'radiogroup', 'aria-label': 'Farb-Theme' }, farbKnoepfe);
  const farbName = el('p', { class: 'verw-hilfe', 'aria-live': 'polite' });
  const zeichneFarbe = () => {
    farbKnoepfe.forEach((k) => {
      const an = k.dataset.wert === farbe();
      k.setAttribute('aria-checked', String(an));
      k.tabIndex = an ? 0 : -1;
    });
    farbName.textContent = `Farb-Theme: ${FARBEN.find(([k]) => k === farbe())[1]}`;
  };
  const setzeFarbe = (k) => { if (k.dataset.wert === farbe()) return; haptik('tipp'); farbeSetzen(k.dataset.wert); zeichneFarbe(); };
  radioTasten(farbGruppe, farbKnoepfe, setzeFarbe);

  // --- Töne im Sprachkanal
  const tonBox = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'konto-klaenge' });
  tonBox.checked = klaengeAn();
  tonBox.addEventListener('change', () => { haptik('tipp'); klaengeSetzen(tonBox.checked); if (tonBox.checked) klang('kommt'); });

  zeichneModus();
  zeichneFarbe();
  return el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Aussehen' }),
    modusGruppe,
    farbGruppe,
    farbName,
    el('label', { class: 'schalter-zeile', for: 'konto-klaenge' }, [
      el('span', { class: 'verw-zeile__text' }, [
        el('strong', { text: 'Töne im Sprachkanal' }),
        el('small', { text: 'Kurzer Ton beim Beitreten und Verlassen, wenn jemand kommt oder geht und beim Stummschalten.' }),
      ]),
      tonBox,
    ]),
    el('p', { class: 'verw-hilfe', text: 'Gilt nur auf diesem Gerät und wird nur in diesem Browser gespeichert – nicht auf dem Server.' }),
  ]);
}
