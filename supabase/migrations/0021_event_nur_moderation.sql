-- 0021: /event (Alias /termin) ist nicht mehr für Mitglieder gedacht: Termine anlegen dürfen nur Moderation und Admins.
-- Mitmachen bei einem Termin („Ich mach das“, Eintragen in die Liste) bleibt für alle Mitglieder möglich – das läuft
-- über die Edge Function "event" und hängt nicht an diesem Rang. Die Funktion "bot" prüft bots.min_role, die App
-- blendet /event in der Vorschlagsliste und bei /hilfe für Mitglieder von selbst aus.
-- SPDX-License-Identifier: AGPL-3.0-or-later
update public.bots set min_role = 'moderator' where slug = 'event';
