// Sprachkanäle (Schritt 10): live sprechen wie bei Discord.
//
// Aufbau:
//  * Audio läuft direkt zwischen den Geräten (WebRTC, jeder mit jedem = „Mesh“, gedacht für kleine Runden bis MAX_RAUM).
//  * Das Verbinden („Signalisierung“) läuft über einen privaten Supabase-Realtime-Kanal `voice:<kanal-id>`:
//      – Presence = wer ist im Raum (flüchtig, nichts davon landet in der Datenbank),
//      – Broadcast `sig` = Angebot, Antwort und ICE-Kandidaten.
//    Wer den Kanal sehen und betreten darf, entscheidet die Datenbank (Migration 0020, Regeln auf realtime.messages).
//  * Nichts wird aufgenommen oder gespeichert. Gespeichert sind nur kurze Sperren der Moderation (Tabelle voice_sperren).
//
// Wer den Raum betritt, fragt das Mikrofon erst nach dem Klick an. Die Oberfläche (ui-sprachraum.js) hört auf beobachten().
// SPDX-License-Identifier: AGPL-3.0-or-later
import { cfg } from './config.js';
import { sb } from './auth.js';
import * as chat from './chat.js';
import { toast } from './util.js';

export const MAX_RAUM = 8;            // so viele gleichzeitig (Mesh: jeder hält zu allen anderen eine Leitung)
const SIGNAL_ABSTAND_MS = 110;        // höchstens ~9 Signale pro Sekunde (Realtime erlaubt 10)
const ICE_SAMMEL_MS = 120;            // Kandidaten kurz sammeln und in einem Paket schicken
const WARTE_ANGEBOT_MS = 6000;        // so lange auf ein Angebot warten, dann neu anfragen
const PEGEL_MS = 120;                 // Sprechanzeige: so oft messen
const SPRICHT_SCHWELLE = 0.02;        // Lautstärke (0–1), ab der jemand „spricht“
const SPRICHT_NACH_MS = 450;          // so lange bleibt der Ring nach dem letzten Ton
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const lauscher = new Set();
export function beobachten(fn) { lauscher.add(fn); return () => lauscher.delete(fn); }
function melden(art, daten) {
  for (const fn of lauscher) { try { fn(art, daten); } catch (e) { console.error('Sprachraum:', e); } }
}

// ---------------------------------------------------------------- Zustand
const raeume = new Map();     // Kanal-ID → { id, ch, bereit, leute: Map(Personen-ID → { m, t }), warten: [] } (Presence, auch ohne Beitritt)
const peers = new Map();      // Personen-ID → { pc, audio, quelle, analyser, wartend: [], offerer, zustand, timer, spricht, bis }
let beigetreten = null;       // Kanal-ID, in dem ich bin
let status = 'aus';           // aus | verbindet | verbunden
let lokal = null;             // mein Mikrofon (MediaStream)
let stumm = false;            // ich habe mich selbst stummgeschaltet
let taub = false;             // ich höre niemanden (und spreche nicht)
let audioCtx = null;
let pegelTimer = null;
let sperrTimer = null;
let wakeLock = null;
let sperren = new Map();      // `${kanal}|${person}|${art}` → Ende (ms) – Sperren der Moderation
let sperrKanal = null;        // Realtime-Kanal für voice_sperren
let laeuft = false;
let hoertZu = false;
let sendeSchlange = Promise.resolve();
let meinSpricht = false;
const lautstaerken = (() => { try { return JSON.parse(localStorage.getItem('kf_voice_vol') ?? '{}') ?? {}; } catch { return {}; } })();
const audioHalter = () => document.getElementById('sprachraum-audio')
  ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sprachraum-audio', className: 'sprachraum-audio', hidden: true }));

const meId = () => chat.state.meId;
export const kanalVon = (id) => chat.kanalNachId(id);
export const istSprachkanal = (k) => k?.kind === 'voice';
export const beigetretenId = () => beigetreten;
const sperreSchluessel = (k, p, art) => `${k}|${p}|${art}`;

/** Gibt es gerade eine Sperre der Moderation? art: 'stumm' | 'raus' */
export function sperreAktiv(kanalId, personId, art) {
  const bis = sperren.get(sperreSchluessel(kanalId, personId, art));
  return !!bis && bis > Date.now();
}
export const sperreBis = (kanalId, personId, art) => (sperreAktiv(kanalId, personId, art) ? new Date(sperren.get(sperreSchluessel(kanalId, personId, art))) : null);

