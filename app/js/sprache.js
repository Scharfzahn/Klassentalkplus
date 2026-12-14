// Sprachnachrichten – Datenschicht: aufnehmen (MediaRecorder + Pegel), hochladen, signierte Abspiel-Links.
// Das Mikrofon wird IMMER wieder freigegeben (Senden, Abbrechen, Fehler, Seite verlassen).
// Dateien liegen im privaten Bucket "chat-files" unter <meine-id>/<kanal-id>/<uuid>.<endung>;
// gelesen wird nur über kurzlebige signierte Links, die nicht im DOM stehen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as chat from './chat.js';

const BUCKET = 'chat-files';
export const MAX_MS = 600_000;     // 10 Minuten (Grenze der Datenbank)
export const WARN_MS = 570_000;    // 9:30: Hinweis
export const MIN_MS = 1000;        // kürzer wird verworfen
const MAX_BALKEN = 64;             // Wellenform: höchstens 120 erlaubt, 64 reichen für die Anzeige
// [Typ für MediaRecorder, Typ für Upload/Datenbank, Dateiendung] – Safari/iOS kann nur audio/mp4
const TYPEN = [['audio/webm;codecs=opus', 'audio/webm', 'webm'], ['audio/mp4', 'audio/mp4', 'm4a'], ['audio/ogg;codecs=opus', 'audio/ogg', 'ogg']];

export const unterstuetzt = () => !!(navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined');

function waehleTyp() {
  for (const [rec, mime, endung] of TYPEN) if (MediaRecorder.isTypeSupported?.(rec)) return { rec, mime, endung };
  return null;
}

export function mikrofonFehler(e) {
  switch (e?.name) {
    case 'NotAllowedError': case 'SecurityError':
      return 'Der Zugriff auf das Mikrofon ist blockiert. Erlaube ihn in den Browser-Einstellungen und versuche es nochmal.';
    case 'NotFoundError': case 'OverconstrainedError':
      return 'Es wurde kein Mikrofon gefunden.';
    case 'NotReadableError': case 'AbortError':
      return 'Das Mikrofon ist gerade nicht verfügbar – vielleicht nutzt es eine andere App.';
    default:
      return 'Die Aufnahme konnte nicht gestartet werden.';
  }
}

export const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Pegelwerte (0–1) auf höchstens 64 Balken (0–100) verdichten, so laut wie die lauteste Stelle = 100. */
export function wellenformAus(pegel, dauerMs) {
  if (!pegel.length) return [];
  const n = Math.min(MAX_BALKEN, Math.max(12, Math.round(dauerMs / 250)));
  const balken = Array.from({ length: n }, (_, i) => {
    const von = Math.floor((i * pegel.length) / n);
    const bis = Math.max(von + 1, Math.floor(((i + 1) * pegel.length) / n));
    const teil = pegel.slice(von, bis);
    return teil.reduce((a, b) => a + b, 0) / teil.length;
  });
  const hoechster = Math.max(...balken, 0.05); // Stille bleibt leise
  return balken.map((v) => Math.max(0, Math.min(100, Math.round((v / hoechster) * 100))));
}

/**
 * Aufnahme starten. Wirft einen Error mit verständlicher Meldung, wenn es nicht geht.
 * Rückgabe: { zeit(), pause(), weiter(), pausiert(), beenden() → Ergebnis, abbrechen() }.
 * Ergebnis: { blob, mime, endung, dauerMs, wellenform }
 */
export async function aufnahmeStarten({ beiPegel, beiZeit, beiWarnung, beiLimit } = {}) {
  if (!unterstuetzt()) throw new Error('Dieser Browser kann leider keine Sprachnachrichten aufnehmen.');
  const typ = waehleTyp();
  if (!typ) throw new Error('Dieser Browser kann leider keine Sprachnachrichten aufnehmen.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    throw Object.assign(new Error(mikrofonFehler(e)), { ursache: e });
  }

  let audioCtx = null;
  let analyser = null;
  let rec = null;
  let tick = null;
  let freigegeben = false;
  const stuecke = [];
  const pegel = [];
  let start = performance.now();
  let pauseSeit = null;
  let pausenZeit = 0;
  let gewarnt = false;
  let ergebnisP = null;
  let limitErreicht = false;

  const freigeben = () => {
    if (freigegeben) return;
    freigegeben = true;
    clearInterval(tick);
    stream.getTracks().forEach((t) => t.stop());
    try { audioCtx?.close(); } catch { /* egal */ }
  };
  const zeit = () => Math.min(MAX_MS, (pauseSeit ?? performance.now()) - start - pausenZeit);

  try {
    rec = new MediaRecorder(stream, { mimeType: typ.rec, audioBitsPerSecond: 32_000 }); // 10 Min bleiben weit unter 10 MB
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      audioCtx.resume?.();
    } catch { analyser = null; } // ohne Pegel geht die Aufnahme trotzdem
    const puffer = new Uint8Array(analyser?.fftSize ?? 0);
    const stoppt = new Promise((fertig) => { rec.onstop = fertig; });
    rec.ondataavailable = (e) => { if (e.data?.size) stuecke.push(e.data); };
    rec.start(500);
    start = performance.now();

    tick = setInterval(() => {
      if (pauseSeit != null || freigegeben) return;
      const ms = zeit();
      let pegelJetzt = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(puffer);
        let summe = 0;
        for (const v of puffer) { const x = (v - 128) / 128; summe += x * x; }
        pegelJetzt = Math.sqrt(summe / puffer.length);
        pegel.push(pegelJetzt);
      }
      beiPegel?.(pegelJetzt, ms);
      beiZeit?.(ms);
      if (!gewarnt && ms >= WARN_MS) { gewarnt = true; beiWarnung?.(); }
      if (ms >= MAX_MS && !limitErreicht) {
        limitErreicht = true;
        beenden().then(() => beiLimit?.(), () => beiLimit?.());
      }
    }, 100);

    // Das Ergebnis genau einmal bilden – egal ob durch Senden oder durch das Zeitlimit
    function beenden() {
      if (ergebnisP) return ergebnisP;
      const dauerMs = Math.max(1, Math.min(MAX_MS, Math.round(limitErreicht ? MAX_MS : zeit())));
      const wellenform = wellenformAus(pegel, dauerMs);
      ergebnisP = (async () => {
        if (rec.state !== 'inactive') rec.stop();
        await stoppt;
        freigeben();
        const blob = new Blob(stuecke, { type: typ.mime });
        return { blob, mime: typ.mime, endung: typ.endung, dauerMs, wellenform };
      })();
      return ergebnisP;
    }

    return {
      zeit,
      pausiert: () => pauseSeit != null,
      pause() { if (pauseSeit == null && rec.state === 'recording') { rec.pause(); pauseSeit = performance.now(); } },
      weiter() { if (pauseSeit != null) { rec.resume(); pausenZeit += performance.now() - pauseSeit; pauseSeit = null; } },
      beenden,
      abbrechen() {
        ergebnisP = ergebnisP ?? Promise.resolve(null);
        try { if (rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } } catch { /* egal */ }
        freigeben();
      },
    };
  } catch (e) {
    freigeben();
    throw Object.assign(new Error('Die Aufnahme konnte nicht gestartet werden.'), { ursache: e });
  }
}

