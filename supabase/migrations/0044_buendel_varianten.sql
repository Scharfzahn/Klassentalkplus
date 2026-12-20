-- 0044: Bundles mit Varianten. Liegen mehrere Varianten derselben Gruppe (0041, z. B. Lichtschwert Blau und Grün) in einem Bundle,
-- wählt der Käufer standardmäßig GENAU EINE davon aus (der Bundle-Preis bleibt gleich). Mit varianten_alle = true bekommt er stattdessen alle.
-- Preis und anteiliger Nachlass bei Teilbesitz (0042) gelten für die Artikel, die der Käufer tatsächlich bekommt.
-- Ersetzt shop_buendel_kaufen(uuid) durch shop_buendel_kaufen(buendel, wahl); ohne Varianten im Bundle verhält es sich wie vorher.
-- Hängt von 0041/0042 ab. Nichts Destruktives an Daten (nur die alte Funktionsfassung wird ersetzt).
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.shop_buendel add column varianten_alle boolean not null default false;
comment on column public.shop_buendel.varianten_alle is 'true: Käufer bekommt alle Varianten einer Gruppe im Bundle; false: er wählt je Gruppe genau eine aus.';

drop function public.shop_buendel_kaufen(uuid);
create function public.shop_buendel_kaufen(buendel uuid, wahl uuid[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  b public.shop_buendel;
  slot_ids uuid[];
  feste_ids uuid[];
  ids uuid[];
  summe_alle integer;
  summe_fehlt integer;
  zu_zahlen integer;
  verteilt integer := 0;
  anteil integer;
  erste uuid;
  r record;
begin
  if me is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('shop:' || me::text)); -- gleiche Sperre wie shop_kaufen
  select * into b from public.shop_buendel
    where id = buendel and aktiv and (sichtbar_bis is null or sichtbar_bis > now());
  if not found then raise exception 'Dieses Bundle gibt es nicht (mehr).' using errcode = 'P0002'; end if;

  -- Artikel mit Auswahl ("slot": mindestens zwei Varianten derselben Gruppe und Art im Bundle) und feste Artikel
  select coalesce(array_agg(x.id) filter (where x.slot), '{}'), coalesce(array_agg(x.id) filter (where not x.slot), '{}')
    into slot_ids, feste_ids
    from (select a.id,
                 (not b.varianten_alle and a.gruppe is not null and count(*) over (partition by a.art, a.gruppe) >= 2) as slot
            from public.shop_buendel_artikel ba
            join public.shop_artikel a on a.id = ba.artikel_id
           where ba.buendel_id = buendel) x;
  if cardinality(slot_ids) = 0 then wahl := null; end if;
  if exists (select 1 from unnest(coalesce(wahl, '{}'::uuid[])) w where w <> all (slot_ids)) then
    raise exception 'Diese Auswahl gehört nicht zum Bundle.' using errcode = '22023';
  end if;
  if exists (select 1 from (select a.art, a.gruppe, count(*) filter (where a.id = any (coalesce(wahl, '{}'::uuid[]))) as n
                              from public.shop_artikel a where a.id = any (slot_ids) group by a.art, a.gruppe) g where g.n <> 1) then
    raise exception 'Bitte wähle bei jeder Variante genau eine aus.' using errcode = '22023';
  end if;
  ids := feste_ids || coalesce((select array_agg(distinct w) from unnest(coalesce(wahl, '{}'::uuid[])) w), '{}');

  select coalesce(sum(a.preis), 0), coalesce(sum(a.preis) filter (where k.artikel_id is null), 0)
    into summe_alle, summe_fehlt
    from public.shop_artikel a
    left join public.shop_kaeufe k on k.artikel_id = a.id and k.user_id = me
    where a.id = any (ids);
  if not exists (select 1 from public.shop_artikel a where a.id = any (ids)
                   and not exists (select 1 from public.shop_kaeufe k where k.user_id = me and k.artikel_id = a.id)) then
    raise exception 'Du hast schon alles aus diesem Bundle gekauft.' using errcode = '23505';
  end if;
  zu_zahlen := case when summe_alle = 0 then b.preis else round(b.preis::numeric * summe_fehlt / summe_alle)::integer end;
  if private.aura_summe(me) < zu_zahlen then
    raise exception 'Dafür brauchst du % Aura.', zu_zahlen using errcode = '42501';
  end if;
  -- fehlende Artikel eintragen, gezahlten Betrag anteilig verteilt (Rundungsrest beim ersten)
  for r in
    select a.id, a.preis from public.shop_artikel a
      where a.id = any (ids)
        and not exists (select 1 from public.shop_kaeufe k where k.user_id = me and k.artikel_id = a.id)
      order by a.created_at, a.id
  loop
    anteil := case when summe_fehlt = 0 then 0 else floor(zu_zahlen::numeric * r.preis / summe_fehlt)::integer end;
    if erste is null then erste := r.id; end if;
    verteilt := verteilt + anteil;
    insert into public.shop_kaeufe (user_id, artikel_id, preis) values (me, r.id, anteil);
  end loop;
  if zu_zahlen > verteilt then
    update public.shop_kaeufe set preis = preis + (zu_zahlen - verteilt) where user_id = me and artikel_id = erste;
  end if;
  if zu_zahlen > 0 then
    insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, -zu_zahlen, me, now())
      on conflict (profile_id) do update set delta = public.aura_korrektur.delta - zu_zahlen;
  end if;
  return private.aura_summe(me);
end $$;
revoke all on function public.shop_buendel_kaufen(uuid, uuid[]) from public, anon;
grant execute on function public.shop_buendel_kaufen(uuid, uuid[]) to authenticated;
