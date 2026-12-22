// Profil: Nutzer-Leiste unten in der Kanalliste (Bild, Name, Status bzw. Spiel), Profilkopf mit Bild ändern
// und der Schalter für die Spiel-Anzeige im Konto-Blatt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as aktivitaet from './aktivitaet.js';
import { avatarEntfernen, avatarKnoten, avatarSpeichern, bildVorbereiten } from './avatar.js';
import * as chat from './chat.js';
import { icon } from './icons.js';
import { EIGEN, schildAusPfad, schildFuer, schildVon } from './namensschild.js';
import { bestaetigen } from './ui.js';
import { shopOeffnen } from './ui-shop.js';
import { tagPille } from './tag.js';
import * as status from './status.js';
import { dekoVorschau, profilVorschau } from './ui-deko.js';
import { avatarMitStatus, statusPunkt, statusUntertitel } from './ui-status.js';
import { badgeSymbole, nameFarbe } from './ui-profil-ansicht.js';
import { append, el, farbeFuer, haptik, leeren, toast } from './util.js';

const ROLLEN = { member: 'Mitglied', moderator: 'Moderator', admin: 'Admin' };

// ---------------------------------------------------------------- Nutzer-Leiste (wie in Discord unten links)
/** Kleine Leiste mit meinem Bild, Namen und Status/Spiel; antippen öffnet das Profil. Gibt { knoten, ende } zurück. */
export function nutzerLeiste({ beiOeffnen, beiEinstellungen }) {
  const knopf = el('button', { class: 'nutzer', type: 'button', 'aria-label': 'Mein Konto', onclick: () => { haptik('tipp'); beiOeffnen(); } });
  let letztesSchild = null;
  let schildKnoten = null;
  const zeichne = () => {
    const ich = chat.ich();
    if (!ich) return;
    const sub = statusUntertitel(ich.id);
    // wie bei Discord: mein Namensschild auch unten in meiner Leiste. Gleiches Schild → den laufenden Knoten behalten (Video startet nicht neu)
    const schluessel = schildVon(ich)?.key ?? null;
    if (schluessel !== letztesSchild) { letztesSchild = schluessel; schildKnoten = schildFuer(ich); }
    const schild = schildKnoten;
    knopf.classList.toggle('nutzer--schild', !!schild);
    append(leeren(knopf), [ // append aus util.js überspringt null (das native append würde „null“ als Text einfügen)
      schild,
      avatarMitStatus(ich.id, ich.display_name, ''),
      el('span', { class: 'nutzer__text' }, [
        el('span', { class: 'name-zeile' }, [el('strong', { text: ich.display_name }), tagPille(ich, { klein: true })]),
        el('small', { class: sub.spiel ? 'nutzer__spiel' : null }, sub.knoten),
      ]),
    ]);
  };
  zeichne();
  const abos = [status.beobachten(zeichne), chat.beobachten((art) => { if (art === 'leute' || art === 'shop') zeichne(); })];
  // Zahnrad daneben: eigener Knopf für die Einstellungen (eigener Screen), der Rest der Leiste öffnet das Konto
  const einstellungen = el('button', {
    class: 'knopf-rund nutzer-zeile__einst', type: 'button', 'aria-label': 'Einstellungen', title: 'Einstellungen',
    onclick: () => { haptik('tipp'); beiEinstellungen(); },
  }, [icon('einstellungen')]);
  const zeile = el('div', { class: 'nutzer-zeile' }, [knopf, einstellungen]);
  return { knoten: zeile, ende: () => abos.forEach((f) => f()) };
}