// ---------------------------------------------------------------- Senden
const uploadFehler = (e) => {
  const code = Number(e?.statusCode ?? e?.status);
  if (code === 413) return 'Die Aufnahme ist zu groß.';
  if (code === 401 || code === 403 || /row-level security|Unauthorized/i.test(e?.message ?? '')) return 'Das darfst du hier nicht.';
  if (code === 400 && /mime/i.test(`${e?.error ?? ''} ${e?.message ?? ''}`)) return 'Dieses Audioformat ist hier nicht erlaubt.';
  if (!code) return 'Keine Verbindung – versuche es gleich nochmal.';
  return 'Hochladen hat nicht geklappt.';
};

/** Erst hochladen, dann die Nachricht einfügen. Schlägt das Einfügen fehl, wird die Datei wieder gelöscht. */
export async function hochladenUndSenden(kanalId, ergebnis, antwortAuf = null) {
  const pfad = `${chat.state.meId}/${kanalId}/${crypto.randomUUID()}.${ergebnis.endung}`;
  const { error } = await sb.storage.from(BUCKET).upload(pfad, ergebnis.blob, { contentType: ergebnis.mime, upsert: false });
  if (error) throw new Error(uploadFehler(error));
  try {
    return await chat.sendeSprache(kanalId, { pfad, mime: ergebnis.mime, groesse: ergebnis.blob.size, dauerMs: ergebnis.dauerMs, wellenform: ergebnis.wellenform }, antwortAuf);
  } catch (e) {
    await sb.storage.from(BUCKET).remove([pfad]).then(() => {}, () => {}); // keine Waisen im Speicher
    throw e;
  }
}

// ---------------------------------------------------------------- Abspielen: signierte Links
const links = new Map(); // Pfad → { url, bis }
/** Link nur bei Bedarf holen und für die Sitzung merken (er steht nirgends im DOM, nur im Audio-Element). */
export async function signierterLink(pfad) {
  const bekannt = links.get(pfad);
  if (bekannt && bekannt.bis > Date.now()) return bekannt.url;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(pfad, 3600);
  if (error || !data?.signedUrl) throw new Error('Die Sprachnachricht konnte nicht geladen werden.');
  links.set(pfad, { url: data.signedUrl, bis: Date.now() + 55 * 60_000 });
  return data.signedUrl;
}
export const linkVergessen = (pfad) => links.delete(pfad);
export const linksVergessen = () => links.clear();
