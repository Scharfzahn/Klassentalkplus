// Laufende Programme auslesen – ohne Admin-Rechte und ohne native Zusatzpakete.
//   Windows: `tasklist` (billig, nur Namen und PIDs) alle paar Sekunden; Pfad und Befehlszeile holt ein einziges
//            PowerShell nur für PIDs, die neu dazugekommen sind (sonst würde PowerShell ständig CPU kosten).
//   Linux/macOS: `ps`.
// Gelesen wird nur, was der eigene Benutzer ohnehin sehen darf. Nichts wird gespeichert oder verschickt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFile } from 'node:child_process';

const lauf = (datei, args, ms = 15_000) => new Promise((ok, fehler) => {
  execFile(datei, args, { windowsHide: true, timeout: ms, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (e, out) => (e ? fehler(e) : ok(out)));
});

/** Ein CSV-Feld je Spalte, Anführungszeichen verdoppelt: "a","b ""c""" */
export function csvZeile(z) {
  const felder = [];
  const re = /"((?:[^"]|"")*)"(?:,|$)/g;
  let m;
  while ((m = re.exec(z))) felder.push(m[1].replace(/""/g, '"'));
  return felder;
}

/** Ausgabe von `tasklist /FO CSV /NH` → [{ name, pid }] */
export function tasklistLesen(text) {
  const liste = [];
  for (const z of text.split(/\r?\n/)) {
    if (!z.trim()) continue;
    const f = csvZeile(z);
    const pid = Number(f[1]);
    if (f[0] && Number.isInteger(pid)) liste.push({ name: f[0], pid });
  }
  return liste;
}

/** Ausgabe von `ps -A -o pid=,args=` → [{ name, pid, pfad, befehl }] */
export function psLesen(text) {
  const liste = [];
  for (const z of text.split('\n')) {
    const m = /^\s*(\d+)\s+(.+)$/.exec(z);
    if (!m) continue;
    const befehl = m[2];
    // Das Programm ist der Teil bis zum ersten " -" oder Ende (Pfade mit Leerzeichen bleiben so ganz)
    const pfad = befehl.split(/ --?[A-Za-z]/)[0];
    liste.push({ pid: Number(m[1]), name: pfad.split('/').pop(), pfad, befehl });
  }
  return liste;
}

const PS_ABFRAGE = (pids) => `$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;`
  + `Get-CimInstance Win32_Process -Filter "${pids.map((p) => `ProcessId=${p}`).join(' OR ')}" | `
  + 'ForEach-Object { [pscustomobject]@{ pid=$_.ProcessId; pfad=$_.ExecutablePath; befehl=$_.CommandLine } } | ConvertTo-Json -Compress';

/** Merkt sich Pfad/Befehlszeile je PID, damit PowerShell nur für Neues läuft. */
export function leser(plattform = process.platform) {
  const bekannt = new Map(); // pid → { pfad, befehl }
  let psLaeuft = false;
  return async function lesen() {
    if (plattform !== 'win32') return psLesen(await lauf('ps', ['-A', '-o', 'pid=,args=']));
    const liste = tasklistLesen(await lauf('tasklist', ['/FO', 'CSV', '/NH']));
    const da = new Set(liste.map((p) => p.pid));
    for (const pid of bekannt.keys()) if (!da.has(pid)) bekannt.delete(pid);
    const neu = liste.filter((p) => !bekannt.has(p.pid)).map((p) => p.pid);
    if (neu.length && !psLaeuft) {
      psLaeuft = true;
      try {
        for (let i = 0; i < neu.length; i += 150) { // Befehlszeile nicht zu lang werden lassen
          const teil = neu.slice(i, i + 150);
          let json = '';
          try { json = (await lauf('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_ABFRAGE(teil)], 30_000)).trim(); } catch { /* PowerShell gesperrt: nur Namen */ }
          const roh = json ? JSON.parse(json) : [];
          for (const r of Array.isArray(roh) ? roh : [roh]) bekannt.set(r.pid, { pfad: r.pfad ?? '', befehl: r.befehl ?? '' });
          for (const pid of teil) if (!bekannt.has(pid)) bekannt.set(pid, { pfad: '', befehl: '' }); // nicht lesbar (z. B. Systemprozess): nicht nochmal fragen
        }
      } catch { /* kaputte Ausgabe: beim nächsten Mal wieder */ } finally { psLaeuft = false; }
    }
    return liste.map((p) => ({ ...p, ...(bekannt.get(p.pid) ?? {}) }));
  };
}