/** Mein Zustand für die Bedienleiste. */
export function zustand() {
  const gesperrtStumm = !!beigetreten && sperreAktiv(beigetreten, meId(), 'stumm');
  return { kanalId: beigetreten, status, stumm, taub, gesperrtStumm, mikroAn: status === 'verbunden' && !stumm && !taub && !gesperrtStumm };
}

/** Wer ist (laut Presence) im Raum? Sortiert nach Namen, ich zuerst. */
export function teilnehmer(kanalId) {
  const r = raeume.get(kanalId);
  if (!r) return [];
  const liste = [...r.leute.entries()].map(([id, m]) => {
    const ich = id === meId();
    const p = peers.get(id);
    const gesperrt = sperreAktiv(kanalId, id, 'stumm');
    return {
      id, ich, name: chat.person(id)?.display_name ?? 'Unbekannt',
      stumm: !!m.m || gesperrt, taub: !!m.t, gesperrtStumm: gesperrt,
      spricht: ich ? meinSpricht && zustand().mikroAn : !!p?.spricht && !gesperrt && !m.m,
      verbindung: ich ? 'ok' : (beigetreten === kanalId ? (p?.zustand ?? 'verbindet') : null),
      lautstaerke: lautstaerkeVon(id),
    };
  });
  return liste.sort((a, b) => (a.ich === b.ich ? a.name.localeCompare(b.name, 'de') : a.ich ? -1 : 1));
}
export const anzahl = (kanalId) => raeume.get(kanalId)?.leute.size ?? 0;

export function lautstaerkeVon(id) {
  const v = Number(lautstaerken[id]);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}
export function lautstaerkeSetzen(id, wert) {
  const v = Math.min(1, Math.max(0, Number(wert)));
  lautstaerken[id] = v;
  try { localStorage.setItem('kf_voice_vol', JSON.stringify(lautstaerken)); } catch { /* egal */ }
  const p = peers.get(id);
  if (p?.audio) p.audio.volume = v;
  melden('leute');
}

// ---------------------------------------------------------------- Start / Ende (an die Anmeldung gekoppelt)
export function starten() {
  if (laeuft) return;
  laeuft = true;
  chatAbo = chat.beobachten((art) => { if (art === 'kanaele') abgleichen(); });
  sperrenLaden();
  sperrKanal = sb.channel('klassentalk-voice-sperren')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'voice_sperren' }, (p) => sperreEreignis(p))
    .subscribe();
  if (!hoertZu) {
    hoertZu = true;
    addEventListener('pagehide', () => { if (beigetreten) verlassen({ still: true }); });
    addEventListener('online', () => { if (beigetreten) peersPruefen(true); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !beigetreten) return;
      wachhalten();
      audioCtx?.resume?.().catch(() => {});
      peersPruefen(false);
    });
  }
  abgleichen();
}
let chatAbo = null;

export function stoppen() {
  verlassen({ still: true });
  chatAbo?.(); chatAbo = null;
  for (const r of [...raeume.values()]) raumSchliessen(r.id);
  if (sperrKanal) sb.removeChannel(sperrKanal);
  sperrKanal = null;
  sperren = new Map();
  clearTimeout(sperrTimer);
  laeuft = false;
}

// ---------------------------------------------------------------- Presence-Kanäle (ohne Beitritt: nur zuschauen, wer da ist)
function abgleichen() {
  if (!laeuft) return;
  const soll = new Set(chat.state.kanaele.filter(istSprachkanal).map((k) => k.id));
  for (const id of soll) if (!raeume.has(id)) raumOeffnen(id);
  for (const id of [...raeume.keys()]) {
    if (soll.has(id)) continue;
    if (beigetreten === id) { verlassen({ still: true }); toast('Dieser Sprachkanal ist nicht mehr verfügbar.'); }
    raumSchliessen(id);
  }
}

function raumOeffnen(id) {
  if (!meId() || raeume.has(id)) return raeume.get(id);
  const r = { id, ch: null, bereit: false, leute: new Map(), warten: [] };
  raeume.set(id, r);
  r.ch = sb.channel(`voice:${id}`, { config: { private: true, presence: { key: meId() }, broadcast: { self: false, ack: false } } })
    .on('presence', { event: 'sync' }, () => presenceAbgleich(r))
    .on('broadcast', { event: 'sig' }, ({ payload }) => signalEmpfangen(id, payload))
    .subscribe((s) => {
      if (s === 'SUBSCRIBED') {
        r.bereit = true;
        for (const f of r.warten.splice(0)) f(true);
        if (beigetreten === id) mitTracken(r); // nach Verbindungsabbruch wieder „da“ melden
      } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(s)) {
        r.bereit = false;
        for (const f of r.warten.splice(0)) f(false);
      }
    });
  return r;
}
function raumSchliessen(id) {
  const r = raeume.get(id);
  if (!r) return;
  raeume.delete(id);
  try { sb.removeChannel(r.ch); } catch { /* egal */ }
  melden('leute');
}

