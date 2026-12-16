// Oberfläche der Sprachkanäle (Schritt 10): Teilnehmerliste in der Seitenleiste, Sprachraum-Ansicht mit Knöpfen
// (Mikrofon, Ton, Verlassen), Leiste „Verbunden mit #Kanal“ in jeder Ansicht und Personen-Blatt (Lautstärke, Moderation).
// Die Technik (WebRTC, Presence) steckt in sprachraum.js; hier wird nur gezeichnet.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import * as raum from './sprachraum.js';
import { avatarKnoten } from './avatar.js';
import { icon, kanalIcon } from './icons.js';
import { blatt } from './ui.js';
import { mitgliederKnopf } from './ui-status.js';
import { profilOeffnen } from './ui-profil-ansicht.js';
import { append, el, haptik, leeren, toast } from './util.js';

const hm = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const MOD_STUMM_MIN = 10;
const MOD_RAUS_MIN = 5;

/** Zweite Zeile/Beschriftung einer Person im Raum (für Screenreader und Tooltip). */
function beschreibung(t) {
  const teile = [t.name];
  if (t.ich) teile.push('du');
  if (t.spricht) teile.push('spricht');
  if (t.teilt) teile.push('teilt den Bildschirm');
  if (t.taub) teile.push('hört nichts');
  else if (t.stumm) teile.push('stummgeschaltet');
  if (!t.ich && t.verbindung && t.verbindung !== 'ok') teile.push(t.verbindung === 'schwach' ? 'schwache Verbindung' : t.verbindung === 'getrennt' ? 'getrennt' : 'verbindet');
  return teile.join(', ');
}
const statusSymbol = (t) => (t.taub ? icon('kopfhoererAus') : t.stumm ? icon('mikroAus') : null);

/**
 * Sprachoberfläche für die Chat-Hülle: hängt die Leiste „Verbunden mit …“ ein und hält alle Teilnehmerlisten aktuell.
 * @param {HTMLElement} huelle  Wurzel des Chats (`.huelle-chat`)
 * @returns {{ ansicht: (wurzel: HTMLElement, kanal: object) => () => void, liste: (kanalId: string) => HTMLElement, aktualisieren: () => void, ende: () => void }}
 */