// ---------------------------------------------------------------- Profilkopf (Bild ändern)
export function profilKopf() {
  const ich = chat.ich();
  const eingabe = el('input', { class: 'nur-vorlesen', type: 'file', accept: 'image/*', tabindex: '-1', 'aria-hidden': 'true' });
  const bildPlatz = el('div', { class: 'profil__bild' });
  const namensBlock = el('div', { class: 'profil__name' });
  const zeichneName = () => {
    const p = chat.ich();
    if (!p) return;
    const f = nameFarbe(p.id);
    leeren(namensBlock).append(
      el('div', { class: 'profil__namezeile' }, [el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: p.display_name }), badgeSymbole(p.id, 6)]),
      el('small', { text: `${ROLLEN[p.role] ?? p.role} · über den Schulplaner` }),
    );
  };
  const aktionen = el('div', { class: 'profil__aktionen' });
  const fehler = el('p', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
  let vorschau = null; // { blob, url }
  let laeuft = false;

  const vorschauVerwerfen = () => { if (vorschau) URL.revokeObjectURL(vorschau.url); vorschau = null; };
  const meldung = (text) => { fehler.textContent = text ?? ''; fehler.hidden = !text; };

  const zeichne = () => {
    const p = chat.ich();
    leeren(bildPlatz);
    const gross = vorschau
      ? el('div', { class: 'avatar avatar--gross', style: { '--farbe': farbeFuer(p.id) }, 'aria-hidden': 'true' }, [
        el('img', { class: 'avatar__bild', src: vorschau.url, alt: '' })])
      : avatarKnoten(p.id, p.display_name, { klasse: 'avatar--gross', kinder: [statusPunkt(p.id)] });
    bildPlatz.append(
      el('button', {
        class: 'profil__aendern', type: 'button', 'aria-label': 'Profilbild ändern', disabled: laeuft || !!vorschau,
        onclick: () => { meldung(''); eingabe.click(); },
      }, [gross]),
    );
    leeren(aktionen);
    if (vorschau) {
      aktionen.append(
        el('button', { class: 'btn btn--primaer', type: 'button', disabled: laeuft, text: laeuft ? 'Speichere …' : 'Übernehmen', onclick: uebernehmen }),
        el('button', { class: 'btn', type: 'button', disabled: laeuft, text: 'Verwerfen', onclick: () => { vorschauVerwerfen(); zeichne(); } }),
      );
    } else {
      aktionen.append(...[
        el('button', { class: 'btn', type: 'button', disabled: laeuft, onclick: () => { meldung(''); eingabe.click(); } }, [icon('kamera'), 'Bild ändern']),
        p.avatar_path && el('button', { class: 'btn btn--gefahr', type: 'button', disabled: laeuft, text: 'Entfernen', onclick: entfernen }),
      ].filter(Boolean));
    }
  };

  async function uebernehmen() {
    if (!vorschau || laeuft) return;
    laeuft = true;
    zeichne();
    try {
      await avatarSpeichern(vorschau.blob);
      vorschauVerwerfen();
      haptik('erfolg');
      toast('Profilbild gespeichert.', 'ok');
    } catch (e) {
      haptik('fehler');
      meldung(e.message);
    }
    laeuft = false;
    zeichne();
  }

  async function entfernen() {
    if (laeuft) return;
    laeuft = true;
    zeichne();
    try { await avatarEntfernen(); haptik('erfolg'); toast('Profilbild entfernt.', 'ok'); } catch (e) { haptik('fehler'); meldung(e.message); }
    laeuft = false;
    zeichne();
  }

  eingabe.addEventListener('change', async () => {
    const datei = eingabe.files?.[0];
    eingabe.value = '';
    if (!datei) return;
    try {
      const blob = await bildVorbereiten(datei);
      vorschauVerwerfen();
      vorschau = { blob, url: URL.createObjectURL(blob) };
    } catch (e) {
      meldung(e.message);
      haptik('fehler');
    }
    zeichne();
  });

  const abo = chat.beobachten((art) => {
    if ((art === 'leute' || art === 'badges') && namensBlock.isConnected) zeichneName();
    if (art === 'leute' && !vorschau && !laeuft && bildPlatz.isConnected) zeichne();
  });
  const knoten = el('section', { class: 'profil' }, [
    el('div', { class: 'profil__kopf' }, [
      bildPlatz,
      namensBlock,
    ]),
    aktionen, fehler, eingabe,
  ]);
  zeichne();
  zeichneName();
  return { knoten, ende: () => { abo(); vorschauVerwerfen(); } };
}

