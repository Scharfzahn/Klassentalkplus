-- 0035: Gruppe @shop zum Abonnieren und Einführung. Wer @shop eingeschaltet hat, wird erwähnt, wenn Admins "@shop" schreiben
-- (neue Schilder im Shop). Die Einführung zeigt die App beim ersten Start einmal (einfuehrung = gesehene Version).
-- Beides stellt jede Person nur bei sich selbst ein (wie share_read_receipts). Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles add column shop_ping boolean not null default false;
alter table public.profiles add column einfuehrung smallint not null default 0 check (einfuehrung between 0 and 100);
comment on column public.profiles.shop_ping is 'true = ich werde bei @shop erwähnt (Shop-News). Die Erwähnung wird in der App ausgewertet, nur Admins dürfen @shop schreiben.';
comment on column public.profiles.einfuehrung is 'Zuletzt gesehene Version der Einführung (0 = noch nie). Die App zeigt sie, solange der Wert unter ihrer aktuellen Version liegt.';
grant update (shop_ping, einfuehrung) on public.profiles to authenticated;
