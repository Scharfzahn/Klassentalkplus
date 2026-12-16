// Sprachnachrichten – Oberfläche: Aufnahmeleiste im Eingabebereich und der Player in der Nachrichtenblase.
// Der Player-Zustand (Position, läuft, Tempo) gehört zur Nachricht, nicht zum DOM: Der Verlauf wird bei jedem
// Ereignis neu gezeichnet, die Wiedergabe läuft dabei weiter.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import * as sprache from './sprache.js';
import { icon } from './icons.js';
import { append, el, haptik, leeren, toast } from './util.js';

export const sprachText = (m) => `Sprachnachricht (${sprache.mmss(Math.round((m.duration_ms ?? 0) / 1000) * 1000)})`;

// ================================================================ Aufnahme
const PEGEL_BALKEN = 28;

/**
 * Mikrofonknopf + Aufnahmeleiste für den Eingabebereich.
 * opt: { kanal(), feld, sendeKnopf, fuss, antwortId(), modusArt(), beiGesendet() }
 * Rückgabe: { mikro, leiste, aktualisieren(), beenden() }
 */
export function spracheEingabe({ kanal, feld, sendeKnopf, fuss, antwortId, modusArt, beiGesendet, anhangDa = () => false }) {
  let zustand = 'ruhe';       // ruhe | startet | aufnahme | fertig | sendet | fehler
  let a = null;               // laufende Aufnahme
  let ergebnis = null;        // fertige Aufnahme (wartet aufs Senden oder Wiederholen)
  let fehlerText = '';
  let tot = false;            // Chat wurde geschlossen
  let refs = {};

  const mikro = el('button', { class: 'sende sende--mikro', type: 'button', 'aria-label': 'Sprachnachricht aufnehmen', onclick: () => starten() }, [icon('mikro')]);
  const leiste = el('div', { class: 'aufnahme', role: 'group', 'aria-label': 'Sprachaufnahme', hidden: true });
  const hinweis = el('div', { class: 'nur-vorlesen', role: 'status', 'aria-live': 'polite' });
  leiste.append(hinweis);

  /** Mikrofon statt Senden, solange das Eingabefeld leer ist (wie bei Messengern). */
  function aktualisieren() {
    const mikroDa = !feld.value.trim() && modusArt() !== 'bearbeiten' && !anhangDa();
    mikro.hidden = !mikroDa;
    sendeKnopf.hidden = mikroDa;
  }

  function zeigeLeiste(an) {
    leiste.hidden = !an;
    fuss.classList.toggle('eingabe--aufnahme', an);
  }

  function knopf(klasse, symbol, label, fn, extra = {}) {
    return el('button', { class: `aufnahme__knopf ${klasse}`, type: 'button', 'aria-label': label, title: label, onclick: fn, ...extra }, [icon(symbol)]);
  }

  function zeichne() {
    for (const k of [...leiste.children]) if (k !== hinweis) k.remove();
    refs = {};
    if (zustand === 'ruhe' || zustand === 'startet') { zeigeLeiste(false); return; }
    zeigeLeiste(true);
    leiste.classList.remove('aufnahme--neu');
    void leiste.offsetWidth; // Einblend-Animation neu starten
    leiste.classList.add('aufnahme--neu');
    leiste.classList.toggle('aufnahme--fehler', zustand === 'fehler');
    if (zustand === 'aufnahme' || zustand === 'fertig') {
      const zeitEl = el('span', { class: 'aufnahme__zeit', text: sprache.mmss(a?.zeit() ?? ergebnis?.dauerMs ?? 0) });
      refs.zeit = zeitEl;
      append(leiste, [
        knopf('aufnahme__knopf--weg', 'loeschen', 'Aufnahme verwerfen', verwerfen),
        el('div', { class: 'aufnahme__mitte' }, [
          el('span', { class: 'aufnahme__punkt', 'aria-hidden': 'true' }),
          zeitEl,
          zustand === 'aufnahme'
            ? (refs.pegel = el('div', { class: 'pegel', 'aria-hidden': 'true' }, Array.from({ length: PEGEL_BALKEN }, () => el('span', { class: 'pegel__balken' }))))
            : el('span', { class: 'aufnahme__text', text: 'Zeitlimit erreicht' }),
        ]),
        zustand === 'aufnahme' && (refs.pause = knopf('aufnahme__knopf--pause', 'pause', 'Pausieren', pausenUmschalten)),
        knopf('aufnahme__knopf--senden', 'senden', 'Aufnahme senden', senden),
      ]);
      if (refs.pause) leiste.classList.toggle('aufnahme--pause', !!a?.pausiert());
    } else if (zustand === 'sendet') {
      leiste.append(el('div', { class: 'aufnahme__mitte aufnahme__mitte--sendet' }, [el('div', { class: 'kringel kringel--klein' }), el('span', { text: 'Wird gesendet …' })]));
    } else if (zustand === 'fehler') {
      leiste.append(
        el('span', { class: 'aufnahme__text aufnahme__text--fehler', role: 'alert', text: fehlerText }),
        el('button', { class: 'btn btn--primaer aufnahme__btn', type: 'button', text: 'Wiederholen', onclick: senden }),
        el('button', { class: 'btn aufnahme__btn', type: 'button', text: 'Verwerfen', onclick: verwerfen }),
      );
    }
  }

  async function starten() {
    if (zustand !== 'ruhe') return;
    if (!chat.darfSchreiben(kanal())) { toast('Du darfst hier nicht schreiben.', 'fehler'); return; }
    zustand = 'startet';
    mikro.disabled = true;
    let neu;
    try {
      neu = await sprache.aufnahmeStarten({
        beiPegel: pegel,
        beiZeit: (ms) => { if (refs.zeit) refs.zeit.textContent = sprache.mmss(ms); },
        beiWarnung: () => {
          leiste.classList.add('aufnahme--warnung');
          hinweis.textContent = 'Noch 30 Sekunden, dann stoppt die Aufnahme.';
          toast('Noch 30 Sekunden – dann stoppt die Aufnahme.');
          haptik('fehler');
        },
        beiLimit: limit,
      });
    } catch (e) {
      zustand = 'ruhe';
      mikro.disabled = false;
      haptik('fehler');
      toast(e.message, 'fehler');
      return;
    }
    mikro.disabled = false;
    if (tot) { neu.abbrechen(); zustand = 'ruhe'; return; }
    a = neu;
    zustand = 'aufnahme';
    hinweis.textContent = 'Aufnahme läuft.';
    haptik('tipp');
    zeichne();
    leiste.querySelector('.aufnahme__knopf--senden')?.focus();
  }

  function pegel(wert) {
    const balken = refs.pegel?.children;
    if (!balken) return;
    // Der Pegel wandert von rechts nach links durch die Leiste
    for (let i = 0; i < balken.length - 1; i++) balken[i].style.setProperty('--h', balken[i + 1].style.getPropertyValue('--h') || '8');
    balken[balken.length - 1].style.setProperty('--h', String(Math.round(8 + Math.min(1, wert * 4) * 92)));
  }

  function pausenUmschalten() {
    if (!a) return;
    haptik('tipp');
    if (a.pausiert()) { a.weiter(); hinweis.textContent = 'Aufnahme läuft weiter.'; } else { a.pause(); hinweis.textContent = 'Aufnahme pausiert.'; }
    const p = a.pausiert();
    leiste.classList.toggle('aufnahme--pause', p);
    leeren(refs.pause).append(icon(p ? 'aufnahme' : 'pause'));
    refs.pause.setAttribute('aria-label', p ? 'Aufnahme fortsetzen' : 'Pausieren');
    refs.pause.title = p ? 'Aufnahme fortsetzen' : 'Pausieren';
  }

  async function limit() {
    if (zustand !== 'aufnahme') return;
    try { ergebnis = await a.beenden(); } catch { /* Fehler zeigt das Senden */ }
    zustand = 'fertig';
    hinweis.textContent = 'Zeitlimit von 10 Minuten erreicht. Du kannst die Aufnahme jetzt senden.';
    haptik('erfolg');
    toast('Zeitlimit von 10 Minuten erreicht – sende die Aufnahme oder verwirf sie.');
    zeichne();
  }

  function ruhe() {
    a = null;
    ergebnis = null;
    zustand = 'ruhe';
    zeichne();
    aktualisieren();
  }

  function verwerfen() {
    haptik('tipp');
    a?.abbrechen();
    ruhe();
    hinweis.textContent = 'Aufnahme verworfen.';
    if (!mikro.hidden) mikro.focus();
  }

  async function senden() {
    if (zustand !== 'aufnahme' && zustand !== 'fertig' && zustand !== 'fehler') return;
    const vorher = zustand;
    zustand = 'sendet';
    zeichne();
    try {
      if (vorher !== 'fehler' && !ergebnis) ergebnis = await a.beenden();
    } catch {
      fehlerAnzeigen('Die Aufnahme konnte nicht abgeschlossen werden.');
      return;
    }
    if (!ergebnis || ergebnis.dauerMs < sprache.MIN_MS) {
      toast('Zu kurz – halte die Aufnahme mindestens eine Sekunde.', 'fehler');
      haptik('fehler');
      ruhe();
      return;
    }
    try {
      await sprache.hochladenUndSenden(kanal().id, ergebnis, antwortId());
    } catch (e) {
      if (tot) return;
      fehlerAnzeigen(e.message);
      return;
    }
    if (tot) return;
    haptik('erfolg');
    ruhe();
    beiGesendet();
  }

  function fehlerAnzeigen(text) {
    haptik('fehler');
    fehlerText = text;
    zustand = 'fehler';
    zeichne();
  }

  const beiVerlassen = () => { if (a) a.abbrechen(); };
  addEventListener('pagehide', beiVerlassen);

  return {
    mikro,
    leiste,
    aktualisieren,
    /** Chat wird geschlossen: Aufnahme verwerfen, Mikrofon freigeben. */
    beenden() {
      tot = true;
      removeEventListener('pagehide', beiVerlassen);
      if (a && (zustand === 'aufnahme' || zustand === 'fertig')) toast('Aufnahme verworfen.');
      a?.abbrechen();
      a = null;
    },
  };
}

