// Service Worker: App-Hülle zwischenspeichern, damit KlassenTalk+ schnell startet und
// ohne Netz zumindest die Oberfläche zeigt. Daten (Supabase) werden NIE zwischengespeichert.
// SPDX-License-Identifier: AGPL-3.0-or-later
const VERSION = 'kf-v74';
const HUELLE = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/main.js', 'js/auth.js', 'js/config.js', 'js/util.js', 'js/chat.js', 'js/ui.js', 'js/ui-chat.js', 'js/ui-admin.js',
  'js/status.js', 'js/lesen.js', 'js/ui-status.js', 'js/ui-lesen.js',
  'js/ui-wischen.js', 'js/ui-sticker.js', 'js/zip.js', 'js/ui-bots.js', 'js/sprache.js', 'js/ui-sprache.js', 'js/icons.js',
  'js/avatar.js', 'js/aktivitaet.js', 'js/ui-profil.js', 'js/ui-profil-ansicht.js', 'js/markdown.js', 'js/dateien.js', 'js/ui-dateien.js', 'js/ui-werkzeuge.js', 'js/sprachraum.js', 'js/ui-sprachraum.js', 'js/theme-start.js', 'js/theme.js', 'js/ui-theme.js', 'js/klaenge.js', 'js/namensschild.js', 'js/ui-reaktionen.js', 'js/ui-emoji.js', 'js/emoji-daten.js', 'js/tag.js', 'js/ui-shop.js', 'js/ui-einstellungen.js', 'js/ui-einfuehrung.js',
  'vendor/supabase.js', 'img/icon.svg', 'img/schulplaner.svg', 'img/icon-192.png', 'img/klasse8t-bot.jpg',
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
