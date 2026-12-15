// Läuft vor allem anderen (klassisches Script im <head>): setzt gespeicherten Modus und Farb-Theme sofort,
// damit beim Start nichts aufblitzt. Gespeichert wird nur auf diesem Gerät (localStorage), nie auf dem Server.
// SPDX-License-Identifier: AGPL-3.0-or-later
(function () {
  try {
    var r = document.documentElement, m = localStorage.getItem('kf_modus'), f = localStorage.getItem('kf_farbe');
    if (m === 'hell' || m === 'dunkel') r.dataset.modus = m;
    if (f && /^[a-z]+$/.test(f) && f !== 'indigo') r.dataset.farbe = f;
  } catch (e) { /* Speicher gesperrt: Standard */ }
})();
