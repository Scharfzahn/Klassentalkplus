-- 0036: Gelöschte Nachrichten ganz entfernen. delete_message lässt einen Platzhalter „Diese Nachricht wurde gelöscht.“ stehen;
-- nachricht_entfernen() nimmt ihn für alle aus dem Kanal. Erlaubt: die Autorin/der Autor selbst oder die Moderation/Admins.
-- Nur bereits gelöschte Nachrichten (ohne Inhalt) – ein Inhalt wird hier nie vernichtet. Antworten darauf verlieren nur ihr Zitat (reply_to → null).
-- SPDX-License-Identifier: AGPL-3.0-or-later

create function public.nachricht_entfernen(mid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  m public.messages;
begin
  if uid is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  select * into m from public.messages where id = mid;
  if m.id is null then return; end if; -- schon weg
  if m.deleted_at is null then raise exception 'Die Nachricht ist nicht gelöscht.' using errcode = '22023'; end if;
  if not private.can_read_channel(m.channel_id) then raise exception 'Kein Zugriff.' using errcode = '42501'; end if;
  if m.author_id is distinct from uid and not private.is_staff() then
    raise exception 'Nur eigene gelöschte Nachrichten (oder Moderation).' using errcode = '42501';
  end if;
  delete from public.messages where id = mid;
end $$;
revoke all on function public.nachricht_entfernen(uuid) from public, anon;
grant execute on function public.nachricht_entfernen(uuid) to authenticated;
