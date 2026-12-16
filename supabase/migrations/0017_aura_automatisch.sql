-- 0017: Aura automatisch erkennen. Wer „Danke“, „thx“ usw. schreibt (kurze Nachricht, höchstens 120 Zeichen), gibt Aura:
--  * als Antwort auf eine Nachricht → an deren Autorin/Autor (message_id = die beantwortete Nachricht)
--  * sonst, wenn eine Person mit @Name erwähnt ist → an diese Person (message_id = die Dankes-Nachricht selbst)
-- Es gelten dieselben Regeln wie bei give_aura (nicht an sich selbst, nicht an Bots, 1× je Nachricht, 5/Tag, 2 je Person/Tag),
-- aber still: eine Grenze verhindert nie das Senden der Nachricht.
-- Neue Spalte aura_gifts.thanks_id: die Dankes-Nachricht (für die Anzeige „+1 Aura“ unter der Nachricht).
-- Nichts Destruktives: eine Spalte, zwei Funktionen, ein Trigger.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.aura_gifts add column thanks_id uuid references public.messages (id) on delete cascade;
create index aura_gifts_thanks_idx on public.aura_gifts (thanks_id);

-- Regeln und Vergabe an einer Stelle; liefert true, wenn Aura vergeben wurde (keine Fehler, nur „nein“).
create function private.aura_vergeben(geber uuid, ziel uuid, quelle uuid, danke uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare summe integer;
begin
  if ziel is null or geber is null or ziel = geber then return false; end if;
  if not exists (select 1 from public.profiles where id = ziel) then return false; end if;
  if exists (select 1 from public.aura_gifts where giver_id = geber and message_id = quelle) then return false; end if;
  if (select count(*) from public.aura_gifts where giver_id = geber and created_at > now() - interval '24 hours') >= 5 then return false; end if;
  if (select count(*) from public.aura_gifts where giver_id = geber and receiver_id = ziel and created_at > now() - interval '24 hours') >= 2 then return false; end if;
  insert into public.aura_gifts (giver_id, receiver_id, message_id, thanks_id) values (geber, ziel, quelle, danke);
  select count(*) into summe from public.aura_gifts where receiver_id = ziel;
  if summe >= 10 then insert into public.profile_badges (profile_id, badge_key) values (ziel, 'aura_10') on conflict do nothing; end if;
  if summe >= 50 then insert into public.profile_badges (profile_id, badge_key) values (ziel, 'aura_50') on conflict do nothing; end if;
  return true;
end $$;
revoke all on function private.aura_vergeben(uuid, uuid, uuid, uuid) from public, anon, authenticated;

create function private.aura_aus_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ziel uuid; quelle uuid;
begin
  if new.kind <> 'text' or new.author_id is null or new.bot_slug is not null or new.body is null or char_length(new.body) > 120 then return new; end if;
  if new.body !~* '\m(danke(sch[oö]n)?|danke dir|vielen dank|dankee+|thx|thnx|thanks|thank you|tysm|ty|merci)\M' then return new; end if;
  if new.reply_to is not null then
    select author_id, id into ziel, quelle from public.messages where id = new.reply_to and deleted_at is null and channel_id = new.channel_id;
  else
    -- @Name im Text (längster Name zuerst, damit „@Anna Lena“ nicht „@Anna“ trifft)
    select p.id into ziel from public.profiles p
      where p.id <> new.author_id and p.display_name is not null
        and new.body ~* ('(^|[\s(])@' || regexp_replace(p.display_name, '([\\.*+?^$(){}|\[\]])', '\\\1', 'g') || '($|[^[:alnum:]_])')
      order by char_length(p.display_name) desc limit 1;
    quelle := new.id;
  end if;
  perform private.aura_vergeben(new.author_id, ziel, quelle, new.id);
  return new;
exception when others then
  return new; -- Aura darf das Senden nie verhindern
end $$;
revoke all on function private.aura_aus_text() from public, anon, authenticated;

create trigger messages_aura_after_insert after insert on public.messages
  for each row execute function private.aura_aus_text();
