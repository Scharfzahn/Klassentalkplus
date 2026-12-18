-- 0034: Shop-Schilder ausblenden. Admins blenden ein Schild von Hand aus (aktiv = false) oder legen fest,
-- bis wann es sichtbar ist (sichtbar_bis). Danach sehen es nur noch Admins und können es wieder einblenden.
-- Gekaufte Schilder bleiben im Besitz und werden weiter getragen; nur NEUES Kaufen ist dann nicht mehr möglich.
-- Die Zeile bleibt für alle lesbar (nötig, damit das getragene Schild anderer Personen angezeigt wird);
-- das Kaufen sperrt die Datenbank selbst (shop_kaufen). Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.shop_artikel add column sichtbar_bis timestamptz;
comment on column public.shop_artikel.sichtbar_bis is 'Ab diesem Zeitpunkt ist das Schild im Shop ausgeblendet (nur Admins sehen es). NULL = unbegrenzt. Von Hand ausblenden: aktiv = false.';

-- Kaufen: wie 0030, aber nur Schilder, die gerade sichtbar sind.
create or replace function public.shop_kaufen(artikel uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a public.shop_artikel;
begin
  if me is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('shop:' || me::text)); -- zwei Käufe gleichzeitig dürfen nicht doppelt Aura ausgeben
  select * into a from public.shop_artikel
    where id = artikel and aktiv and (sichtbar_bis is null or sichtbar_bis > now());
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