const meta = () => ({ u: meId(), m: stumm || taub || sperreAktiv(beigetreten, meId(), 'stumm'), t: taub });
function mitTracken(r) {
  if (!r.bereit || beigetreten !== r.id) return;
  r.ch.track(meta()).catch(() => {});
}

function presenceAbgleich(r) {
  const st = r.ch.presenceState();
  const neu = new Map();
  for (const [key, metas] of Object.entries(st)) {
    if (!UUID.test(key) || !chat.person(key)) continue; // nur Bekannte, nur gültige Kennungen
    const m = [...(metas ?? [])].reverse().find((x) => x && typeof x === 'object') ?? {};
    neu.set(key, { m: m.m === true, t: m.t === true });
  }
  r.leute = neu;
  if (beigetreten === r.id) {
    for (const [id, p] of [...peers]) { // Person ist gegangen (oder war nie zu sehen, obwohl ihr Angebot schon da ist)
      if (neu.has(id)) p.gesehen = true;
      else if (p.gesehen || Date.now() - p.seit > 10_000) abbauen(id);
    }
    for (const id of neu.keys()) if (id !== meId() && !peers.has(id)) verbinden(id); // neue Person
    for (const [id, p] of peers) if (p.audio) p.audio.muted = taub || !!neu.get(id)?.m || sperreAktiv(beigetreten, id, 'stumm');
  }
  melden('leute');
}

// ---------------------------------------------------------------- Beitreten und Verlassen
const MIKRO_FEHLER = {
  NotAllowedError: 'Das Mikrofon ist blockiert. Erlaube es in den Einstellungen des Browsers (Schloss neben der Adresse) und versuche es noch einmal.',
  SecurityError: 'Das Mikrofon ist blockiert. Erlaube es in den Einstellungen des Browsers und versuche es noch einmal.',
  NotFoundError: 'Es wurde kein Mikrofon gefunden.',
  NotReadableError: 'Das Mikrofon wird gerade von einer anderen App benutzt.',
  OverconstrainedError: 'Das Mikrofon lässt sich so nicht benutzen.',
};

export function darfBeitreten(kanal) {
  return !!kanal && istSprachkanal(kanal) && chat.darfSchreiben(kanal);
}

export async function beitreten(kanalId) {
  const k = kanalVon(kanalId);
  if (!k || !istSprachkanal(k)) throw new Error('Diesen Sprachkanal gibt es nicht.');
  if (beigetreten === kanalId) return;
  if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') throw new Error('Dieser Browser kann nicht sprechen (kein Mikrofon- oder WebRTC-Zugriff). Auf dem iPhone geht es nur in der App vom Home-Bildschirm oder in Safari.');
  if (chat.stummBis()) throw new Error('Du bist stummgeschaltet und darfst im Sprachkanal nicht sprechen.');
  if (!chat.darfSchreiben(k)) throw new Error('Du darfst in diesem Sprachkanal nicht sprechen.');
  if (sperreAktiv(kanalId, meId(), 'raus')) throw new Error('Die Moderation hat dich gerade aus diesem Raum entfernt. Versuche es später noch einmal.');
  if (beigetreten) verlassen({ still: true });

  const r = raeume.get(kanalId) ?? raumOeffnen(kanalId);
  if (!r) throw new Error('Du bist nicht angemeldet.');
  if ((r.leute.size ?? 0) >= MAX_RAUM) throw new Error(`Der Raum ist voll (höchstens ${MAX_RAUM} Personen gleichzeitig).`);
  status = 'verbindet';
  melden('raum');
  try {
    lokal = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume?.().catch(() => {});
    if (!await bereitWarten(r)) throw new Error('Keine Verbindung zum Sprachkanal. Prüfe dein Netz und versuche es noch einmal.');
  } catch (e) {
    aufraeumen();
    status = 'aus';
    melden('raum');
    throw new Error(e?.name && MIKRO_FEHLER[e.name] ? MIKRO_FEHLER[e.name] : (e?.message || 'Beitreten hat nicht geklappt.'));
  }
  beigetreten = kanalId;
  stumm = false; taub = false;
  mikroAnwenden();
  pegelStarten(lokalAnalyse());
  status = 'verbunden';
  wachhalten();
  mitTracken(r);
  melden('raum');
  melden('leute');
}