export function sprachOberflaeche(huelle) {
  let offen = null; // geöffnete Sprachraum-Ansicht { kanalId, aktualisieren(), spricht() }

  // ---------------------------------------------------------------- Leiste „Verbunden mit #Kanal“
  const leisteText = el('a', { class: 'voice-leiste__text', href: '#/' });
  const mikroKnopf = el('button', { class: 'voice-leiste__knopf', type: 'button', onclick: () => { haptik('tipp'); raum.stummUmschalten(); } });
  const tonKnopf = el('button', { class: 'voice-leiste__knopf', type: 'button', onclick: () => { haptik('tipp'); raum.taubUmschalten(); } });
  const auflegen = el('button', {
    class: 'voice-leiste__knopf voice-leiste__knopf--aus', type: 'button', 'aria-label': 'Sprachkanal verlassen', title: 'Verlassen',
    onclick: () => { haptik('tipp'); raum.verlassen(); },
  }, [icon('auflegen')]);
  const leiste = el('div', { class: 'voice-leiste', role: 'region', 'aria-label': 'Sprachkanal', hidden: true }, [
    el('span', { class: 'voice-leiste__punkt', 'aria-hidden': 'true' }), leisteText,
    el('div', { class: 'voice-leiste__knoepfe' }, [mikroKnopf, tonKnopf, auflegen]),
  ]);
  huelle.prepend(leiste);

  function leisteZeichnen() {
    const z = raum.zustand();
    const k = z.kanalId ? chat.kanalNachId(z.kanalId) : null;
    const an = z.status !== 'aus' && !!k;
    leiste.hidden = !an;
    huelle.classList.toggle('huelle-chat--voice', an);
    leiste.classList.toggle('voice-leiste--verbindet', z.status === 'verbindet');
    if (!an) return;
    leeren(leisteText).append(
      el('strong', { text: z.status === 'verbindet' ? 'Verbinde …' : `Verbunden: ${k.name}` }),
      el('small', { text: `${raum.anzahl(k.id)} im Raum` }),
    );
    leisteText.href = `#/k/${encodeURIComponent(k.name)}`;
    leisteText.setAttribute('aria-label', `Zum Sprachkanal ${k.name}`);
    const mikroAus = !z.mikroAn;
    leeren(mikroKnopf).append(icon(mikroAus ? 'mikroAus' : 'mikro'));
    mikroKnopf.setAttribute('aria-label', z.gesperrtStumm ? 'Von der Moderation stummgeschaltet' : mikroAus && !z.taub ? 'Mikrofon einschalten' : 'Mikrofon ausschalten');
    mikroKnopf.setAttribute('aria-pressed', String(mikroAus));
    mikroKnopf.disabled = z.status !== 'verbunden' || z.gesperrtStumm;
    mikroKnopf.classList.toggle('voice-leiste__knopf--an', mikroAus);
    leeren(tonKnopf).append(icon(z.taub ? 'kopfhoererAus' : 'kopfhoerer'));
    tonKnopf.setAttribute('aria-label', z.taub ? 'Ton einschalten' : 'Ton ausschalten (Taub)');
    tonKnopf.setAttribute('aria-pressed', String(z.taub));
    tonKnopf.disabled = z.status !== 'verbunden';
    tonKnopf.classList.toggle('voice-leiste__knopf--an', z.taub);
  }

  // ---------------------------------------------------------------- Teilnehmer unter dem Kanal (Seitenleiste)
  function liste(kanalId) {
    const ul = el('ul', { class: 'kanal__sprecher', 'data-kanal': kanalId, 'aria-label': 'Im Raum' });
    listeFuellen(ul);
    return ul;
  }
  function listeFuellen(ul) {
    const t = raum.teilnehmer(ul.dataset.kanal);
    leeren(ul);
    ul.hidden = t.length === 0;
    for (const p of t) {
      ul.append(el('li', { class: `sprecher${p.spricht ? ' sprecher--spricht' : ''}`, 'data-pid': p.id, 'aria-label': beschreibung(p) }, [
        avatarKnoten(p.id, p.name, { klasse: 'avatar--faden sprecher__avatar' }),
        el('span', { class: 'sprecher__name', text: p.name }),
        p.teilt && el('span', { class: 'sprecher__live', 'aria-hidden': 'true' }, [icon('bildschirm')]),
        statusSymbol(p) && el('span', { class: 'sprecher__symbol', 'aria-hidden': 'true' }, [statusSymbol(p)]),
      ]));
    }
  }
  const listenAktualisieren = () => huelle.querySelectorAll('.kanal__sprecher').forEach(listeFuellen);
  const ringe = () => {
    for (const ul of huelle.querySelectorAll('.kanal__sprecher')) {
      const t = new Map(raum.teilnehmer(ul.dataset.kanal).map((p) => [p.id, p]));
      for (const li of ul.querySelectorAll('.sprecher')) li.classList.toggle('sprecher--spricht', !!t.get(li.dataset.pid)?.spricht);
    }
  };

  // ---------------------------------------------------------------- Sprachraum-Ansicht
  function ansicht(wurzel, kanal) {
    const buehne = el('section', { class: 'buehne', hidden: true, 'aria-label': 'Geteilter Bildschirm' });
    const kartenListe = el('ul', { class: 'sprachraum__karten', 'aria-label': 'Im Raum' });
    const leer = el('p', { class: 'sprachraum__leer' });
    const fehler = el('div', { class: 'meldung meldung--fehler sprachraum__fehler', role: 'alert', hidden: true });
    const ansage = el('p', { class: 'nur-vorlesen', role: 'status', 'aria-live': 'polite' });
    const steuerung = el('div', { class: 'sprachraum__steuerung' });
    const hinweise = el('div', { class: 'sprachraum__hinweise' });
    const kopf = el('header', { class: 'leiste leiste--chat' }, [
      el('a', { class: 'zurueck', href: '#/', 'aria-label': 'Zurück zu den Kanälen', onclick: () => haptik('tipp') }, [icon('zurueck')]),
      el('div', { class: 'chat-kopf__text' }, [
        el('h2', { class: 'chat-kopf__name' }, [kanalIcon(kanal), kanal.name]),
        kanal.topic && el('p', { class: 'chat-kopf__thema', text: kanal.topic }),
      ]),
      mitgliederKnopf(),
    ]);
    const wuerzel = el('div', { class: 'chat ansicht sprachraum' }, [
      kopf,
      el('div', { class: 'sprachraum__inhalt' }, [buehne, kartenListe, leer, fehler, ansage, steuerung, hinweise]),
    ]);
    leeren(wurzel).append(wuerzel);

    const karten = new Map(); // Personen-ID → <li>
    let vorher = null;       // zuletzt gesehene Personen (für die Ansage „… ist beigetreten“)

    function karte(t) {
      let li = karten.get(t.id);
      if (!li) {
        const knopf = el('button', { class: 'raumkarte__knopf', type: 'button', onclick: () => { haptik('tipp'); personBlatt(kanal.id, t.id); } });
        li = el('li', { class: 'raumkarte', 'data-pid': t.id }, [knopf]);
        karten.set(t.id, li);
        knopf.append(
          avatarKnoten(t.id, t.name, { klasse: 'avatar--gross raumkarte__avatar' }),
          el('span', { class: 'raumkarte__name' }), el('span', { class: 'raumkarte__symbol', 'aria-hidden': 'true' }), el('span', { class: 'raumkarte__zustand' }),
        );
      }
      const knopf = li.firstChild;
      li.classList.toggle('raumkarte--spricht', t.spricht);
      li.classList.toggle('raumkarte--stumm', t.stumm);
      knopf.setAttribute('aria-label', `${beschreibung(t)}. Optionen öffnen`);
      knopf.querySelector('.raumkarte__name').textContent = t.ich ? `${t.name} (du)` : t.name;
      const sym = knopf.querySelector('.raumkarte__symbol');
      leeren(sym);
      const s = statusSymbol(t);
      if (s) sym.append(s);
      sym.hidden = !s;
      const z = knopf.querySelector('.raumkarte__zustand');
      z.textContent = !t.ich && t.verbindung && t.verbindung !== 'ok' ? (t.verbindung === 'getrennt' ? 'getrennt' : t.verbindung === 'schwach' ? 'schwache Verbindung' : 'verbindet …') : '';
      z.hidden = !z.textContent;
      return li;
    }

    function zeichneKarten() {
      const t = raum.teilnehmer(kanal.id);
      const ids = new Set(t.map((p) => p.id));
      for (const [id, li] of karten) if (!ids.has(id)) { li.remove(); karten.delete(id); }
      const knoten = t.map(karte);
      const reihenfolge = [...kartenListe.children];
      if (knoten.length !== reihenfolge.length || knoten.some((n, i) => n !== reihenfolge[i])) kartenListe.append(...knoten);
      kartenListe.hidden = t.length === 0;
      leer.hidden = t.length > 0;
      leer.textContent = 'Noch niemand im Raum. Tritt bei und sag Hallo!';
      // Ansage für Screenreader: wer ist gekommen/gegangen?
      if (vorher) {
        const neu = t.filter((p) => !vorher.has(p.id) && !p.ich).map((p) => p.name);
        const weg = [...vorher].filter((id) => !ids.has(id)).map((id) => chat.person(id)?.display_name).filter(Boolean);
        const sagt = [...neu.map((n) => `${n} ist beigetreten`), ...weg.map((n) => `${n} hat den Raum verlassen`)].join('. ');
        if (sagt) ansage.textContent = sagt;
      }
      vorher = ids;
    }

    let buehneVon = null; // Person, deren Bildschirm gerade gezeigt wird
    function zeichneBuehne() {
      const b = raum.bildschirm(kanal.id);
      buehne.hidden = !b;
      if (!b) { leeren(buehne); buehneVon = null; return; }
      if (buehneVon !== b.id) {
        buehneVon = b.id;
        const video = el('video', { class: 'buehne__video', autoplay: true, muted: true, playsinline: true, 'aria-label': b.ich ? 'Dein geteilter Bildschirm' : `Bildschirm von ${b.name}` });
        video.muted = true;
        leeren(buehne).append(
          video,
          el('div', { class: 'buehne__leiste' }, [
            el('span', { class: 'buehne__text' }, [icon('bildschirm'), b.ich ? 'Du teilst deinen Bildschirm' : `${b.name} teilt den Bildschirm`]),
            el('button', {
              class: 'btn buehne__voll', type: 'button', 'aria-label': 'Vollbild', title: 'Vollbild',
              onclick: () => { haptik('tipp'); (video.requestFullscreen ?? video.webkitRequestFullscreen)?.call(video); },
            }, ['Vollbild']),
          ]),
        );
      }
      const video = buehne.querySelector('video');
      if (video.srcObject !== (b.strom ?? null)) { video.srcObject = b.strom ?? null; video.play?.().catch(() => {}); }
      buehne.classList.toggle('buehne--wartet', !b.strom);
    }

    function fehlerZeigen(text) {
      fehler.textContent = text ?? '';
      fehler.hidden = !text;
    }

    function rundKnopf(symbol, text, { an = false, gefahr = false, deaktiviert = false, druck = null, onclick }) {
      const b = el('button', {
        class: `sprach-knopf${an ? ' sprach-knopf--an' : ''}${gefahr ? ' sprach-knopf--gefahr' : ''}`, type: 'button', disabled: deaktiviert,
        'aria-label': text, ...(druck == null ? {} : { 'aria-pressed': String(druck) }), onclick,
      }, [icon(symbol), el('span', { class: 'sprach-knopf__text', 'aria-hidden': 'true', text })]);
      return b;
    }

    function zeichneSteuerung() {
      const z = raum.zustand();
      const hier = z.kanalId === kanal.id && z.status !== 'aus';
      leeren(steuerung);
      if (hier) {
        const sperreBis = raum.sperreBis(kanal.id, chat.state.meId, 'stumm');
        append(steuerung, [
          rundKnopf(z.mikroAn ? 'mikro' : 'mikroAus', z.gesperrtStumm ? 'Stumm (Moderation)' : z.mikroAn ? 'Mikrofon' : 'Stumm', {
            an: !z.mikroAn, druck: !z.mikroAn, deaktiviert: z.status !== 'verbunden' || z.gesperrtStumm,
            onclick: () => { haptik('tipp'); raum.stummUmschalten(); },
          }),
          rundKnopf(z.taub ? 'kopfhoererAus' : 'kopfhoerer', z.taub ? 'Taub' : 'Ton', {
            an: z.taub, druck: z.taub, deaktiviert: z.status !== 'verbunden',
            onclick: () => { haptik('tipp'); raum.taubUmschalten(); },
          }),
          raum.bildschirmMoeglich() && rundKnopf('bildschirm', z.teilt ? 'Beenden' : 'Bildschirm', {
            an: z.teilt, druck: z.teilt, deaktiviert: z.status !== 'verbunden',
            onclick: async () => {
              haptik('tipp'); fehlerZeigen('');
              if (z.teilt) { raum.bildschirmBeenden(); return; }
              try { await raum.bildschirmTeilen(); } catch (e) { haptik('fehler'); fehlerZeigen(e.message); }
            },
          }),
          rundKnopf('auflegen', 'Verlassen', { gefahr: true, onclick: () => { haptik('tipp'); raum.verlassen(); } }),
        ]);
        if (z.status === 'verbindet') steuerung.append(el('p', { class: 'hinweis', role: 'status', text: 'Verbinde …' }));
        if (z.gesperrtStumm) steuerung.append(el('p', { class: 'hinweis', text: `Die Moderation hat dich stummgeschaltet${sperreBis ? ` (bis ${hm(sperreBis)})` : ''}.` }));
        return;
      }
      const darf = raum.darfBeitreten(chat.kanalNachId(kanal.id) ?? kanal);
      const voll = raum.anzahl(kanal.id) >= raum.MAX_RAUM;
      const knopf = el('button', {
        class: 'btn btn--primaer btn--gross sprachraum__beitreten', type: 'button', disabled: !darf || voll || z.status === 'verbindet',
        onclick: async () => {
          haptik('tipp'); fehlerZeigen('');
          knopf.disabled = true;
          try { await raum.beitreten(kanal.id); haptik('erfolg'); } catch (e) { haptik('fehler'); fehlerZeigen(e.message); }
          zeichneSteuerung();
        },
      }, [icon('lautsprecher'), z.kanalId && z.kanalId !== kanal.id ? 'Hierher wechseln' : 'Beitreten']);
      steuerung.append(knopf);
      if (!darf) steuerung.append(el('p', { class: 'hinweis', text: chat.stummBis() ? 'Du bist stummgeschaltet und darfst hier nicht sprechen.' : 'Du darfst in diesem Kanal nicht sprechen.' }));
      else if (voll) steuerung.append(el('p', { class: 'hinweis', text: `Der Raum ist voll (höchstens ${raum.MAX_RAUM} Personen).` }));
    }

    function zeichneHinweise() {
      append(leeren(hinweise), [
        el('p', { class: 'hinweis', text: 'Hier wird nichts aufgenommen. Die Stimmen laufen direkt zwischen den Geräten – dabei sehen die anderen im Raum deine IP-Adresse (so funktioniert WebRTC).' }),
        matchMedia('(pointer: coarse)').matches && el('p', { class: 'hinweis', text: 'Handy: Lass die App geöffnet, sonst stoppt das Mikrofon im Hintergrund oft. Auf dem iPhone klappt es am besten als App vom Home-Bildschirm.' }),
      ]);
    }

    const alles = () => { zeichneKarten(); zeichneBuehne(); zeichneSteuerung(); };
    zeichneHinweise();
    alles();
    const fehlerHoerer = raum.beobachten((art, d) => { if (art === 'fehler') fehlerZeigen(d); });
    const eigen = { kanalId: kanal.id, aktualisieren: alles, spricht: () => {
      for (const t of raum.teilnehmer(kanal.id)) karten.get(t.id)?.classList.toggle('raumkarte--spricht', t.spricht);
    } };
    offen = eigen;
    return () => { fehlerHoerer(); if (offen === eigen) offen = null; };
  }

  // ---------------------------------------------------------------- Personen-Blatt (Lautstärke, Profil, Moderation)
  function personBlatt(kanalId, id) {
    const t = raum.teilnehmer(kanalId).find((p) => p.id === id);
    const p = chat.person(id);
    if (!t || !p) return;
    const inhalt = [el('h2', { text: t.ich ? `${t.name} (du)` : t.name })];
    if (!t.ich) {
      const regler = el('input', {
        class: 'bereich', type: 'range', min: 0, max: 100, step: 5, id: 'sprach-vol', value: String(Math.round(raum.lautstaerkeVon(id) * 100)),
        'aria-valuetext': `${Math.round(raum.lautstaerkeVon(id) * 100)} Prozent`,
      });
      regler.addEventListener('input', () => {
        raum.lautstaerkeSetzen(id, Number(regler.value) / 100);
        regler.setAttribute('aria-valuetext', `${regler.value} Prozent`);
      });
      inhalt.push(
        el('label', { class: 'verw-label', for: 'sprach-vol', text: 'Lautstärke von dieser Person (nur für dich)' }), regler,
        el('p', { class: 'hinweis', text: 'Auf iPhones lässt sich die Lautstärke einzelner Personen nicht ändern; dort gilt die Lautstärke des Geräts.' }),
      );
    }
    let zu;
    const knopf = (symbol, text, tu, gefahr = false) => el('button', {
      class: `btn btn--voll btn--links${gefahr ? ' btn--gefahr' : ''}`, type: 'button',
      onclick: async () => { try { await tu(); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); } },
    }, [el('span', { class: 'kachel', 'aria-hidden': 'true' }, [icon(symbol)]), text]);
    inhalt.push(knopf('personen', 'Profil ansehen', () => { zu(); profilOeffnen(id); }));
    if (raum.darfModerieren(p)) {
      const stumm = raum.sperreAktiv(kanalId, id, 'stumm');
      inhalt.push(
        knopf(stumm ? 'mikro' : 'mikroAus', stumm ? 'Stummschaltung aufheben' : `Stummschalten (${MOD_STUMM_MIN} Min.)`, async () => {
          await raum.moderieren(kanalId, id, 'stumm', stumm ? 0 : MOD_STUMM_MIN);
          haptik('erfolg'); toast(stumm ? `${t.name} darf wieder sprechen.` : `${t.name} ist stummgeschaltet.`, 'ok'); zu();
        }),
        knopf('schliessen', `Aus dem Raum entfernen (${MOD_RAUS_MIN} Min.)`, async () => {
          await raum.moderieren(kanalId, id, 'raus', MOD_RAUS_MIN);
          haptik('erfolg'); toast(`${t.name} wurde aus dem Raum entfernt.`, 'ok'); zu();
        }, true),
      );
    }
    inhalt.push(el('button', { class: 'btn btn--voll', type: 'button', text: 'Schließen', onclick: () => zu() }));
    zu = blatt(inhalt);
  }

  // ---------------------------------------------------------------- Ereignisse
  const ab = raum.beobachten((art) => {
    if (art === 'spricht') { ringe(); offen?.spricht(); return; }
    if (art === 'entfernt') { haptik('fehler'); toast('Die Moderation hat dich aus dem Raum entfernt.', 'fehler'); }
    leisteZeichnen();
    if (art === 'leute' || art === 'raum' || art === 'entfernt') { listenAktualisieren(); offen?.aktualisieren(); }
  });
  const abChat = chat.beobachten((art) => { if (art === 'kanaele' || art === 'leute') { leisteZeichnen(); listenAktualisieren(); offen?.aktualisieren(); } });
  leisteZeichnen();

  return {
    ansicht, liste,
    aktualisieren() { leisteZeichnen(); listenAktualisieren(); },
    ende() { ab(); abChat(); leiste.remove(); huelle.classList.remove('huelle-chat--voice'); offen = null; },
  };
}
