-- 0030: Shop für Namensschilder. Admins laden Schilder hoch (Bild, GIF oder WebM) und legen einen Aura-Preis fest.
-- Mitglieder kaufen mit Aura (wird abgezogen: über aura_korrektur, damit alle Summen stimmen) und tragen gekaufte Schilder.
-- Hängt von 0024 (Aura), 0028/0029 (Bucket namensschilder) ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.shop_artikel (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 40),
  beschreibung text check (char_length(beschreibung) <= 120),
  preis        integer not null check (preis between 0 and 100000),
  pfad         text not null check (pfad ~ '^shop/[0-9a-f-]{36}\.(png|jpg|webp|gif|webm)$'),
  aktiv        boolean not null default true,
  erstellt_von uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);
comment on table public.shop_artikel is 'Namensschilder im Shop. Anlegen, ändern, löschen nur Admins; kaufen über shop_kaufen().';
alter table public.shop_artikel enable row level security;
create policy shop_artikel_select on public.shop_artikel for select to authenticated using (private.is_member());
create policy shop_artikel_insert on public.shop_artikel for insert to authenticated with check (private.my_role() = 'admin');
create policy shop_artikel_update on public.shop_artikel for update to authenticated using (private.my_role() = 'admin') with check (private.my_role() = 'admin');
create policy shop_artikel_delete on public.shop_artikel for delete to authenticated using (private.my_role() = 'admin');
grant select, insert, update, delete on public.shop_artikel to authenticated;

create table public.shop_kaeufe (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  artikel_id uuid not null references public.shop_artikel (id) on delete cascade,
  preis      integer not null,
  created_at timestamptz not null default now(),
  primary key (user_id, artikel_id)
);
comment on table public.shop_kaeufe is 'Wer hat was gekauft. Schreiben nur über shop_kaufen().';
alter table public.shop_kaeufe enable row level security;
create policy shop_kaeufe_select on public.shop_kaeufe for select to authenticated
  using (user_id = (select auth.uid()) or private.is_staff());
grant select on public.shop_kaeufe to authenticated;

-- Kaufen: genug Aura? noch nicht gekauft? → Kauf eintragen, Aura abziehen. Gibt die neue Aura zurück.
create function public.shop_kaufen(artikel uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a public.shop_artikel;
begin
  if me is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('shop:' || me::text)); -- zwei Käufe gleichzeitig dürfen nicht doppelt Aura ausgeben
  select * into a from public.shop_artikel where id = artikel and aktiv;
  if not found then raise exception 'Dieses Schild gibt es nicht (mehr).' using errcode = 'P0002'; end if;
  if exists (select 1 from public.shop_kaeufe where user_id = me and artikel_id = artikel) then
    raise exception 'Hast du schon gekauft.' using errcode = '23505';
  end if;
  if private.aura_summe(me) < a.preis then
    raise exception 'Dafür brauchst du % Aura.', a.preis using errcode = '42501';
  end if;
  insert into public.shop_kaeufe (user_id, artikel_id, preis) values (me, artikel, a.preis);
  insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, -a.preis, me, now())
    on conflict (profile_id) do update set delta = public.aura_korrektur.delta - a.preis;
  return private.aura_summe(me);
end $$;
revoke all on function public.shop_kaufen(uuid) from public, anon;
grant execute on function public.shop_kaufen(uuid) to authenticated;

-- Tragen: nur gekaufte Schilder
alter table public.profiles add column namensschild_artikel uuid references public.shop_artikel (id) on delete set null;
grant update (namensschild_artikel) on public.profiles to authenticated;

create function private.shop_schild_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.namensschild_artikel is not null and new.namensschild_artikel is distinct from old.namensschild_artikel
     and not exists (select 1 from public.shop_kaeufe where user_id = new.id and artikel_id = new.namensschild_artikel) then
    raise exception 'Dieses Schild hast du nicht gekauft.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_shop_schild_pruefen before update of namensschild_artikel on public.profiles
  for each row execute function private.shop_schild_pruefen();

-- Shop-Bilder: Ordner shop/ im Bucket namensschilder, hochladen nur Admins (löschen: Regel aus 0028, Admins/Moderatoren)
create policy namensschilder_shop_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'namensschilder' and (storage.foldername(name))[1] = 'shop' and private.my_role() = 'admin');
