-- 0042: Shop-Bundles. Admins fassen mehrere Artikel zu einem Paket mit eigenem (günstigerem) Preis zusammen.
-- Kaufen über shop_buendel_kaufen(): Wer einzelne Artikel schon besitzt, zahlt nur anteilig für den Rest
-- (Preis * Summe der fehlenden Einzelpreise / Summe aller Einzelpreise). Die Artikel landen einzeln in shop_kaeufe
-- (Preis anteilig verteilt, Summe = gezahlter Betrag), damit Tragen und Admin-Reset wie gewohnt funktionieren.
-- Hängt von 0030 (Shop) ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.shop_buendel (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 40),
  beschreibung text check (char_length(beschreibung) <= 120),
  preis        integer not null check (preis between 0 and 100000),
  aktiv        boolean not null default true,
  sichtbar_bis timestamptz,
  position     integer not null default 0,
  erstellt_von uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);
comment on table public.shop_buendel is 'Pakete aus mehreren Shop-Artikeln zu einem Gesamtpreis. Schreiben nur Admins; kaufen über shop_buendel_kaufen().';
alter table public.shop_buendel enable row level security;
create policy shop_buendel_select on public.shop_buendel for select to authenticated using (private.is_member());
create policy shop_buendel_insert on public.shop_buendel for insert to authenticated with check (private.my_role() = 'admin');
create policy shop_buendel_update on public.shop_buendel for update to authenticated using (private.my_role() = 'admin') with check (private.my_role() = 'admin');
create policy shop_buendel_delete on public.shop_buendel for delete to authenticated using (private.my_role() = 'admin');
grant select, insert, update, delete on public.shop_buendel to authenticated;

create table public.shop_buendel_artikel (
  buendel_id uuid not null references public.shop_buendel (id) on delete cascade,
  artikel_id uuid not null references public.shop_artikel (id) on delete cascade,
  primary key (buendel_id, artikel_id)
);
create index shop_buendel_artikel_artikel_idx on public.shop_buendel_artikel (artikel_id);
alter table public.shop_buendel_artikel enable row level security;
create policy shop_buendel_artikel_select on public.shop_buendel_artikel for select to authenticated using (private.is_member());
create policy shop_buendel_artikel_insert on public.shop_buendel_artikel for insert to authenticated with check (private.my_role() = 'admin');
create policy shop_buendel_artikel_delete on public.shop_buendel_artikel for delete to authenticated using (private.my_role() = 'admin');
grant select, insert, delete on public.shop_buendel_artikel to authenticated;

create function public.shop_buendel_kaufen(buendel uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  b public.shop_buendel;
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
  select coalesce(sum(a.preis), 0),
         coalesce(sum(a.preis) filter (where k.artikel_id is null), 0)
    into summe_alle, summe_fehlt
    from public.shop_buendel_artikel ba
    join public.shop_artikel a on a.id = ba.artikel_id
    left join public.shop_kaeufe k on k.artikel_id = a.id and k.user_id = me
    where ba.buendel_id = buendel;
  if not exists (select 1 from public.shop_buendel_artikel ba
                 where ba.buendel_id = buendel
                   and not exists (select 1 from public.shop_kaeufe k where k.user_id = me and k.artikel_id = ba.artikel_id)) then
    raise exception 'Du hast schon alles aus diesem Bundle gekauft.' using errcode = '23505';
  end if;
  zu_zahlen := case when summe_alle = 0 then b.preis else round(b.preis::numeric * summe_fehlt / summe_alle)::integer end;
  if private.aura_summe(me) < zu_zahlen then
    raise exception 'Dafür brauchst du % Aura.', zu_zahlen using errcode = '42501';
  end if;
  -- fehlende Artikel eintragen, gezahlten Betrag anteilig verteilt (Rundungsrest beim ersten)
  for r in
    select a.id, a.preis from public.shop_buendel_artikel ba
      join public.shop_artikel a on a.id = ba.artikel_id
      where ba.buendel_id = buendel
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
revoke all on function public.shop_buendel_kaufen(uuid) from public, anon;
grant execute on function public.shop_buendel_kaufen(uuid) to authenticated;
