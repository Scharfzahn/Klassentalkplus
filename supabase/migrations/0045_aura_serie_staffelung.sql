-- 0045: Tägliche Aura wächst mit der Serie (Tage am Stück, Tag nach deutscher Zeit) und ist nach vier Wochen am Deckel:
--   Woche 1 (Tag 1–6):   1 Aura pro Tag      Woche 2 (Tag 8–13):   2 Aura pro Tag
--   Woche 3 (Tag 15–20): 3 Aura pro Tag      ab Woche 4 (Tag 22+): 4 Aura pro Tag (mehr wird es nicht)
--   Jeder 7. Tag der Serie (7, 14, 21, 28 …): 7 Aura statt der Tagesmenge (1 täglich + 6 als Serien-Bonus).
-- Vorher gab es ab dem 7. Tag JEDEN Tag +5 extra (rollendes Fenster). Eine Lücke von einem Tag setzt die Serie auf 1 zurück.
-- Bereits gezahlte Belohnungen bleiben unverändert. Ersetzt nur aura_taeglich(). Hängt von 0033 ab.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create or replace function public.aura_taeglich() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  heute date := (now() at time zone 'Europe/Berlin')::date;
  vorher integer := 0;  -- Tage am Stück bis gestern
  tag integer;          -- heutiger Tag der Serie
  menge integer;
  n integer; s integer := 0;
begin
  if me is null or not private.is_member() then return jsonb_build_object('menge', 0, 'serie', 0); end if;
  if exists (select 1 from public.aura_belohnungen where profile_id = me and art = 'taeglich' and bezug = heute::text) then
    return jsonb_build_object('menge', 0, 'serie', 0); -- heute schon abgeholt
  end if;
  while vorher < 400 and exists (select 1 from public.aura_belohnungen where profile_id = me and art = 'taeglich' and bezug = (heute - (vorher + 1))::text) loop
    vorher := vorher + 1;
  end loop;
  tag := vorher + 1;
  menge := case when tag % 7 = 0 then 1 else least((tag + 6) / 7, 4) end; -- Woche 1 → 1, Woche 2 → 2, Woche 3 → 3, ab Woche 4 → 4
  n := private.aura_belohnen(me, 'taeglich', heute::text, menge);
  if n > 0 and tag % 7 = 0 then
    s := private.aura_belohnen(me, 'serie', heute::text, 6); -- zusammen 7 Aura am 7., 14., 21. … Tag
  end if;
  return jsonb_build_object('menge', n, 'serie', s);
end $$;
revoke all on function public.aura_taeglich() from public, anon;
grant execute on function public.aura_taeglich() to authenticated;
