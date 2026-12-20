-- 0040: Admin-Reset zum Testen. Admins können bei SICH SELBST zurückgeben:
--   * admin_shop_zuruecksetzen(): alle Shop-Käufe (Schilder, Dekos, später Bundles) – die gezahlte Aura kommt zurück,
--     getragenes Schild und getragene Deko werden abgelegt.
--   * admin_tag_zuruecksetzen(): Tag ablegen und Tags wieder sperren; waren sie freigeschaltet, kommen die 20 Aura zurück
--     (auch wenn der Tag schon vor Migration 0038 da war – dann ist das ein kleines Geschenk).
-- Nur für Admins und nur für das eigene Konto; nichts anderes wird angefasst. Hängt von 0030/0038/0039 ab.
-- Nichts Destruktives an fremden Daten: zwei neue Funktionen.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create function public.admin_shop_zuruecksetzen() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  zurueck integer;
begin
  if me is null or private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen das zurücksetzen.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('shop:' || me::text));
  update public.profiles set namensschild_artikel = null, avatar_deko_artikel = null where id = me;
  select coalesce(sum(preis), 0) into zurueck from public.shop_kaeufe where user_id = me;
  delete from public.shop_kaeufe where user_id = me;
  if zurueck > 0 then
    insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, zurueck, me, now())
      on conflict (profile_id) do update set delta = public.aura_korrektur.delta + zurueck;
  end if;
  return private.aura_summe(me);
end $$;
revoke all on function public.admin_shop_zuruecksetzen() from public, anon;
grant execute on function public.admin_shop_zuruecksetzen() to authenticated;

create function public.admin_tag_zuruecksetzen() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  war_frei boolean;
begin
  if me is null or private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen das zurücksetzen.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('tag:' || me::text));
  select tag_frei into war_frei from public.profiles where id = me;
  -- Tag leeren: dafür kurz „freigeschaltet“ (sonst sperrt der Trigger auch das Leeren von Symbol und Farbe), danach wieder sperren
  update public.profiles set tag_frei = true where id = me;
  update public.profiles set tag = null, tag_symbol = null, tag_farbe = null where id = me;
  update public.profiles set tag_frei = false where id = me;
  if war_frei then
    insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, private.tag_preis(), me, now())
      on conflict (profile_id) do update set delta = public.aura_korrektur.delta + private.tag_preis();
  end if;
  return private.aura_summe(me);
end $$;
revoke all on function public.admin_tag_zuruecksetzen() from public, anon;
grant execute on function public.admin_tag_zuruecksetzen() to authenticated;
