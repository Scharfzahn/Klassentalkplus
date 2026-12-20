-- 0038: Tags kosten Aura – einmal freischalten (20 Aura), danach beliebig oft ändern. Admins zahlen nie:
--   * Tag freischalten: Admins gratis (und ohne Freischalten nutzbar).
--   * Namensschilder aus dem Shop: Admins holen sie gratis (Preis 0 im Kauf, keine Aura-Abbuchung).
--   * Namensschild-Schwellen (10/25/50 Aura) und „Eigenes Bild“: für Admins aufgehoben.
--   * Der Tag „ADMN“ gehört den Admins, „MOD“ der Moderation (und den Admins) – niemand sonst darf sich so nennen.
-- Wer schon einen Tag hat, behält ihn und gilt als freigeschaltet. Hängt von 0027 (Tags), 0026/0028 (Schilder), 0030/0031 (Shop) ab.
-- Nichts Destruktives: neue Spalte, neue Funktionen, ersetzte Funktionen (gleiche Namen).
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles add column tag_frei boolean not null default false;
comment on column public.profiles.tag_frei is 'true = Tags freigeschaltet (bezahlt oder schon vorhanden). Schreiben nur über tag_freischalten(); Admins brauchen es nicht.';
update public.profiles set tag_frei = true where tag is not null;
-- Keine Update-Rechte auf tag_frei: die Spalte steht nicht in den Spalten-Rechten (grant update (…) aus 0027).

-- Preis (dieselbe Zahl steht zur Anzeige in app/js/tag.js)
create function private.tag_preis() returns integer
language sql immutable set search_path = '' as $$ select 20 $$;

-- Tag freischalten: zieht den Preis ab (Admins zahlen nichts). Gibt die neue Aura zurück.
create function public.tag_freischalten() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  p public.profiles;
begin
  if me is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('tag:' || me::text)); -- zwei Aufrufe gleichzeitig dürfen nicht doppelt zahlen
  select * into p from public.profiles where id = me;
  if p.tag_frei then raise exception 'Tags sind schon freigeschaltet.' using errcode = '23505'; end if;
  if p.role = 'admin' then
    update public.profiles set tag_frei = true where id = me;
    return private.aura_summe(me);
  end if;
  if private.aura_summe(me) < private.tag_preis() then
    raise exception 'Dafür brauchst du % Aura.', private.tag_preis() using errcode = '42501';
  end if;
  insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, -private.tag_preis(), me, now())
    on conflict (profile_id) do update set delta = public.aura_korrektur.delta - private.tag_preis();
  update public.profiles set tag_frei = true where id = me;
  return private.aura_summe(me);
end $$;
revoke all on function public.tag_freischalten() from public, anon;
grant execute on function public.tag_freischalten() to authenticated;

-- Tag, Symbol oder Farbe setzen/ändern: nur freigeschaltet (oder Admin). Ablegen (tag = null) und die Moderation
-- (tag_entfernen) laufen weiter ohne Freischaltung. „ADMN“ nur für Admins, „MOD“ nur für Moderation und Admins.
create function private.tag_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role <> 'admin' and not new.tag_frei
     and ((new.tag is not null and new.tag is distinct from old.tag)
          or new.tag_symbol is distinct from old.tag_symbol or new.tag_farbe is distinct from old.tag_farbe) then
    raise exception 'Für Tags musst du sie erst für % Aura freischalten.', private.tag_preis() using errcode = '42501';
  end if;
  if new.tag is not null and new.tag is distinct from old.tag then
    if new.tag = 'ADMN' and new.role <> 'admin' then
      raise exception 'Der Tag ADMN ist für Admins reserviert.' using errcode = '42501';
    end if;
    if new.tag = 'MOD' and new.role not in ('admin', 'moderator') then
      raise exception 'Der Tag MOD ist für die Moderation reserviert.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_tag_pruefen before update of tag, tag_symbol, tag_farbe on public.profiles
  for each row execute function private.tag_pruefen();

-- Namensschild-Schwelle: Admins brauchen keine Aura (ersetzt die Funktion aus 0026/0028)
create or replace function private.namensschild_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.namensschild is not null and new.namensschild is distinct from old.namensschild
     and new.role <> 'admin'
     and private.aura_summe(new.id) < private.namensschild_schwelle(new.namensschild) then
    raise exception 'Für dieses Namensschild brauchst du % Aura.', private.namensschild_schwelle(new.namensschild)
      using errcode = '42501';
  end if;
  return new;
end $$;

-- Eigenes Schild hochladen: Admins immer (ersetzt die Funktion aus 0028)
create or replace function private.darf_eigenes_schild() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'admin' or private.aura_summe((select auth.uid())) >= private.namensschild_schwelle('eigen')
$$;

-- Shop: Admins holen Schilder gratis (Eintrag mit Preis 0, keine Abbuchung). Sonst wie 0034.
create or replace function public.shop_kaufen(artikel uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a public.shop_artikel;
  kostet integer;
begin
  if me is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('shop:' || me::text)); -- zwei Käufe gleichzeitig dürfen nicht doppelt Aura ausgeben
  select * into a from public.shop_artikel
    where id = artikel and aktiv and (sichtbar_bis is null or sichtbar_bis > now());
  if not found then raise exception 'Dieses Schild gibt es nicht (mehr).' using errcode = 'P0002'; end if;
  if exists (select 1 from public.shop_kaeufe where user_id = me and artikel_id = artikel) then
    raise exception 'Hast du schon gekauft.' using errcode = '23505';
  end if;
  kostet := case when private.my_role() = 'admin' then 0 else a.preis end;
  if private.aura_summe(me) < kostet then
    raise exception 'Dafür brauchst du % Aura.', kostet using errcode = '42501';
  end if;
  insert into public.shop_kaeufe (user_id, artikel_id, preis) values (me, artikel, kostet);
  if kostet > 0 then
    insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, -kostet, me, now())
      on conflict (profile_id) do update set delta = public.aura_korrektur.delta - kostet;
  end if;
  return private.aura_summe(me);
end $$;
revoke all on function public.shop_kaufen(uuid) from public, anon;
grant execute on function public.shop_kaufen(uuid) to authenticated;
