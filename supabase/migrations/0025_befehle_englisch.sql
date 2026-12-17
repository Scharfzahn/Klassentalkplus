-- 0025: Befehle auch auf Englisch: /poll (= /umfrage) und /help (= /hilfe).
-- /event, /mute und /sticker heißen schon englisch; deutsche Namen (/termin, /stumm) bleiben.
-- Nur zusätzliche Aliase, nichts wird entfernt.
-- SPDX-License-Identifier: AGPL-3.0-or-later
update public.bots set aliases = array(select distinct a from unnest(aliases || array['poll']) a order by a) where slug = 'umfrage';
update public.bots set aliases = array(select distinct a from unnest(aliases || array['help']) a order by a) where slug = 'hilfe';
