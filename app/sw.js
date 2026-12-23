// Service Worker: App-Hülle zwischenspeichern, damit KlassenTalk+ schnell startet und
// ohne Netz zumindest die Oberfläche zeigt. Daten (Supabase) werden NIE zwischengespeichert.
// SPDX-License-Identifier: AGPL-3.0-or-later
const VERSION = 'kf-v101';
const HUELLE = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/main.js', 'js/auth.js', 'js/config.js', 'js/util.js', 'js/chat.js', 'js/ui.js', 'js/ui-chat.js', 'js/ui-admin.js',
  'js/status.js', 'js/lesen.js', 'js/ui-status.js', 'js/ui-lesen.js',
  'js/ui-wischen.js', 'js/ui-sticker.js', 'js/zip.js', 'js/ui-bots.js', 'js/sprache.js', 'js/ui-sprache.js', 'js/icons.js',
  'js/avatar.js', 'js/aktivitaet.js', 'js/ui-profil.js', 'js/ui-profil-ansicht.js', 'js/markdown.js', 'js/dateien.js', 'js/ui-dateien.js', 'js/ui-werkzeuge.js', 'js/sprachraum.js', 'js/ui-sprachraum.js', 'js/theme-start.js', 'js/theme.js', 'js/ui-theme.js', 'js/klaenge.js', 'js/namensschild.js', 'js/deko.js', 'js/ui-deko.js', 'js/profildeko.js', 'js/profildeko-paket.js', 'js/ui-reaktionen.js', 'js/ui-emoji.js', 'js/emoji-daten.js', 'js/tag.js', 'js/ui-shop.js', 'js/ui-einstellungen.js', 'js/ui-einfuehrung.js', 'js/push.js', 'js/ui-push.js', 'js/haptik-flaechen.js', 'js/ui-schulplaner.js', 'js/pc.js',
  'vendor/supabase.js', 'img/icon.svg', 'img/schulplaner.svg', 'img/icon-192.png', 'img/klasse8t-bot.jpg',
  'img/rahmen/katze-oben-hinten.svg', 'img/rahmen/katze-oben-vorn.svg', 'img/rahmen/katze-unten-hinten.svg', 'img/rahmen/katze-unten-vorn.svg', 'img/rahmen/ranken-oben-hinten.svg', 'img/rahmen/ranken-oben-vorn.svg', 'img/rahmen/ranken-unten-hinten.svg', 'img/rahmen/ranken-unten-vorn.svg', 'img/rahmen/sterne-oben-hinten.svg', 'img/rahmen/sterne-oben-vorn.svg', 'img/rahmen/sterne-unten-hinten.svg', 'img/rahmen/sterne-unten-vorn.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(HUELLE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// Eigene Dateien: erst Netz (damit Updates sofort ankommen), sonst Zwischenspeicher.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase & Co. nie anfassen
  if (e.request.headers.has('range') || url.pathname.endsWith('.webm')) return; // Videos: Teil-Anfragen direkt (Safari braucht sie zum Abspielen und Wiederholen)
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((r) => { // immer beim Server nachfragen (Pages erlaubt sonst 10 min Zwischenspeicher)
      if (r.ok) { const kopie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, kopie)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});

// Push (9d): Die Mitteilung kommt verschlüsselt von der Edge Function `push` und enthält nie den Nachrichtentext
// ({ titel, text, url, tag }). Es wird immer eine Mitteilung gezeigt (iOS und Chrome verlangen das für jede Push).
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const titel = String(d.titel || 'KlassenTalk+').slice(0, 100);
  e.waitUntil(self.registration.showNotification(titel, {
    body: String(d.text || '').slice(0, 200),
    icon: 'img/icon-192.png',
    badge: 'img/icon-192.png',
    tag: typeof d.tag === 'string' ? d.tag.slice(0, 80) : undefined, // gleicher Kanal = eine Mitteilung wird ersetzt
    renotify: typeof d.tag === 'string',
    data: { url: typeof d.url === 'string' ? d.url : './' },
  }));
});

// Tipp auf die Mitteilung: Adressen der eigenen App (./#/k/…) holen ein offenes Fenster nach vorn und springen zum Kanal;
// fremde Adressen (z. B. der Schulplaner) werden immer in einem neuen Fenster geöffnet – das App-Fenster bleibt unberührt.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let ziel;
  try { ziel = new URL(e.notification.data?.url || './', self.registration.scope).href; } catch { ziel = new URL('./', self.registration.scope).href; }
  const eigene = ziel.startsWith(self.registration.scope);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (fenster) => {
    const offen = eigene && fenster.find((c) => c.url.startsWith(self.registration.scope));
    if (offen) {
      try { await offen.focus(); await offen.navigate(ziel); return; } catch { /* Fenster nicht steuerbar: neu öffnen */ }
    }
    await self.clients.openWindow(ziel);
  }));
});