// ================================================================ Player
const TEMPI = [1, 1.5, 2];
const tempoText = (t) => `${String(t).replace('.', ',')}×`;
const spieler = new Map();  // Nachrichten-ID → Zustand
let aktuell = null;         // Zustand der Nachricht, die gerade läuft (nur eine gleichzeitig)
let tempo = 1;              // gilt für die ganze Sitzung

function zustandFuer(msg) {
  let z = spieler.get(msg.id);
  if (!z) {
    z = { id: msg.id, pfad: msg.attachment_path, dauer: msg.duration_ms ?? 0, audio: null, laedt: false, fehler: null, spielt: false, offen: null, raf: 0, ansicht: null };
    spieler.set(msg.id, z);
  }
  z.pfad = msg.attachment_path ?? z.pfad;
  return z;
}

const position = (z) => Math.max(0, Math.min(z.dauer, z.audio ? z.audio.currentTime * 1000 : (z.offen ?? 0)));

function balkenAus(welle) {
  const w = Array.isArray(welle) ? welle.map(Number).filter((v) => Number.isFinite(v)) : [];
  if (!w.length) return Array.from({ length: 40 }, (_, i) => 18 + ((i * 37) % 11)); // keine Daten: gleichmäßige Balken
  const n = Math.min(64, w.length);
  return Array.from({ length: n }, (_, i) => {
    const von = Math.floor((i * w.length) / n);
    const bis = Math.max(von + 1, Math.floor(((i + 1) * w.length) / n));
    return Math.max(...w.slice(von, bis));
  });
}