function bereitWarten(r) {
  if (r.bereit) return Promise.resolve(true);
  return new Promise((ok) => {
    const t = setTimeout(() => ok(false), 8000);
    r.warten.push((b) => { clearTimeout(t); ok(b); });
  });
}

export function verlassen({ still = false } = {}) {
  const war = beigetreten;
  if (war) {
    const r = raeume.get(war);
    try { r?.ch.untrack().catch(() => {}); } catch { /* egal */ }
  }
  for (const id of [...peers.keys()]) abbauen(id);
  beigetreten = null;
  aufraeumen();
  status = 'aus';
  stumm = false; taub = false; meinSpricht = false;
  if (!still) { melden('raum'); melden('leute'); }
}

function aufraeumen() {
  lokal?.getTracks().forEach((t) => t.stop());
  lokal = null;
  clearInterval(pegelTimer); pegelTimer = null;
  try { audioCtx?.close(); } catch { /* egal */ }
  audioCtx = null;
  wakeLock?.release?.().catch(() => {}); wakeLock = null;
  audioHalter().replaceChildren();
}

async function wachhalten() {
  try {
    if (!beigetreten || wakeLock || !navigator.wakeLock) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { /* nicht überall erlaubt – dann geht der Bildschirm eben aus */ }
}

// ---------------------------------------------------------------- Mikrofon, Stumm, Taub
function mikroAnwenden() {
  const an = !stumm && !taub && !sperreAktiv(beigetreten, meId(), 'stumm');
  lokal?.getAudioTracks().forEach((t) => { t.enabled = an; });
  for (const [id, p] of peers) if (p.audio) p.audio.muted = taub || sperreAktiv(beigetreten, id, 'stumm') || !!raeume.get(beigetreten)?.leute.get(id)?.m;
  const r = raeume.get(beigetreten);
  if (r) mitTracken(r);
}
export function stummUmschalten() {
  if (!beigetreten) return;
  if (sperreAktiv(beigetreten, meId(), 'stumm')) return;
  stumm = !stumm;
  if (!stumm && taub) taub = false; // Mikrofon an hebt „Taub“ auf (wie bei Discord)
  mikroAnwenden();
  melden('raum'); melden('leute');
}
export function taubUmschalten() {
  if (!beigetreten) return;
  taub = !taub;
  mikroAnwenden();
  melden('raum'); melden('leute');
}

// ---------------------------------------------------------------- Signalisierung
function signalSenden(an, nutzlast) {
  const r = raeume.get(beigetreten);
  if (!r) return;
  // Gleichmäßig senden (Realtime erlaubt nur wenige Nachrichten pro Sekunde)
  sendeSchlange = sendeSchlange.then(() => new Promise((ok) => {
    if (beigetreten) r.ch.send({ type: 'broadcast', event: 'sig', payload: { v: meId(), an, ...nutzlast } }).catch(() => {});
    setTimeout(ok, SIGNAL_ABSTAND_MS);
  }));
}

function peerAnlegen(id) {
  const pc = new RTCPeerConnection({ iceServers: cfg.iceServers ?? [] });
  const p = { pc, audio: null, quelle: null, analyser: null, wartend: [], gesammelt: [], eisTimer: null, offerer: meId() < id, zustand: 'verbindet', timer: null, spricht: false, bis: 0, remote: false, gesehen: false, seit: Date.now() };
  peers.set(id, p);
  lokal?.getAudioTracks().forEach((t) => pc.addTrack(t, lokal));
  pc.ontrack = (e) => audioEinhaengen(id, e.streams?.[0] ?? new MediaStream([e.track]));
  pc.onicecandidate = (e) => {
    if (!e.candidate) return;
    p.gesammelt.push(e.candidate.toJSON());
    clearTimeout(p.eisTimer);
    p.eisTimer = setTimeout(() => { signalSenden(id, { art: 'ice', c: p.gesammelt.splice(0) }); }, ICE_SAMMEL_MS);
  };
  pc.onconnectionstatechange = () => {
    if (peers.get(id) !== p) return;
    const s = pc.connectionState;
    p.zustand = s === 'connected' ? 'ok' : s === 'failed' || s === 'closed' ? 'getrennt' : s === 'disconnected' ? 'schwach' : 'verbindet';
    clearTimeout(p.timer);
    if (s === 'failed' || s === 'disconnected') p.timer = setTimeout(() => neuVersuchen(id), s === 'failed' ? 500 : 4000);
    melden('leute');
  };
  return p;
}

/** Zu dieser Person eine Leitung aufbauen: die mit der kleineren Kennung schickt das Angebot, die andere wartet darauf. */
async function verbinden(id) {
  if (!beigetreten || !lokal || peers.has(id) || id === meId()) return;
  const p = peerAnlegen(id);
  if (p.offerer) await angebotSenden(id, p);
  else {
    p.timer = setTimeout(() => { if (peers.get(id) === p && !p.remote) signalSenden(id, { art: 'neu' }); }, WARTE_ANGEBOT_MS);
  }
  melden('leute');
}

async function angebotSenden(id, p) {
  try {
    const angebot = await p.pc.createOffer();
    await p.pc.setLocalDescription(angebot);
    signalSenden(id, { art: 'angebot', d: { type: angebot.type, sdp: angebot.sdp } });
  } catch (e) { console.error('Angebot:', e); }
}

function neuVersuchen(id) {
  const p = peers.get(id);
  if (!p || !beigetreten || p.zustand === 'ok') return;
  const r = raeume.get(beigetreten);
  if (!r?.leute.has(id)) return; // Person ist schon weg
  abbauen(id);
  verbinden(id);
}
function peersPruefen(hart) {
  for (const [id, p] of peers) if (hart ? p.zustand !== 'ok' : p.zustand === 'getrennt') neuVersuchen(id);
}

async function signalEmpfangen(kanalId, s) {
  if (!s || typeof s !== 'object' || beigetreten !== kanalId || !lokal) return;
  const von = s.v;
  if (s.an !== meId() || typeof von !== 'string' || !UUID.test(von) || von === meId() || !chat.person(von)) return;
  if (sperreAktiv(kanalId, von, 'raus')) return;
  try {
    if (s.art === 'neu') { // die andere Seite wartet zu lange: neu anbieten
      const p = peers.get(von);
      if (p?.offerer) { abbauen(von); await verbinden(von); }
      return;
    }
    if (s.art === 'angebot') {
      if (!s.d || s.d.type !== 'offer' || typeof s.d.sdp !== 'string' || s.d.sdp.length > 20000) return;
      if (peers.has(von)) abbauen(von); // neues Angebot = frischer Start
      const p = peerAnlegen(von);
      p.offerer = false;
      await p.pc.setRemoteDescription({ type: 'offer', sdp: s.d.sdp });
      p.remote = true;
      await eisNachholen(p);
      const antwort = await p.pc.createAnswer();
      await p.pc.setLocalDescription(antwort);
      signalSenden(von, { art: 'antwort', d: { type: antwort.type, sdp: antwort.sdp } });
      melden('leute');
      return;
    }
    const p = peers.get(von);
    if (!p) return;
    if (s.art === 'antwort') {
      if (!s.d || s.d.type !== 'answer' || typeof s.d.sdp !== 'string' || s.d.sdp.length > 20000 || p.pc.signalingState !== 'have-local-offer') return;
      await p.pc.setRemoteDescription({ type: 'answer', sdp: s.d.sdp });
      p.remote = true;
      await eisNachholen(p);
    } else if (s.art === 'ice' && Array.isArray(s.c)) {
      for (const c of s.c.slice(0, 40)) {
        if (!c || typeof c.candidate !== 'string' || c.candidate.length > 600) continue;
        if (p.remote) await p.pc.addIceCandidate(c).catch(() => {});
        else p.wartend.push(c);
      }
    }
  } catch (e) { console.error('Signal:', e); }
}
async function eisNachholen(p) {
  for (const c of p.wartend.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
}

function abbauen(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  clearTimeout(p.timer); clearTimeout(p.eisTimer);
  p.pc.onconnectionstatechange = null; p.pc.ontrack = null; p.pc.onicecandidate = null;
  try { p.pc.close(); } catch { /* egal */ }
  try { p.quelle?.disconnect(); } catch { /* egal */ }
  p.audio?.remove();
  melden('leute');
}

// ---------------------------------------------------------------- Audio, Sprechanzeige
function audioEinhaengen(id, strom) {
  const p = peers.get(id);
  if (!p) return;
  p.audio?.remove();
  const a = document.createElement('audio');
  a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = strom;
  a.volume = lautstaerkeVon(id);
  a.muted = taub || sperreAktiv(beigetreten, id, 'stumm') || !!raeume.get(beigetreten)?.leute.get(id)?.m;
  audioHalter().append(a);
  a.play?.().catch(() => melden('fehler', 'Der Ton startet erst nach einer Berührung – tippe kurz auf den Bildschirm.'));
  p.audio = a;
  try {
    p.quelle = audioCtx?.createMediaStreamSource(strom) ?? null;
    p.analyser = analyserAn(p.quelle);
  } catch { p.analyser = null; }
}

function analyserAn(quelle) {
  if (!quelle || !audioCtx) return null;
  const an = audioCtx.createAnalyser();
  an.fftSize = 512;
  quelle.connect(an); // nicht an die Lautsprecher: nur messen
  return { an, daten: new Uint8Array(an.fftSize) };
}
function lokalAnalyse() {
  try { return analyserAn(audioCtx.createMediaStreamSource(lokal)); } catch { return null; }
}
const pegel = (a) => {
  if (!a) return 0;
  a.an.getByteTimeDomainData(a.daten);
  let s = 0;
  for (const v of a.daten) { const x = (v - 128) / 128; s += x * x; }
  return Math.sqrt(s / a.daten.length);
};
function pegelStarten(lokalA) {
  clearInterval(pegelTimer);
  let lokalBis = 0;
  pegelTimer = setInterval(() => {
    const jetzt = Date.now();
    let geaendert = false;
    if (lokalA && pegel(lokalA) > SPRICHT_SCHWELLE) lokalBis = jetzt + SPRICHT_NACH_MS;
    const ich = lokalBis > jetzt;
    if (ich !== meinSpricht) { meinSpricht = ich; geaendert = true; }
    for (const p of peers.values()) {
      if (p.analyser && pegel(p.analyser) > SPRICHT_SCHWELLE) p.bis = jetzt + SPRICHT_NACH_MS;
      const spricht = p.bis > jetzt;
      if (spricht !== p.spricht) { p.spricht = spricht; geaendert = true; }
    }
    if (geaendert) melden('spricht');
  }, PEGEL_MS);
}

// ---------------------------------------------------------------- Moderation (Sperren stehen in der Datenbank)
async function sperrenLaden() {
  const { data, error } = await sb.from('voice_sperren').select('channel_id, user_id, art, bis').gt('bis', new Date().toISOString());
  if (error) return; // ohne Migration 0020 gibt es nichts zu laden
  sperren = new Map((data ?? []).map((z) => [sperreSchluessel(z.channel_id, z.user_id, z.art), new Date(z.bis).getTime()]));
  sperrenAnwenden();
}
function sperreEreignis(p) {
  const alt = p.old ?? {};
  const neu = p.new ?? {};
  if (p.eventType === 'DELETE') sperren.delete(sperreSchluessel(alt.channel_id, alt.user_id, alt.art));
  else if (neu.channel_id) sperren.set(sperreSchluessel(neu.channel_id, neu.user_id, neu.art), new Date(neu.bis).getTime());
  sperrenAnwenden();
}
function sperrenAnwenden() {
  clearTimeout(sperrTimer);
  const jetzt = Date.now();
  for (const [k, bis] of sperren) if (bis <= jetzt - 60_000) sperren.delete(k);
  if (beigetreten) {
    if (sperreAktiv(beigetreten, meId(), 'raus')) {
      verlassen();
      melden('entfernt');
    } else mikroAnwenden();
  }
  const naechste = [...sperren.values()].filter((b) => b > jetzt).sort((a, b) => a - b)[0];
  if (naechste) sperrTimer = setTimeout(sperrenAnwenden, Math.min(naechste - jetzt + 200, 2 ** 31 - 1));
  melden('raum'); melden('leute');
}

/** Moderation: Person stummschalten bzw. aus dem Raum entfernen (minuten 0 = aufheben). Rechte prüft die Datenbank. */
export async function moderieren(kanalId, personId, art, minuten) {
  const { error } = await sb.rpc('voice_moderieren', { kanal: kanalId, ziel: personId, sperre: art, minuten });
  if (error) throw new Error(/Nur Moderation/.test(error.message) ? 'Das darfst du nicht.' : /lässt sich nicht/.test(error.message) ? error.message : 'Das hat nicht geklappt.');
  const k = sperreSchluessel(kanalId, personId, art);
  if (minuten === 0) sperren.delete(k); else sperren.set(k, Date.now() + minuten * 60_000);
  sperrenAnwenden();
}
export const darfModerieren = (p) => chat.darfStummschalten(p);
