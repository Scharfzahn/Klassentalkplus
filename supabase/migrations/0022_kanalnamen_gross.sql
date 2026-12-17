-- 0022: Kanalnamen dürfen auch Großbuchstaben enthalten (A–Z, Ä Ö Ü), z. B. "Mathe-Hausaufgaben".
-- Eindeutig bleibt der Name ohne Rücksicht auf Groß-/Kleinschreibung: "Allgemein" und "allgemein" gleichzeitig gibt es nicht.
-- Bestehende Namen (alle klein) bleiben gültig und unverändert.
-- SPDX-License-Identifier: AGPL-3.0-or-later
alter table public.channels drop constraint channels_name_check;
alter table public.channels add constraint channels_name_check check (name ~ '^[A-Za-z0-9äöüÄÖÜß_-]{1,30}$');
alter table public.channels drop constraint channels_name_key;
create unique index channels_name_key on public.channels (lower(name));
