// Link-Vorschau: Adresse prüfen (nur öffentliche Webseiten) und Titel/Beschreibung aus dem HTML lesen.
// Reine Funktionen, laufen unter Deno (Edge Function) und Node (Tests). Das Abrufen selbst steht in linkvorschau/index.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** IPv4 als vier Zahlen lesen („1.2.3.4“), sonst null. */
function v4(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const z = m.slice(1).map(Number);
  return z.every((n) => n <= 255) ? z : null;
}

/** true = keine öffentliche Adresse (Loopback, privat, Link-Local, Multicast, reserviert …) → niemals abrufen. */
export function ipGesperrt(ip: string): boolean {
  const s = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const a = v4(s);
  if (a) {
    const [x, y, z] = a;
    return x === 0 || x === 10 || x === 127 || x >= 224
      || (x === 100 && y >= 64 && y <= 127)        // gemeinsamer Carrier-Bereich
      || (x === 169 && y === 254)                   // Link-Local, Cloud-Metadaten
      || (x === 172 && y >= 16 && y <= 31)
      || (x === 192 && y === 168)
      || (x === 192 && y === 0 && z === 0)
      || (x === 198 && (y === 18 || y === 19));
  }
  if (!s.includes(':')) return true; // weder IPv4 noch IPv6: nicht anfassen
  if (s === '::' || s === '::1') return true;
  const abgebildet = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s); // IPv4 in IPv6
  if (abgebildet) return ipGesperrt(abgebildet[1]);
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(s)) return true; // andere Schreibweise: lieber sperren
  const erste = parseInt(s.split(':')[0] || '0', 16);
  return (erste & 0xfe00) === 0xfc00      // fc00::/7 privat
    || (erste & 0xffc0) === 0xfe80        // fe80::/10 Link-Local
    || (erste & 0xff00) === 0xff00        // Multicast
    || s.startsWith('64:ff9b:') || s.startsWith('2001:db8') || s.startsWith('100::');
}

/** Adresse aus dem Chat prüfen: nur http/https, keine Zugangsdaten, keine Sonderports, kein localhost/intern/IP-Adresse. */
export function urlPruefen(text: string): URL | null {
  if (typeof text !== 'string' || text.length > 2000) return null;
  let u: URL;
  try { u = new URL(text); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || h === 'localhost' || /\.(local|localhost|internal|lan|home|intranet|corp)$/.test(h)) return null;
  if (h.startsWith('[') || v4(h)) return null;       // IP-Adressen gar nicht erst
  if (/^\d+$/.test(h.replace(/\./g, ''))) return null; // Zahlenformen wie 2130706433
  return u;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function entitiesLesen(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const kurz = (t: string, n: number) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export interface Vorschau { titel: string; beschreibung: string; seite: string }

/** Titel, Beschreibung und Seitenname aus dem HTML (Open Graph, sonst <title> und description); leer = nichts Brauchbares. */
export function metaLesen(html: string): Vorschau | null {
  const kopf = html.slice(0, 200_000).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '');
  const meta = new Map<string, string>();
  for (const m of kopf.matchAll(/<meta\s+([^>]*?)\/?>/gi)) {
    const a: Record<string, string> = {};
    for (const p of m[1].matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) a[p[1].toLowerCase()] = p[2] ?? p[3] ?? p[4] ?? '';
    const key = (a.property ?? a.name ?? '').toLowerCase();
    if (key && a.content !== undefined && !meta.has(key)) meta.set(key, entitiesLesen(a.content));
  }
  const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(kopf);
  const titel = kurz(meta.get('og:title') ?? meta.get('twitter:title') ?? (tm ? entitiesLesen(tm[1]) : ''), 120);
  const beschreibung = kurz(meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description') ?? '', 200);
  const seite = kurz(meta.get('og:site_name') ?? '', 60);
  return titel || beschreibung ? { titel, beschreibung, seite } : null;
}
