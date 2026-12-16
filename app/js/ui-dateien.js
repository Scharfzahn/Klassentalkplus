// Bilder, Videos und Dateien – Oberfläche: Büroklammer-Knopf mit Vorschau vor dem Senden (auch Einfügen und Ziehen),
// Anzeige in der Blase (Bild-Vorschau, Video-Player, Datei-Karte) und die Großansicht für Bilder.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import * as d from './dateien.js';
import { icon } from './icons.js';
import { el, haptik, leeren, toast } from './util.js';

// ---------------------------------------------------------------- Eingabe
/**
 * Anhang-Auswahl für die Eingabeleiste.
 * Rückgabe: { knopf, leiste, hat(), senden({ text, antwortAuf }), leeren(), sperren(bool), beenden() }
 * `beiAenderung` wird gerufen, wenn ein Anhang dazukommt oder wegfällt (Senden-Knopf statt Mikrofon).
 */
export function anhangEingabe({ kanal, feld, ziel, beiAenderung }) {
  let anhang = null;     // { art, blob, mime, endung, name, groesse, url? }
  let arbeitet = false;  // vorbereiten oder hochladen
  let steuerung = null;  // { abgebrochen }

  const eingabe = el('input', { class: 'nur-vorlesen', type: 'file', accept: d.ACCEPT, tabindex: '-1', 'aria-hidden': 'true' });
  const knopf = el('button', {
    class: 'knopf-rund eingabe__anhang', type: 'button', 'aria-label': 'Bild, Video oder Datei anhängen', title: 'Anhängen',
    onclick: () => { haptik('tipp'); eingabe.click(); },
  }, [icon('bueroklammer')]);
  const leiste = el('div', { class: 'anhang', hidden: true });

  const aufraeumen = () => { if (anhang?.url) URL.revokeObjectURL(anhang.url); anhang = null; };
  const zeichne = () => {
    leeren(leiste);
    leiste.hidden = !anhang && !arbeitet;
    if (!anhang && !arbeitet) { beiAenderung?.(); return; }
    if (!anhang) {
      leiste.append(el('span', { class: 'anhang__text', role: 'status', text: 'Bereite vor …' }));
      beiAenderung?.();
      return;
    }
    const vorschau = anhang.art === 'bild'
      ? el('img', { class: 'anhang__bild', src: anhang.url, alt: '' })
      : el('span', { class: 'anhang__symbol', 'aria-hidden': 'true' }, [icon(anhang.art === 'video' ? 'play' : 'datei')]);
    leiste.append(
      vorschau,
      el('span', { class: 'anhang__text' }, [
        el('strong', { text: anhang.name }),
        el('small', { role: 'status', text: arbeitet ? 'Wird hochgeladen …' : `${anhang.art === 'bild' ? 'Bild' : anhang.art === 'video' ? 'Video' : 'Datei'} · ${d.groesseText(anhang.groesse)}` }),
      ]),
      el('button', {
        class: 'knopf-klein', type: 'button', 'aria-label': arbeitet ? 'Hochladen abbrechen' : 'Anhang entfernen',
        onclick: () => { haptik('tipp'); if (arbeitet && steuerung) steuerung.abgebrochen = true; else { aufraeumen(); zeichne(); } },
      }, [icon('schliessen')]),
    );
    beiAenderung?.();
  };

  async function waehle(datei) {
    if (!datei || arbeitet) return;
    arbeitet = true;
    aufraeumen();
    zeichne();
    try {
      const a = await d.vorbereiten(datei);
      anhang = { ...a, url: a.art === 'bild' ? URL.createObjectURL(a.blob) : null };
      haptik('tipp');
    } catch (e) {
      haptik('fehler');
      toast(e.message, 'fehler');
    }
    arbeitet = false;
    zeichne();
    feld.focus();
  }

  eingabe.addEventListener('change', () => { const f = eingabe.files?.[0]; eingabe.value = ''; waehle(f); });
  // Einfügen aus der Zwischenablage (Screenshot, kopiertes Bild)
  feld.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData?.files ?? [])][0];
    if (f) { e.preventDefault(); waehle(f); }
  });
  // Ziehen auf den Chat
  const dragHinein = (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) { e.preventDefault(); ziel.classList.add('chat--ziehen'); } };
  const dragWeg = () => ziel.classList.remove('chat--ziehen');
  const ablegen = (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    e.preventDefault();
    dragWeg();
    if (!knopf.hidden && !knopf.disabled) waehle(e.dataTransfer.files?.[0]);
  };
  ziel.addEventListener('dragover', dragHinein);
  ziel.addEventListener('dragleave', (e) => { if (!ziel.contains(e.relatedTarget)) dragWeg(); });
  ziel.addEventListener('drop', ablegen);

  return {
    knopf, leiste, eingabe,
    hat: () => !!anhang && !arbeitet,
    laeuft: () => arbeitet,
    sperren: (an) => { knopf.hidden = an; },
    leeren: () => { aufraeumen(); arbeitet = false; zeichne(); },
    async senden({ text, antwortAuf }) {
      if (!anhang || arbeitet) return null;
      arbeitet = true;
      steuerung = { abgebrochen: false };
      zeichne();
      try {
        const m = await d.hochladenUndSenden(kanal().id, anhang, { text, antwortAuf, steuerung });
        aufraeumen();
        return m;
      } catch (e) {
        if (e.abgebrochen) { toast('Hochladen abgebrochen.'); return null; }
        throw e;
      } finally {
        arbeitet = false;
        steuerung = null;
        zeichne();
      }
    },
    beenden: () => { aufraeumen(); ziel.removeEventListener('dragover', dragHinein); ziel.removeEventListener('drop', ablegen); },
  };
}