function zeichneSpieler(z, erstes = false) {
  const v = z.ansicht;
  if (!v || (!erstes && !v.wurzel.isConnected)) return;
  const pos = position(z);
  const anteil = z.dauer ? Math.min(1, pos / z.dauer) : 0;
  const an = Math.floor(anteil * v.balken.length + 0.0001);
  if (an !== v.an) {
    v.balken.forEach((b, i) => b.classList.toggle('sprache__balken--an', i < an));
    v.an = an;
  }
  const label = z.laedt ? 'Lädt …' : z.spielt ? 'Pausieren' : 'Abspielen';
  v.knopf.setAttribute('aria-label', label);
  const knopfIcon = z.laedt ? '' : z.spielt ? 'pause' : 'play';
  if (v.knopfIcon !== knopfIcon) { // nur bei Wechsel neu zeichnen (läuft sonst bei jedem Bild)
    v.knopfIcon = knopfIcon;
    leeren(v.knopf);
    if (knopfIcon) v.knopf.append(icon(knopfIcon));
  }
  v.knopf.classList.toggle('sprache__knopf--laedt', z.laedt);
  v.knopf.setAttribute('aria-busy', String(z.laedt));
  v.zeit.textContent = z.fehler ? z.fehler : (pos > 0 || z.spielt) ? `−${sprache.mmss(Math.ceil((z.dauer - pos) / 1000) * 1000)}` : sprache.mmss(Math.round(z.dauer / 1000) * 1000);
  v.zeit.classList.toggle('sprache__zeit--fehler', !!z.fehler);
  if (z.fehler) v.zeit.setAttribute('role', 'alert'); else v.zeit.removeAttribute('role');
  v.welle.setAttribute('aria-valuenow', String(Math.round(pos / 1000)));
  v.welle.setAttribute('aria-valuetext', `${sprache.mmss(pos)} von ${sprache.mmss(z.dauer)}`);
  v.tempo.textContent = tempoText(tempo);
  v.tempo.setAttribute('aria-label', `Geschwindigkeit ändern, aktuell ${tempoText(tempo)}`);
}