// ---------------------------------------------------------------- Spiel-Anzeige (Schalter + Vorschau)
export function aktivitaetAbschnitt() {
  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'konto-spiel' });
  box.checked = chat.ich()?.share_activity !== false;
  const jetzt = el('p', { class: 'verw-hilfe profil__jetzt', 'aria-live': 'polite' });
  const zeigeJetzt = () => {
    const akt = aktivitaet.meine();
    jetzt.hidden = !akt;
    leeren(jetzt);
    if (akt) jetzt.append(icon('spiel'), `${aktivitaet.text(akt)} – ${box.checked ? 'andere sehen das jetzt.' : 'für andere unsichtbar.'}`);
  };
  box.addEventListener('change', async () => {
    const an = box.checked;
    box.disabled = true;
    haptik('tipp');
    try { await chat.einstellungSetzen({ share_activity: an }); haptik('erfolg'); } catch (e) { box.checked = !an; haptik('fehler'); toast(e.message, 'fehler'); }
    box.disabled = false;
    zeigeJetzt();
  });
  const abo = aktivitaet.beobachten(zeigeJetzt);
  zeigeJetzt();
  const knoten = el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Aktivität' }),
    el('label', { class: 'schalter-zeile', for: 'konto-spiel' }, [
      el('span', { class: 'verw-zeile__text' }, [
        el('strong', { text: 'Spiel anzeigen' }),
        el('small', { text: 'Mit der Desktop-App (kommt später) sehen andere „Spielt …“ neben deinem Namen. Es wird nirgends gespeichert und verschwindet, sobald du aufhörst.' }),
      ]),
      box,
    ]),
    jetzt,
  ]);
  return { knoten, ende: abo };
}

