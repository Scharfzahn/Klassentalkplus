// Kurze Töne im Sprachkanal (Beitreten, Verlassen, jemand kommt/geht, Stumm, Taub, entfernt).
// Die Töne werden im Browser erzeugt (Web Audio, Sinus mit weicher Hüllkurve) – keine Dateien, keine externen Quellen.
// Abschaltbar unter Mein Konto → Aussehen („Töne im Sprachkanal“, nur auf diesem Gerät: localStorage `kf_klaenge`).
// SPDX-License-Identifier: AGPL-3.0-or-later

const SCHLUESSEL = 'kf_klaenge';

// Je Ton: Folge von [Frequenz in Hz, Start in s, Dauer in s], dazu die Lautstärke (0–1).
const TOENE = {
  beitreten: { lt: 0.16, noten: [[523.25, 0, 0.12], [783.99, 0.09, 0.2]] },             // C5 → G5 (hoch)
  verlassen: { lt: 0.16, noten: [[783.99, 0, 0.12], [523.25, 0.09, 0.22]] },            // G5 → C5 (runter)
  kommt:     { lt: 0.11, noten: [[659.25, 0, 0.1], [880, 0.08, 0.16]] },                // E5 → A5, leiser
  geht:      { lt: 0.11, noten: [[880, 0, 0.1], [659.25, 0.08, 0.18]] },                // A5 → E5, leiser
  stumm:     { lt: 0.1, noten: [[440, 0, 0.09]] },
  laut:      { lt: 0.1, noten: [[587.33, 0, 0.09]] },
  taub:      { lt: 0.1, noten: [[392, 0, 0.08], [329.63, 0.07, 0.12]] },
  hoeren:    { lt: 0.1, noten: [[329.63, 0, 0.08], [392, 0.07, 0.12]] },
  entfernt:  { lt: 0.14, noten: [[392, 0, 0.14], [311.13, 0.12, 0.14], [261.63, 0.24, 0.26]] },
};

let ctx = null;
let zuletzt = { art: '', t: 0 };

export function klaengeAn() {
  try { return localStorage.getItem(SCHLUESSEL) !== 'aus'; } catch { return true; }
}
export function klaengeSetzen(an) {
  try { if (an) localStorage.removeItem(SCHLUESSEL); else localStorage.setItem(SCHLUESSEL, 'aus'); } catch { /* egal */ }
}

/** Spielt einen Ton ab (still, wenn abgeschaltet oder kein Web Audio). */
export function klang(art) {
  const t = TOENE[art];
  if (!t || !klaengeAn()) return;
  const jetzt = Date.now();
  if (zuletzt.art === art && jetzt - zuletzt.t < 250) return; // nicht doppelt, wenn mehrere gleichzeitig gehen/kommen
  zuletzt = { art, t: jetzt };
  (globalThis.__kfKlaenge ??= []).push(art); // für die Tests: welche Töne wurden gespielt
  try {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    ctx.resume?.().catch(() => {});
    const start = ctx.currentTime + 0.01;
    for (const [hz, ab, dauer] of t.noten) {
      const osz = ctx.createOscillator();
      const g = ctx.createGain();
      osz.type = 'sine';
      osz.frequency.value = hz;
      const a = start + ab;
      g.gain.setValueAtTime(0.0001, a);
      g.gain.exponentialRampToValueAtTime(t.lt, a + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, a + dauer);
      osz.connect(g).connect(ctx.destination);
      osz.start(a);
      osz.stop(a + dauer + 0.02);
    }
  } catch { /* kein Ton – nicht schlimm */ }
}
