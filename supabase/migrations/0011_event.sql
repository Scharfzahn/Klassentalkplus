-- 0011: /event – Termin mit Aufgaben („Wer macht was“). Die Liste lebt in WerMachtWas (Server „klasse8t“); die Karte im Chat ist
-- eine Umfrage-Nachricht (kind 'poll') mit payload.event = true, payload.options = Aufgaben, payload.max = Höchstzahlen,
-- payload.wmw = { list_id, items[], url }. Angelegt und eingetragen wird über die Edge Functions "bot" und "event".
-- Hier fehlt nur der Befehl für /hilfe, Vorschläge und den Verteiler.
-- SPDX-License-Identifier: AGPL-3.0-or-later
insert into public.bots (slug, display_name, command, aliases, description, usage, min_role) values
  ('event', 'Event', 'event', '{termin}', 'Legt einen Termin mit Aufgaben an (auch in WerMachtWas); jede Person übernimmt per Knopf, was sie mitbringt oder macht.',
   '/event Titel | Datum | Aufgabe (Anzahl) | Aufgabe …', 'member')
on conflict (slug) do nothing;
