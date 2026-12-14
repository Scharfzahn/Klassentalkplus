// Einstellungen. Alles hier ist öffentlich (der "publishable key" darf im Browser stehen –
// geschützt sind die Daten durch Row Level Security in der Datenbank).
// SPDX-License-Identifier: AGPL-3.0-or-later
export const cfg = {
  supabaseUrl: 'https://platzhalter.supabase.co',
  supabaseKey: 'sb_publishable_REPLACE_ME',
  // Dein Schulplaner (dort liegt /verbinden/klassenfunk)
  schulplanerUrl: 'https://schulplaner.cyou',
  quellcodeUrl: 'https://github.com/Scharfzahn/Klassenfunkplus',
};