// ---------------------------------------------------------------- Anzeige in der Blase
// Der Link steht nur im Element, wird erst beim Sichtbarwerden geholt und erneuert sich selbst, wenn er abläuft.
const beobachter = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((eintraege) => {
  for (const e of eintraege) if (e.isIntersecting) { beobachter.unobserve(e.target); e.target._laden?.(); }
}, { rootMargin: '300px' });
function spaeterLaden(knoten, fn) {
  knoten._laden = fn;
  if (beobachter) beobachter.observe(knoten); else fn();
}

function bildKnoten(msg) {
  const name = msg.attachment_name || 'Bild';
  const bild = el('img', { class: 'medium__bild', alt: name, decoding: 'async' });
  const knopf = el('button', {
    class: 'medium medium--bild medium--laedt', type: 'button', 'aria-label': `Bild ansehen: ${name}`,
    onclick: (e) => { e.stopPropagation(); haptik('tipp'); grossansicht({ pfad: msg.attachment_path, name, mime: msg.attachment_mime }); },
  }, [bild]);
  let nochmal = true;
  const laden = async () => {
    try { bild.src = await d.link(msg.attachment_path); } catch { knopf.classList.add('medium--fehler'); knopf.setAttribute('aria-label', `${name} (nicht verfügbar)`); }
  };
  bild.addEventListener('load', () => knopf.classList.remove('medium--laedt'));
  bild.addEventListener('error', async () => {
    if (nochmal) { nochmal = false; try { bild.src = await d.linkErneuern(msg.attachment_path); return; } catch { /* unten */ } }
    knopf.classList.remove('medium--laedt');
    knopf.classList.add('medium--fehler');
  });
  spaeterLaden(knopf, laden);
  return knopf;
}

const videoMasse = new Map(); // Speicherpfad → [Breite, Höhe]
function videoKnoten(msg) {
  const name = msg.attachment_name || 'Video';
  const video = el('video', { class: 'medium__video', controls: true, playsinline: true, preload: 'metadata', 'aria-label': `Video: ${name}` });
  const kasten = el('div', { class: 'medium medium--video medium--laedt' }, [video]);
  let nochmal = true;
  // Rahmen nach dem echten Bildformat (Hochkant bleibt hochkant); gemerkt, damit das Neuzeichnen des Verlaufs nicht springt
  const formatAnwenden = (w, h) => {
    if (!w || !h) return;
    kasten.style.aspectRatio = `${w} / ${h}`;
    kasten.classList.toggle('medium--hoch', h > w);
  };
  const bekannt = videoMasse.get(msg.attachment_path);
  if (bekannt) formatAnwenden(...bekannt);
  video.addEventListener('loadedmetadata', () => {
    kasten.classList.remove('medium--laedt');
    videoMasse.set(msg.attachment_path, [video.videoWidth, video.videoHeight]);
    formatAnwenden(video.videoWidth, video.videoHeight);
  });
  video.addEventListener('error', async () => {
    if (nochmal) { nochmal = false; try { video.src = await d.linkErneuern(msg.attachment_path); return; } catch { /* unten */ } }
    kasten.classList.remove('medium--laedt');
    kasten.classList.add('medium--fehler');
  });
  video.addEventListener('click', (e) => e.stopPropagation());
  spaeterLaden(kasten, async () => {
    try { video.src = `${await d.link(msg.attachment_path)}#t=0.001`; } catch { kasten.classList.remove('medium--laedt'); kasten.classList.add('medium--fehler'); }
  });
  return kasten;
}