function schleife(z) {
  cancelAnimationFrame(z.raf);
  const f = () => { if (!z.spielt) return; zeichneSpieler(z); z.raf = requestAnimationFrame(f); };
  z.raf = requestAnimationFrame(f);
}

function mediaSession(z) {
  if (!('mediaSession' in navigator)) return;
  try {
    const m = chat.state.index.get(z.id);
    const k = m && chat.kanalNachId(m.channel_id);
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Sprachnachricht', artist: m?.author_id ? (chat.person(m.author_id)?.display_name ?? '') : '', album: k ? `#${k.name}` : 'KlassenTalk+' });
    navigator.mediaSession.setActionHandler('play', () => abspielen(z));
    navigator.mediaSession.setActionHandler('pause', () => pausieren(z));
    navigator.mediaSession.setActionHandler('seekbackward', () => springe(z, position(z) - 10_000));
    navigator.mediaSession.setActionHandler('seekforward', () => springe(z, position(z) + 10_000));
  } catch { /* nicht überall verfügbar */ }
}

function pausieren(z) {
  z.audio?.pause();
  z.spielt = false;
  cancelAnimationFrame(z.raf);
  if (aktuell === z) aktuell = null;
  zeichneSpieler(z);
}

/**
 * Ein WebM aus dem MediaRecorder hat anfangs keine Dauer und lässt sich nicht verlässlich vorspulen – so berechnet Chrome sie.
 * Wichtig: erst zurückkehren, wenn das Zurückspulen auf 0 wirklich fertig ist; sonst kommt ein später „ended“-Ereignis vom
 * Sprung ans Ende mitten in den ersten Abspielversuch und pausiert ihn sofort wieder.
 */