// ---------------------------------------------------------------- Namensschild (Shop 0030, eigenes Bild 0028)
/** Auswahl des Namensschilds: Kein Schild, gekaufte Shop-Schilder, eigenes Bild. Gibt { knoten, ende } zurück. */
export function namensschildAbschnitt() {
  const wahl = el('div', { class: 'schild-wahl', role: 'radiogroup', 'aria-label': 'Namensschild' });
  const hilfe = el('p', { class: 'verw-hilfe' });
  let beschaeftigt = false;
  const zeichne = () => {
    const ich = chat.ich();
    const aura = chat.auraVon(chat.state.meId);
    const aktuell = schildVon(ich)?.key ?? null;
    hilfe.textContent = `Ein animierter Hintergrund hinter deinem Namen. Schilder gibt es im Shop – du hast ${aura} Aura.`;
    const optionen = [{ key: null, name: 'Kein Schild', text: 'Schlichte Zeile', tu: async () => { await chat.shopSchildTragen(null); if (ich?.namensschild) await chat.namensschildSetzen(null); } }];
    for (const a of chat.shop.artikel) {
      if (!chat.shop.gekauft.has(a.id) || chat.shopArt(a) !== 'schild') continue;
      optionen.push({ key: `shop:${a.id}`, name: a.name, text: a.beschreibung || 'Aus dem Shop', pfad: a.pfad, tu: () => chat.shopSchildTragen(a.id) });
    }
    if (ich?.namensschild_bild) {
      optionen.push({ key: `eigen:${ich.namensschild_bild}`, name: EIGEN.name, text: 'Selbst hochgeladen', pfad: ich.namensschild_bild,
        tu: async () => { if (ich.namensschild_artikel) await chat.shopSchildTragen(null); await chat.namensschildSetzen('eigen'); } });
    }
    leeren(wahl);
    for (const o of optionen) {
      const an = aktuell === o.key;
      wahl.append(el('button', {
        class: 'schild-wahl__knopf', type: 'button', role: 'radio', 'aria-checked': String(an), 'aria-label': o.name,
        onclick: async () => {
          if (beschaeftigt || an) return;
          beschaeftigt = true;
          haptik('tipp');
          try { await o.tu(); haptik('erfolg'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
          beschaeftigt = false;
          zeichne();
        },
      }, [
        o.pfad ? schildAusPfad(o.pfad) : null,
        el('span', { class: 'schild-wahl__text' }, [el('strong', { text: o.name }), el('small', { text: o.text })]),
        an && el('span', { class: 'schild-wahl__schloss' }, [icon('haken')]),
      ].filter(Boolean)));
    }
  };

  const zumShop = el('button', { class: 'btn btn--voll', type: 'button', onclick: (e) => {
    haptik('tipp');
    // Konto-Blatt schließen (Klick auf den Schleier) und den Shop öffnen
    const schleier = e.currentTarget.closest('.schleier');
    schleier?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    shopOeffnen();
  } }, [icon('laden'), 'Zum Shop']);

  // Eigenes Bild hochladen (ab 30 Aura, Migration 0028/0047)
  const datei = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,video/webm', hidden: true });
  const hochladen = el('button', { class: 'btn btn--voll', type: 'button', onclick: () => {
    const aura = chat.auraVon(chat.state.meId);
    if (aura < EIGEN.schwelle) { haptik('fehler'); toast(`Eigene Namensschilder gibt es ab ${EIGEN.schwelle} Aura (du hast ${aura}).`, 'fehler'); return; }
    haptik('tipp');
    datei.click();
  } }, [icon('kamera'), 'Eigenes Namensschild hochladen']);
  datei.addEventListener('change', async () => {
    const f = datei.files?.[0];
    datei.value = '';
    if (!f || beschaeftigt) return;
    beschaeftigt = true;
    hochladen.disabled = true;
    try { await chat.eigenesSchildHochladen(f); if (chat.ich()?.namensschild_artikel) await chat.shopSchildTragen(null); haptik('erfolg'); toast('Namensschild gespeichert.', 'ok'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
    beschaeftigt = false;
    hochladen.disabled = false;
    zeichne();
  });
  const eigenHilfe = el('p', { class: 'verw-hilfe' });
  const zeichneEigen = () => {
    const aura = chat.auraVon(chat.state.meId);
    hochladen.setAttribute('aria-disabled', aura >= EIGEN.schwelle ? 'false' : 'true');
    eigenHilfe.textContent = aura >= EIGEN.schwelle
      ? 'Breites Bild (z. B. 600 × 120), PNG, JPEG, WebP, animiertes GIF oder WebM-Video (ohne Ton), höchstens 3 MB. Alle Mitglieder sehen es – bitte nichts Unpassendes.'
      : `Ab ${EIGEN.schwelle} Aura kannst du ein eigenes Bild hochladen.`;
  };
  const abo = chat.beobachten((art) => { if (art === 'leute' || art === 'aura' || art === 'shop') { zeichne(); zeichneEigen(); } });
  zeichne();
  zeichneEigen();
  const knoten = el('section', { class: 'verw-abschnitt' }, [el('h4', { text: 'Namensschild' }), hilfe, wahl, zumShop, hochladen, eigenHilfe, datei]);
  return { knoten, ende: abo };
}

// ---------------------------------------------------------------- Avatar-Deko (Migration 0039)
// Texte je Art; Profilrahmen und Profildeko (Migration 0048) nutzen dieselbe Auswahl
const DEKO_TEXTE = {
  deko: { titel: 'Avatar-Deko', hilfe: 'Ein Rahmen oder Effekt um dein Profilbild – wie bei Discord. Dekos gibt es im Shop', keine: 'Keine Deko', schlicht: 'Schlichtes Profilbild', shop: 'Dekos im Shop ansehen' },
  rahmen: { titel: 'Profilrahmen', hilfe: 'Ein Rahmen um dein ganzes Profil. Rahmen gibt es im Shop', keine: 'Kein Rahmen', schlicht: 'Schlichte Karte', shop: 'Rahmen im Shop ansehen' },
  effekt: { titel: 'Profildeko', hilfe: 'Läuft einmal ab, wenn jemand dein Profil öffnet. Profildekos gibt es im Shop', keine: 'Keine Profildeko', schlicht: 'Keine Animation', shop: 'Profildekos im Shop ansehen' },
};
/** Auswahl einer Deko (Avatar-Deko, Profilrahmen, Profildeko): Keine oder gekaufte aus dem Shop. Gibt { knoten, ende } zurück. */
export function dekoAbschnitt(art = 'deko') {
  const texte = DEKO_TEXTE[art];
  const knoten = el('section', { class: 'verw-abschnitt' });
  const wahl = el('div', { class: 'schild-wahl deko-wahl', role: 'radiogroup', 'aria-label': texte.titel });
  const hilfe = el('p', { class: 'verw-hilfe' });
  let beschaeftigt = false;
  const zeichne = () => {
    const ich = chat.ich();
    const aura = chat.auraVon(chat.state.meId);
    const aktuell = ich?.[chat.SHOP_ARTEN[art].feld] ?? null;
    hilfe.textContent = `${texte.hilfe} (du hast ${aura} Aura).`;
    const optionen = [{ id: null, name: texte.keine, text: texte.schlicht, artikel: null }];
    for (const a of chat.shop.artikel) if (a.art === art && chat.shop.gekauft.has(a.id)) optionen.push({ id: a.id, name: a.name, text: a.beschreibung || 'Aus dem Shop', artikel: a });
    if (art !== 'deko') knoten.hidden = !chat.shop.artikel.some((a) => a.art === art); // vor Migration 0048 gibt es keine: Abschnitt weglassen
    leeren(wahl);
    for (const o of optionen) {
      const an = aktuell === o.id;
      wahl.append(el('button', {
        class: 'schild-wahl__knopf deko-wahl__knopf', type: 'button', role: 'radio', 'aria-checked': String(an), 'aria-label': o.name,
        onclick: async () => {
          if (beschaeftigt || an) return;
          beschaeftigt = true;
          haptik('tipp');
          try { await chat.shopTragen(art, o.id); haptik('erfolg'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
          beschaeftigt = false;
          zeichne();
        },
      }, [
        art === 'deko' ? dekoVorschau(o.artikel?.pfad) : profilVorschau(o.artikel),
        el('span', { class: 'schild-wahl__text' }, [el('strong', { text: o.name }), el('small', { text: o.text })]),
        an && el('span', { class: 'schild-wahl__schloss' }, [icon('haken')]),
      ].filter(Boolean)));
    }
  };
  const zumShop = el('button', { class: 'btn btn--voll', type: 'button', onclick: (e) => {
    haptik('tipp');
    e.currentTarget.closest('.schleier')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); // Konto-Blatt schließen
    shopOeffnen();
  } }, [icon('laden'), texte.shop]);
  const abo = chat.beobachten((art) => { if (art === 'leute' || art === 'shop') zeichne(); });
  zeichne();
  knoten.append(el('h4', { text: texte.titel }), hilfe, wahl, zumShop);
  return { knoten, ende: abo };
}

// ---------------------------------------------------------------- Admin: Zurücksetzen zum Testen (Migration 0040)
/** Nur für Admins: eigene Shop-Käufe und den eigenen Tag zurückgeben (Aura kommt zurück). Gibt { knoten } zurück. */
export function adminResetAbschnitt() {
  const frage = (titel, text, knopf, tu, ok) => {
    haptik('tipp');
    bestaetigen(titel, text, knopf, async () => {
      try { await tu(); haptik('erfolg'); toast(ok, 'ok'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
    });
  };
  const knoten = el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Nur für Admins: Zurücksetzen' }),
    el('p', { class: 'verw-hilfe', text: 'Zum Testen: Du gibst bei dir selbst etwas zurück und bekommst die Aura wieder. Andere Personen sind nicht betroffen.' }),
    el('button', { class: 'btn btn--voll', type: 'button', onclick: () => {
      const n = chat.shop.gekauft.size;
      frage('Shop-Käufe zurückgeben?', n ? `Du gibst ${n} gekaufte${n === 1 ? 'n Artikel' : ' Artikel'} zurück, die gezahlte Aura kommt zurück. Getragene Schilder und Dekos werden abgelegt.` : 'Du hast gerade nichts gekauft. Getragene Schilder und Dekos werden trotzdem abgelegt.',
        'Zurückgeben', () => chat.adminShopZuruecksetzen(), 'Shop-Käufe zurückgegeben.');
    } }, ['Alle Shop-Käufe zurückgeben']),
    el('button', { class: 'btn btn--voll', type: 'button', onclick: () => frage('Tag zurückgeben?', `Dein Tag wird abgelegt und Tags sind wieder gesperrt. Waren sie freigeschaltet, kommen ${chat.TAG_PREIS} Aura zurück.`,
      'Zurückgeben', () => chat.adminTagZuruecksetzen(), 'Tag zurückgegeben.') }, ['Tag zurückgeben']),
  ]);
  return { knoten };
}
