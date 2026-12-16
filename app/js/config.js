// Einstellungen. Alles hier ist öffentlich (der "publishable key" darf im Browser stehen –
// geschützt sind die Daten durch Row Level Security in der Datenbank).
// SPDX-License-Identifier: AGPL-3.0-or-later
export const cfg = {
  supabaseUrl: 'https://cxqdcbdijcksawqydyrh.supabase.co',
  supabaseKey: 'sb_publishable_D8JYplytWytyicH7gDxOSQ_AlXlrHZl',
  // Dein Schulplaner (dort liegt /verbinden/klassentalk)
  schulplanerUrl: 'https://schulplaner.cyou',
  // Sprachkanäle (WebRTC): STUN-Server, damit sich Geräte hinter Routern finden. Für Schulnetz/Mobilfunk kann später ein
  // TURN-Server dazukommen: { urls: 'turn:…', username, credential } – Zugangsdaten dann nicht hier, sondern über eine Funktion holen.
  iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
  quellcodeUrl: 'https://github.com/Scharfzahn/Klassentalkplus',
};