async function dauerBestimmen(audio) {
  await new Promise((fertig) => {
    const frist = setTimeout(fertig, 3000); // nicht ewig warten, abspielen geht trotzdem
    audio.addEventListener('timeupdate', () => { clearTimeout(frist); fertig(); }, { once: true });
    audio.currentTime = 1e101;
  });
  audio.currentTime = 0;
  const bis = Date.now() + 1500;
  while ((audio.seeking || audio.currentTime > 0.05) && Date.now() < bis) await new Promise((r) => setTimeout(r, 30));
  await new Promise((r) => setTimeout(r, 120)); // übrige Ereignisse vom Sprung ans Ende abwarten
}

async function audioHolen(z) {
  const url = await sprache.signierterLink(z.pfad);
  const audio = new Audio(); // eigenes <audio>-Element je Nachricht
  audio.preload = 'auto';
  // Erst wenn die Metadaten da sind, ist die Nachricht abspielbereit (und vorspulbar)
  await new Promise((ok, fehler) => {
    const frist = setTimeout(() => fehler(new Error('Das Laden dauert zu lange – tippen zum Wiederholen.')), 20_000);
    audio.addEventListener('loadedmetadata', () => { clearTimeout(frist); ok(); }, { once: true });
    audio.addEventListener('error', () => { clearTimeout(frist); fehler(new Error('Konnte nicht geladen werden – tippen zum Wiederholen.')); }, { once: true });
    audio.src = url;
  }).catch((e) => { sprache.linkVergessen(z.pfad); audio.removeAttribute('src'); throw e; });
  if (!Number.isFinite(audio.duration)) await dauerBestimmen(audio);
  audio.addEventListener('ended', () => {
    if (!z.spielt || !audio.ended) return; // spätes Ereignis vom Dauer-Ermitteln: ignorieren
    z.spielt = false;
    cancelAnimationFrame(z.raf);
    audio.currentTime = 0;
    if (aktuell === z) aktuell = null;
    zeichneSpieler(z);
  });
  // z. B. über die Mediensteuerung des Telefons pausiert
  audio.addEventListener('pause', () => {
    if (!z.spielt || audio.ended) return;
    z.spielt = false;
    cancelAnimationFrame(z.raf);
    if (aktuell === z) aktuell = null;
    zeichneSpieler(z);
  });
  audio.addEventListener('error', () => { // später abgelaufener Link o. Ä.
    sprache.linkVergessen(z.pfad);
    z.audio = null; z.spielt = false; z.laedt = false;
    z.fehler = 'Konnte nicht geladen werden – tippen zum Wiederholen.';
    cancelAnimationFrame(z.raf);
    if (aktuell === z) aktuell = null;
    zeichneSpieler(z);
  });
  return audio;
}

async function abspielen(z) {
  if (aktuell && aktuell !== z) pausieren(aktuell);
  aktuell = z;
  z.fehler = null;
  if (!z.audio) {
    z.laedt = true;
    zeichneSpieler(z);
    try {
      z.audio = await audioHolen(z);
    } catch (e) {
      z.laedt = false;
      z.fehler = e.message;
      if (aktuell === z) aktuell = null;
      haptik('fehler');
      zeichneSpieler(z);
      return;
    }
    if (aktuell !== z) { z.laedt = false; zeichneSpieler(z); return; } // inzwischen wurde etwas anderes gestartet
  }
  const audio = z.audio;
  audio.playbackRate = tempo;
  if (z.offen != null) { audio.currentTime = z.offen / 1000; z.offen = null; }
  if (audio.ended || (z.dauer && audio.currentTime * 1000 >= z.dauer - 50)) audio.currentTime = 0;
  try {
    await audio.play();
    z.laedt = false;
    z.spielt = true;
    mediaSession(z);
    schleife(z);
  } catch (e) {
    z.laedt = false;
    z.spielt = false;
    if (aktuell === z) aktuell = null;
    if (e?.name !== 'AbortError') { z.fehler = 'Abspielen hat nicht geklappt.'; haptik('fehler'); }
  }
  zeichneSpieler(z);
}

