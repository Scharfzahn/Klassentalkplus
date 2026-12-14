-- 0007: Antworten in Ankündigungen.
-- In Ankündigungskanälen schreiben weiterhin nur Admins/Moderation neue Ankündigungen. Alle, die den Kanal
-- lesen dürfen (und nicht stummgeschaltet sind), dürfen aber unter einer Ankündigung antworten – wie in einem Thread.
-- Erlaubt ist genau das: eine Text-Nachricht (ohne Anhang) als Antwort auf eine Ankündigung (nicht auf eine Antwort,
-- nicht auf eine gelöschte) im selben Kanal. Sprachnachrichten, Bilder und neue Ankündigungen bleiben gesperrt.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create function private.can_reply_in_announcement(cid uuid, parent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.channels c
    join public.profiles p on p.id = (select auth.uid())
    join public.messages m on m.id = parent and m.channel_id = c.id
    where c.id = cid
      and c.is_announcement
      and p.role >= c.min_read_role
      and (p.muted_until is null or p.muted_until <= now())
      and m.reply_to is null
      and m.deleted_at is null)
$$;
revoke all on function private.can_reply_in_announcement(uuid, uuid) from public, anon;
grant execute on function private.can_reply_in_announcement(uuid, uuid) to authenticated, service_role;

drop policy messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and bot_slug is null
    and kind in ('text', 'voice', 'image', 'file', 'sticker')
    and (private.can_write_channel(channel_id)
         or (kind = 'text' and reply_to is not null and attachment_path is null
             and private.can_reply_in_announcement(channel_id, reply_to))));
