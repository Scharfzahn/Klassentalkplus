-- 0048: Profilrahmen und Profildekos (wie bei Discord). Zwei neue Artikelarten im Shop:
--   * 'rahmen' (Profilrahmen): mehrere Bild-Ebenen rund um die ganze Profilkarte, vor und hinter der Karte.
--   * 'effekt' (Profildeko): eine Animation über der Profilkarte, die beim Öffnen einmal läuft und dann verschwindet.
--   * shop_artikel.teile: die Ebenen (Dateien in shop/ im Bucket namensschilder plus Lage/Dauer). Eingebaute Artikel haben
--     stattdessen einen Schlüssel als Pfad ('rahmen:katze', 'effekt:schnee'), die Bilder/Animationen liegen in der App.
--   * profiles.profil_rahmen_artikel / profil_effekt_artikel: was man trägt. Nur Gekauftes (auch Admins zahlen).
-- Hängt von 0030, 0039 und 0040 ab. Nichts Destruktives: neue Spalten, erweiterte Prüfregeln, ersetzte Reset-Funktion, sechs Shop-Zeilen.
-- SPDX-License-Identifier: AGPL-3.0-or-later

-- Ebenen prüfen: 1 bis 12 Objekte, jedes mit einer Bilddatei mit Transparenz im Ordner shop/
create function private.shop_teile_ok(teile jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare t jsonb;
begin
  if jsonb_typeof(teile) is distinct from 'array' or jsonb_array_length(teile) not between 1 and 12 or length(teile::text) > 8000 then
    return false;
  end if;
  for t in select value from jsonb_array_elements(teile) loop
    if jsonb_typeof(t) <> 'object' or coalesce(t ->> 'pfad', '') !~ '^shop/[0-9a-f-]{36}\.(png|webp|gif)$' then return false; end if;
  end loop;
  return true;
end $$;
revoke all on function private.shop_teile_ok(jsonb) from public, anon;
grant execute on function private.shop_teile_ok(jsonb) to authenticated, service_role;

alter table public.shop_artikel add column teile jsonb;
comment on column public.shop_artikel.teile is 'Ebenen eines hochgeladenen Profilrahmens / einer Profildeko (Dateien + Lage/Dauer); sonst null.';

alter table public.shop_artikel drop constraint shop_artikel_art_check;
alter table public.shop_artikel add constraint shop_artikel_art_check check (art in ('schild', 'deko', 'rahmen', 'effekt'));
comment on column public.shop_artikel.art is 'schild = Namensschild, deko = Avatar-Deko, rahmen = Profilrahmen, effekt = Profildeko (läuft beim Öffnen einmal).';

alter table public.shop_artikel drop constraint shop_artikel_pfad_check;
alter table public.shop_artikel add constraint shop_artikel_pfad_check check (
  (art = 'schild' and pfad ~ '^shop/[0-9a-f-]{36}\.(png|jpg|webp|gif|webm)$')
  or (art = 'deko' and (pfad ~ '^shop/[0-9a-f-]{36}\.(png|webp|gif|webm)$' or pfad ~ '^deko:[a-z0-9-]{2,24}$'))
  or (art in ('rahmen', 'effekt') and (pfad ~ '^shop/[0-9a-f-]{36}\.(png|webp|gif)$' or pfad ~ ('^' || art || ':[a-z0-9-]{2,24}$'))));
-- Hochgeladene Rahmen/Profildekos brauchen Ebenen, alles andere hat keine
alter table public.shop_artikel add constraint shop_artikel_teile_check check (
  case when art in ('rahmen', 'effekt') and pfad like 'shop/%' then teile is not null and private.shop_teile_ok(teile) else teile is null end);

alter table public.profiles
  add column profil_rahmen_artikel uuid references public.shop_artikel (id) on delete set null,
  add column profil_effekt_artikel uuid references public.shop_artikel (id) on delete set null;
comment on column public.profiles.profil_rahmen_artikel is 'Getragener Profilrahmen (shop_artikel mit art = rahmen) oder null.';
comment on column public.profiles.profil_effekt_artikel is 'Getragene Profildeko (shop_artikel mit art = effekt) oder null.';
grant update (profil_rahmen_artikel, profil_effekt_artikel) on public.profiles to authenticated;

create function private.shop_profil_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.profil_rahmen_artikel is not null and new.profil_rahmen_artikel is distinct from old.profil_rahmen_artikel
     and not exists (select 1 from public.shop_kaeufe k join public.shop_artikel a on a.id = k.artikel_id
                     where k.user_id = new.id and k.artikel_id = new.profil_rahmen_artikel and a.art = 'rahmen') then
    raise exception 'Diesen Rahmen hast du nicht gekauft.' using errcode = '42501';
  end if;
  if new.profil_effekt_artikel is not null and new.profil_effekt_artikel is distinct from old.profil_effekt_artikel
     and not exists (select 1 from public.shop_kaeufe k join public.shop_artikel a on a.id = k.artikel_id
                     where k.user_id = new.id and k.artikel_id = new.profil_effekt_artikel and a.art = 'effekt') then
    raise exception 'Diese Profildeko hast du nicht gekauft.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_shop_profil_pruefen before update of profil_rahmen_artikel, profil_effekt_artikel on public.profiles
  for each row execute function private.shop_profil_pruefen();

-- Admin-Reset (0040): legt jetzt auch Rahmen und Profildeko ab; sonst unverändert
create or replace function public.admin_shop_zuruecksetzen() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  zurueck integer;
begin
  if me is null or private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen das zurücksetzen.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('shop:' || me::text));
  update public.profiles set namensschild_artikel = null, avatar_deko_artikel = null,
    profil_rahmen_artikel = null, profil_effekt_artikel = null where id = me;
  select coalesce(sum(preis), 0) into zurueck from public.shop_kaeufe where user_id = me;
  delete from public.shop_kaeufe where user_id = me;
  if zurueck > 0 then
    insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, zurueck, me, now())
      on conflict (profile_id) do update set delta = public.aura_korrektur.delta + zurueck;
  end if;
  return private.aura_summe(me);
end $$;

insert into public.shop_artikel (name, beschreibung, preis, pfad, art, kategorie, position) values
  ('Katze',        'Eine Katze hält dein Profil fest.',           35, 'rahmen:katze',    'rahmen', 'Profilrahmen', 1),
  ('Sternennacht', 'Mond, Wolken und Sterne um dein Profil.',     30, 'rahmen:sterne',   'rahmen', 'Profilrahmen', 2),
  ('Blätterranke', 'Dein Profil wächst zu.',                      25, 'rahmen:ranken',   'rahmen', 'Profilrahmen', 3),
  ('Schneefall',   'Beim Öffnen schneit es über dein Profil.',    20, 'effekt:schnee',   'effekt', 'Profildeko', 1),
  ('Konfetti',     'Beim Öffnen regnet es Konfetti.',             20, 'effekt:konfetti', 'effekt', 'Profildeko', 2),
  ('Funkenflug',   'Beim Öffnen steigen glühende Funken auf.',    25, 'effekt:funken',   'effekt', 'Profildeko', 3);