function dateiKnoten(msg) {
  const name = msg.attachment_name || 'Datei';
  const endung = (name.split('.').pop() ?? '').slice(0, 5).toUpperCase();
  const knopf = el('button', {
    class: 'datei__laden', type: 'button', 'aria-label': `${name} herunterladen`, title: 'Herunterladen',
    onclick: async (e) => {
      e.stopPropagation();
      knopf.disabled = true;
      try { await d.herunterladen(msg.attachment_path, name); haptik('erfolg'); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); }
      knopf.disabled = false;
    },
  }, [icon('download')]);
  return el('div', { class: 'datei' }, [
    el('span', { class: 'datei__symbol', 'aria-hidden': 'true' }, [icon('datei')]),
    el('span', { class: 'datei__text' }, [
      el('strong', { text: name }),
      el('small', { text: [endung, d.groesseText(msg.attachment_size)].filter(Boolean).join(' · ') }),
    ]),
    knopf,
  ]);
}

/** Anhang einer Nachricht (kind image oder file) als Knoten. */
export function anhangKnoten(msg) {
  if (!msg.attachment_path) return el('div', { class: 'blase__text blase__text--geloescht', text: 'Anhang nicht verfügbar.' });
  if (msg.kind === 'image') return bildKnoten(msg);
  return d.istVideo(msg) ? videoKnoten(msg) : dateiKnoten(msg);
}

// ---------------------------------------------------------------- Großansicht
/** Bild groß ansehen: Esc, Schließen-Knopf, Tippen daneben oder nach unten/zur Seite wischen schließt; Tab bleibt im Fenster. */
export function grossansicht({ pfad, name }) {
  const vorher = document.activeElement;
  const bild = el('img', { class: 'gross__bild', alt: name });
  const zu = el('button', { class: 'gross__knopf', type: 'button', 'aria-label': 'Schließen', onclick: () => schliessen() }, [icon('schliessen')]);
  const laden = el('button', {
    class: 'gross__knopf', type: 'button', 'aria-label': 'Herunterladen', title: 'Herunterladen',
    onclick: async () => { try { await d.herunterladen(pfad, name); haptik('erfolg'); } catch (e) { toast(e.message, 'fehler'); } },
  }, [icon('download')]);
  const hinweis = el('p', { class: 'gross__name', text: name });
  const kasten = el('div', { class: 'gross', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Bild: ${name}` }, [
    el('div', { class: 'gross__leiste' }, [hinweis, laden, zu]), bild,
  ]);
  const seite = document.getElementById('app') ?? document.body;
  let offen = true;
  function schliessen() {
    if (!offen) return;
    offen = false;
    document.removeEventListener('keydown', taste, true);
    kasten.remove();
    seite.removeAttribute('inert');
    vorher?.focus?.();
  }
  function taste(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); schliessen(); return; }
    if (e.key !== 'Tab') return;
    const feste = [laden, zu];
    const i = feste.indexOf(document.activeElement);
    e.preventDefault();
    feste[(i + (e.shiftKey ? feste.length - 1 : 1)) % feste.length].focus();
  }
  // Tippen auf den Hintergrund und Wischen schließen
  let start = null;
  kasten.addEventListener('pointerdown', (e) => { start = { x: e.clientX, y: e.clientY, ziel: e.target }; });
  kasten.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 80) schliessen();
    else if (start.ziel === kasten) schliessen();
    start = null;
  });
  d.link(pfad).then((u) => { bild.src = u; }, (e) => { toast(e.message, 'fehler'); schliessen(); });
  document.addEventListener('keydown', taste, true);
  document.body.append(kasten);
  seite.setAttribute('inert', '');
  zu.focus();
  return schliessen;
}
