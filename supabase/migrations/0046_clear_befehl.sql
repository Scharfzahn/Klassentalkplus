-- 0046: /clear (Alias /leeren) für Moderation und Admins: löscht im aktuellen Kanal die letzten N Nachrichten oder, ohne Zahl, alle.
-- Gelöscht wird wie bei delete_message (Inhalt und Dateien weg, der Platzhalter „Diese Nachricht wurde gelöscht.“ bleibt), nicht
-- endgültig: Aura aus „Danke“ hängt an den Nachrichten-Zeilen (aura_gifts, on delete cascade) und bleibt so erhalten.
-- Rechte wie delete_message: Admins löschen alles; Moderation nur Nachrichten von Mitgliedern, eigene und Bot-Nachrichten, nicht
-- die von anderen Moderatoren oder Admins (die zählen bei „letzte N“ mit, werden aber übersprungen).
-- Die Funktion gibt die Dateipfade zurück, entfernen kann sie nur die Storage-API (macht die App, wie bei einzelnem Löschen).
-- Die App führt /clear selbst aus (mit Rückfrage); der Eintrag in „bots“ lässt es in den Vorschlägen und in /hilfe erscheinen.
-- SPDX-License-Identifier: AGPL-3.0-or-later

insert into public.bots (slug, display_name, command, aliases, description, usage, min_role) values
  ('clear', 'Aufräumen', 'clear', '{leeren}', 'Löscht in diesem Kanal die letzten Nachrichten (mit Zahl) oder alle (ohne Zahl).', '/clear [Anzahl], z. B. /clear 20', 'moderator')
on conflict (slug) do nothing;

create function public.kanal_leeren(kanal uuid, anzahl integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  me public.app_role := private.my_role();
  gesamt integer;
  ziele uuid[];
  pfade text[];
begin
  if uid is null or me is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  if me < 'moderator' then raise exception 'Nur Moderation und Admins.' using errcode = '42501'; end if;
  if not private.can_read_channel(kanal) then raise exception 'Kein Zugriff.' using errcode = '42501'; end if;
  if anzahl is not null and anzahl < 1 then raise exception 'Die Anzahl muss mindestens 1 sein.' using errcode = '22023'; end if;

  -- die letzten N (oder alle) noch nicht gelöschten Nachrichten; davon die, die ich löschen darf
  with letzte as (
    select m.id, m.author_id, m.attachment_path
      from public.messages m
     where m.channel_id = kanal and m.deleted_at is null
     order by m.created_at desc, m.id desc
     limit coalesce(anzahl, 2147483647)
  )
  select count(*)::integer,
         coalesce(array_agg(l.id) filter (where me = 'admin' or l.author_id is null or l.author_id = uid or p.role < me), '{}'),
         coalesce(array_agg(l.attachment_path) filter (where l.attachment_path is not null
           and (me = 'admin' or l.author_id is null or l.author_id = uid or p.role < me)), '{}')
    into gesamt, ziele, pfade
    from letzte l left join public.profiles p on p.id = l.author_id;

  update public.messages
     set deleted_at = now(), deleted_by = uid,
         body = null, payload = null, tally = '{}', waveform = null, sticker_id = null,
         attachment_path = null, attachment_name = null, attachment_mime = null,
         attachment_size = null, duration_ms = null
   where id = any(ziele);
  delete from public.pins where message_id = any(ziele); -- gelöschte Nachrichten bleiben nicht angepinnt

  return jsonb_build_object('geloescht', coalesce(array_length(ziele, 1), 0), 'uebersprungen', gesamt - coalesce(array_length(ziele, 1), 0), 'dateien', to_jsonb(pfade), 'ids', to_jsonb(ziele));
end $$;
revoke all on function public.kanal_leeren(uuid, integer) from public, anon;
grant execute on function public.kanal_leeren(uuid, integer) to authenticated;