function springe(z, ms) {
  const ziel = Math.max(0, Math.min(z.dauer, ms));
  if (z.audio) z.audio.currentTime = ziel / 1000;
  else z.offen = ziel; // noch nicht geladen: wird beim Abspielen gesetzt
  zeichneSpieler(z);
}

/** Player für eine Sprachnachricht (DOM wird bei jedem Neuzeichnen des Verlaufs neu gebaut, der Zustand bleibt). */
export function sprachPlayer(msg) {
  const z = zustandFuer(msg);
  const balken = balkenAus(msg.waveform).map((h) => el('span', { class: 'sprache__balken', style: { '--h': String(Math.max(8, h)) } }));
  const halte = (e) => e.stopPropagation(); // nicht das Aktionsblatt der Blase öffnen
  const knopf = el('button', {
    class: 'sprache__knopf', type: 'button', 'aria-label': 'Abspielen',
    onclick: (e) => { e.stopPropagation(); haptik('tipp'); if (z.spielt) pausieren(z); else abspielen(z); },
    onkeydown: halte,
  });
  const zeit = el('span', { class: 'sprache__zeit' });
  const welle = el('div', {
    class: 'sprache__welle', role: 'slider', tabindex: '0', 'aria-label': 'Position in der Sprachnachricht',
    'aria-valuemin': '0', 'aria-valuemax': String(Math.round(z.dauer / 1000)),
  }, balken);
  const tempoKnopf = el('button', {
    class: 'sprache__tempo', type: 'button',
    onclick: (e) => {
      e.stopPropagation();
      haptik('tipp');
      tempo = TEMPI[(TEMPI.indexOf(tempo) + 1) % TEMPI.length];
      if (aktuell?.audio) aktuell.audio.playbackRate = tempo;
      spieler.forEach((s) => zeichneSpieler(s));
    },
    onkeydown: halte,
  });

  // Suchen per Tippen und Ziehen
  const aufStelle = (e) => {
    const r = welle.getBoundingClientRect();
    springe(z, ((e.clientX - r.left) / r.width) * z.dauer);
  };
  let zieht = false;
  welle.addEventListener('pointerdown', (e) => { e.stopPropagation(); zieht = true; welle.setPointerCapture?.(e.pointerId); aufStelle(e); });
  welle.addEventListener('pointermove', (e) => { if (zieht) aufStelle(e); });
  const los = () => { zieht = false; };
  welle.addEventListener('pointerup', los);
  welle.addEventListener('pointercancel', los);
  welle.addEventListener('click', halte);
  welle.addEventListener('keydown', (e) => {
    const schritt = { ArrowRight: 5000, ArrowUp: 5000, ArrowLeft: -5000, ArrowDown: -5000, PageUp: 15_000, PageDown: -15_000 }[e.key];
    if (schritt != null) springe(z, position(z) + schritt);
    else if (e.key === 'Home') springe(z, 0);
    else if (e.key === 'End') springe(z, z.dauer);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  const wurzel = el('div', { class: 'sprache' }, [knopf, el('div', { class: 'sprache__mitte' }, [welle, zeit]), tempoKnopf]);
  z.ansicht = { wurzel, knopf, zeit, welle, tempo: tempoKnopf, balken, an: -1 };
  zeichneSpieler(z, true);
  if (z.spielt) schleife(z);
  return wurzel;
}

/** Nach dem Neuzeichnen: Wiedergaben gelöschter oder verschwundener Nachrichten beenden. */
export function spielerAbgleichen() {
  for (const [id, z] of spieler) {
    const m = chat.state.index.get(id);
    if (m && !m.deleted_at) continue;
    z.audio?.pause();
    cancelAnimationFrame(z.raf);
    if (aktuell === z) aktuell = null;
    z.audio = null;
    spieler.delete(id);
  }
}

/** Alle Wiedergaben beenden (Chat wird geschlossen / Abmelden). */
export function alleStoppen() {
  for (const z of spieler.values()) { z.audio?.pause(); cancelAnimationFrame(z.raf); z.audio = null; z.spielt = false; }
  spieler.clear();
  aktuell = null;
}
